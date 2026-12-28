import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { Redis, type RedisOptions } from "ioredis";
import { recoverySeconds, type Profile } from "./access";
import { ApiError, localMode } from "./gateway";

export type Session = {
  profile: Profile;
  tokens: { access: string; refresh: string; until: number };
  // Derived only after Account authenticates the fixed staff login ID.
  staffOwner?: string;
  rotatingUntil?: number;
  rotationOwner?: string;
  changingUntil?: number;
  logoutRequested?: boolean;
  logoutUntil?: number;
  // Logout-only. profile.expiresAt is shortened to the recovery deadline.
  closing?: { owner: string; until: number; confirmed?: boolean };
  previousLogout?: { context: string; until: number };
  // Short-lived, encrypted pointer for ACC-12 only. It grants no access.
  logoutTarget?: { id: string; context: string };
};
export type Snapshot = { value: Session; raw: string };
const runtime = globalThis as typeof globalThis & {
  adminLocal?: Map<string, { raw: string; until: number }>;
  adminRedis?: { client: Redis; ready: Promise<Redis> };
  adminLocalKey?: Buffer;
};
const local = runtime.adminLocal ??= new Map();
const valid = (id: string) => /^[A-Za-z0-9_-]{43}$/.test(id);
const key = (id: string) => "admin-web:session:" + createHash("sha256").update(id).digest("hex");
const loopback = (host: string) => ["localhost", "127.0.0.1", "[::1]"].includes(host);

function badConfig(): never { throw new ApiError(503, "ADMIN_SESSION_CONFIG"); }

function encryptionKey() {
  const encoded = process.env.ADMIN_SESSION_ENCRYPTION_KEY;
  // Only an explicitly isolated, single-process development server may use an ephemeral key.
  if (!encoded && localMode() && !process.env.ADMIN_SESSION_REDIS_URL && !process.env.ADMIN_SESSION_REDIS_HOST)
    return runtime.adminLocalKey ??= randomBytes(32);
  if (!encoded || !/^[A-Za-z0-9+/]{43}=$/.test(encoded)) badConfig();
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length !== 32 || bytes.toString("base64") !== encoded) badConfig();
  return bytes;
}

function seal(aad: string, value: unknown) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(aad));
  const data = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

function open(aad: string, raw: string) {
  const data = Buffer.from(raw, "base64");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), data.subarray(0, 12));
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8"));
}

function redisOptions(): RedisOptions | undefined {
  const url = process.env.ADMIN_SESSION_REDIS_URL;
  const host = process.env.ADMIN_SESSION_REDIS_HOST;
  const username = process.env.ADMIN_SESSION_REDIS_USERNAME;
  const password = process.env.ADMIN_SESSION_REDIS_PASSWORD;
  const configuredPort = process.env.ADMIN_SESSION_REDIS_PORT;
  if (localMode() && !host && !username && !password && !configuredPort) {
    if (!url) return;
    try {
      const u = new URL(url);
      if ((u.username && !u.password) || u.port === "0" || u.protocol !== "redis:" || !loopback(u.hostname) || u.search || u.hash ||
          !["", "/", "/0"].includes(u.pathname)) badConfig();
      return { host: u.hostname === "[::1]" ? "::1" : u.hostname, port: Number(u.port || 6379),
        username: decodeURIComponent(u.username) || undefined, password: decodeURIComponent(u.password) || undefined };
    } catch { badConfig(); }
  }
  const port = Number(configuredPort ?? "6379");
  if (url || !host || !/^[a-z0-9.-]+$/i.test(host) || !username || username === "default" || !password ||
      !Number.isInteger(port) || port < 1 || port > 65535) badConfig();
  return { host, port, username, password, tls: { servername: host, rejectUnauthorized: true, minVersion: "TLSv1.2" } };
}

async function connection() {
  const options = redisOptions();
  encryptionKey();
  if (!options) return;
  if (!runtime.adminRedis || runtime.adminRedis.client.status === "end") {
    // A socket being ready is insufficient. Wait for AUTH to succeed before
    // letting any caller issue commands, even if the default user is enabled.
    const { username, password, ...transport } = options;
    const client = new Redis({
      ...transport, db: 0, disableClientInfo: true, enableReadyCheck: false,
      lazyConnect: true, enableOfflineQueue: false, connectTimeout: 2500, commandTimeout: 3500,
      // A command timeout only rejects its promise. Retire the socket if replies
      // stop while commands are pending. Idle sockets have no such timer.
      socketTimeout: 5000,
      maxRetriesPerRequest: 0, autoResendUnfulfilledCommands: false, retryStrategy: () => null,
    });
    // A late close must not evict a newer client. Only a new caller reconnects;
    // all concurrent callers share its AUTH, never a replay of pending commands.
    const retire = () => {
      if (runtime.adminRedis?.client === client) runtime.adminRedis = undefined;
    };
    client.once("end", retire);
    client.on("error", () => {});
    const ready = client.connect().then(async () => {
      if (username && password) await client.auth(username, password);
      else if (password) await client.auth(password);
      return client;
    }).catch(error => {
      client.disconnect();
      retire();
      throw error;
    });
    runtime.adminRedis = { client, ready };
  }
  return runtime.adminRedis.ready;
}

// Reject broken configuration before asking Account to replace a valid session.
export function checkSessionConfig() {
  redisOptions();
  encryptionKey();
}

function unavailable(error: unknown): never {
  if (error instanceof ApiError) throw error;
  if (error instanceof Error && error.name === "ReplyError" && /^(WRONGPASS|NOAUTH|NOPERM)\b/.test(error.message))
    badConfig();
  throw new ApiError(503, "ADMIN_SESSION_STORE");
}

const compare = `
local old = redis.call('GET', KEYS[1]) or ''
if old ~= ARGV[1] then return 0 end
if ARGV[2] == '' then
  redis.call('DEL', KEYS[1])
else
  redis.call('SET', KEYS[1], ARGV[2], 'PXAT', ARGV[3])
end
return 1`;

function deadline(value: Session) {
  return Math.min(value.profile.expiresAt, value.rotatingUntil ?? Infinity, value.logoutUntil ?? Infinity);
}

// Every write uses the exact ciphertext previously read. Expiry removes the
// only copy of the old credentials, so a late owner cannot restore them.
async function compareAndSet(id: string, expected: string, value: Session | null) {
  if (!valid(id)) return false;
  const name = key(id);
  const until = value ? deadline(value) : 0;
  return await storeEncrypted(name, expected, value, until) !== undefined;
}

async function storeEncrypted(name: string, expected: string, value: object | null, until: number) {
  if (value && (!Number.isSafeInteger(until) || until <= Date.now())) return;
  try {
    const redis = await connection();
    const raw = value ? seal(name, value) : "";
    if (redis) return await redis.eval(compare, 1, name, expected, raw, until) === 1 ? raw : undefined;
    if (!expected) {
      for (const [name, entry] of local) if (entry.until <= Date.now()) local.delete(name);
    }
    const old = local.get(name);
    if ((old?.raw ?? "") !== expected || (raw && old && old.until <= Date.now())) return;
    if (raw) local.set(name, { raw, until });
    else local.delete(name);
    return raw;
  } catch (e) { unavailable(e); }
}

// Recovery metadata has a separate key space, never a session or an authority.
export function staffDigest(purpose: "owner" | "input", fields: unknown[]) {
  return createHmac("sha256", encryptionKey()).update("admin-web/staff/" + purpose + "/")
    .update(JSON.stringify(fields)).digest("hex");
}

export function staffSlot<T extends { until: number }>(owner: string, group: string) {
  const name = "admin-web:staff:" + owner + ":" + group;
  return {
    async read() {
      try {
        const redis = await connection();
        const raw = redis ? await redis.get(name) : local.get(name)?.raw;
        if (!raw) return;
        const value: T = open(name, raw);
        if (value.until <= Date.now()) {
          await storeEncrypted(name, raw, null, 0);
          return;
        }
        return { raw, value };
      } catch (error) { unavailable(error); }
    },
    async write(expected: string, value: T | null) {
      const raw = await storeEncrypted(name, expected, value, value?.until ?? 0);
      if (raw === undefined) throw new ApiError(409, "ADMIN_STAFF_PENDING");
      return raw;
    },
  };
}

export async function replace(id: string, before: Snapshot | null, value: Session | null) {
  if (value && before && deadline(before.value) <= Date.now())
    return false;
  return compareAndSet(id, before?.raw ?? "", value);
}

// Publish the new session and replace its predecessor with an encrypted
// logout pointer in a single Redis operation. Check both keys before writing.
const handoff = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
if redis.call('GET', KEYS[2]) then return -1 end
redis.call('SET', KEYS[1], ARGV[2], 'PXAT', ARGV[3])
redis.call('SET', KEYS[2], ARGV[4], 'PXAT', ARGV[5])
return 1`;

export async function publishChange(id: string, before: Snapshot, receipt: Session, successor: string, next: Session) {
  const until = receipt.profile.expiresAt;
  const expires = next.profile.expiresAt;
  if (!valid(id) || !valid(successor) || id === successor ||
      !Number.isSafeInteger(until) || !Number.isSafeInteger(expires) ||
      until > Math.min(deadline(before.value), expires) || until <= Date.now())
    throw new ApiError(409, "ADMIN_BUSY");
  const first = key(id), second = key(successor);
  const pointer = seal(first, receipt), installed = seal(second, next);
  try {
    const redis = await connection();
    if (until <= Date.now()) throw new ApiError(409, "ADMIN_BUSY");
    if (redis) {
      const result = await redis.eval(handoff, 2, first, second, before.raw, pointer, until, installed, expires);
      if (result === 0) return false;
      if (result !== 1) throw new ApiError(409, "ADMIN_BUSY");
    } else {
      // The local, single-process equivalent has no await between check and write.
      if (local.get(first)?.raw !== before.raw) return false;
      if (local.has(second)) throw new ApiError(409, "ADMIN_BUSY");
      local.set(first, { raw: pointer, until });
      local.set(second, { raw: installed, until: expires });
    }
    return true;
  } catch (error) { unavailable(error); }
}

export async function remove(id: string) {
  if (!valid(id)) return;
  try {
    const redis = await connection();
    if (redis) await redis.del(key(id));
    else local.delete(key(id));
  } catch (e) { unavailable(e); }
}

export async function snapshot(id: string, forLogout = false): Promise<Snapshot | undefined> {
  if (!valid(id)) return;
  try {
    const redis = await connection();
    const raw = redis ? await redis.get(key(id)) : local.get(key(id))?.raw;
    if (!raw) return;
    let value: Session;
    try { value = open(key(id), raw); }
    catch (error) {
      if (error instanceof ApiError) throw error;
      // Corruption or a retired key invalidates only this exact version.
      await compareAndSet(id, raw, null);
      return;
    }
    if (!forLogout && (value.logoutRequested || value.logoutTarget || value.closing)) return;
    const record = { value, raw };
    if (deadline(value) <= Date.now()) {
      await replace(id, record, null);
      return;
    }
    return record;
  } catch (e) { unavailable(e); }
}

// Recovery cookies contain only a sealed reference, never Account credentials.
// Distinct AAD prevents a session ciphertext being used as a logout request.
type TicketPurpose = "recovery" | "successor";

export function logoutTicket(purpose: TicketPurpose, id: string, context: string, expires: number) {
  const issued = Date.now();
  return seal("admin-web/logout/" + purpose, { id, context, issued, expires: Math.min(expires, issued + recoverySeconds * 1000) });
}

export function readLogoutTicket(purpose: TicketPurpose, ticket: string): { id: string; context: string; expires: number } {
  try {
    if (ticket.length <= 512 && Buffer.from(ticket, "base64").toString("base64") === ticket) {
      const target = open("admin-web/logout/" + purpose, ticket);
      if (valid(target.id) && typeof target.context === "string" && /^[a-f0-9]{32}$/.test(target.context) &&
          Number.isSafeInteger(target.issued) && Number.isSafeInteger(target.expires) &&
          target.expires <= target.issued + recoverySeconds * 1000 && target.expires > Date.now())
        return { id: target.id, context: target.context, expires: target.expires };
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
  }
  throw new ApiError(409, "ADMIN_LOGOUT_INVALID", "로그아웃 재시도 정보가 만료됐거나 유효하지 않습니다.");
}
