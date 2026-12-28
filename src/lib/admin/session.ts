import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { object, roles, validPassword, validTenant, type Role } from "./access";
import { tenantSafe } from "./commands";
import { ApiError, forbidden, gateway, invalid, malformed, type RequestSpec } from "./gateway";
import { sessionContext } from "./session-cookie";
import { checkSessionConfig, snapshot, remove, replace, type Session, type Snapshot } from "./session-store";

// One 15s Gateway request plus Redis claim/read/finalize and scheduling margin.
// The lock is embedded in the session and can never outlive its absolute expiry.
export const refreshLockMs = 30_000;

// Routing metadata only. Never use this to grant access to protected pages.
export async function localProfile(id: string) {
  return (await snapshot(id))?.value.profile;
}

function expired(): never { throw new ApiError(401, "ADMIN_EXPIRED"); }

function readTokens(value: unknown) {
  if (!object(value)) malformed();
  const { accessToken, refreshToken, accessExpiresAt, sessionAbsoluteExpiresAt, sessionType } = value;
  const until = typeof accessExpiresAt === "string" ? Date.parse(accessExpiresAt) : NaN;
  const expiresAt = typeof sessionAbsoluteExpiresAt === "string" ? Date.parse(sessionAbsoluteExpiresAt) : NaN;
  if (typeof accessToken !== "string" || !/^[!-~]+$/.test(accessToken) ||
      typeof refreshToken !== "string" || !/^[!-~]+$/.test(refreshToken) ||
      !(until > Date.now()) || !(expiresAt >= until) ||
      !(sessionType === "NORMAL" || sessionType === "FIRST_CHANGE_RESTRICTED" || sessionType === "READY_CHECK_PENDING")) malformed();
  return { tokens: { access: accessToken, refresh: refreshToken, until }, expiresAt, sessionType } as const;
}

function create(value: unknown, id: string): Session {
  const { tokens, expiresAt, sessionType } = readTokens(value);
  if (!object(value)) malformed();
  const { roleCode, isChangeRequired, isReadyPending } = value;
  const tenantId = value.tenantId ?? null;
  if (typeof roleCode !== "string" || !Object.hasOwn(roles, roleCode)) forbidden();
  if (tenantId !== null && !validTenant(tenantId)) malformed();
  if (roleCode.startsWith("TENANT_") !== (tenantId !== null) ||
      isChangeRequired !== (sessionType === "FIRST_CHANGE_RESTRICTED") ||
      isReadyPending !== (sessionType === "READY_CHECK_PENDING") ||
      (isReadyPending && roleCode !== "TENANT_MASTER")) malformed();
  return { tokens, profile: { context: sessionContext(id), roleCode: roleCode as Role, sessionType, tenantId, expiresAt } };
}

async function install(previous: string, session: Session, id: string) {
  await remove(previous);
  if (!await replace(id, null, session)) expired();
  return { id, profile: session.profile };
}

export async function login(previous: string, input: Record<string, unknown>, viewer?: string) {
  const loginId = typeof input.loginId === "string" ? input.loginId.trim() : "";
  const password = input.password;
  if (loginId.length < 4 || loginId.length > 40 || typeof password !== "string" || !password || password.length > 64) invalid();
  checkSessionConfig();
  const id = randomBytes(32).toString("base64url");
  // Check store availability before replacing the current Account login.
  if (await snapshot(id)) throw new ApiError(503, "ADMIN_SESSION_STORE");
  const result = await gateway({ path: "/account/logins/admin", method: "POST", body: { loginId, password }, viewer });
  return install(previous, create(result.data, id), id);
}

async function requireSession(id: string, context: unknown) {
  const record = await snapshot(id);
  if (!record) expired();
  if (record.value.profile.context !== context) throw new ApiError(409, "ADMIN_CONTEXT");
  return record;
}

async function available(id: string, context: unknown) {
  for (let wait = 30; ; wait = Math.min(wait * 2, 250)) {
    const record = await requireSession(id, context);
    if (!record.value.rotatingUntil) return record;
    await delay(wait);
  }
}

async function rotate(id: string, context: unknown, old: Session["tokens"]) {
  for (;;) {
    const before = await available(id, context);
    const session = before.value;
    // A late 401 from an old bearer can reuse the completed rotation.
    if (old.refresh !== session.tokens.refresh) return;
    const rotationOwner = randomUUID();
    const rotatingUntil = Math.min(session.profile.expiresAt, Date.now() + refreshLockMs);
    if (!await replace(id, before, { ...session, rotatingUntil, rotationOwner })) continue;
    const claimed = await requireSession(id, context);
    if (claimed.value.rotationOwner !== rotationOwner || claimed.value.rotatingUntil !== rotatingUntil) expired();
    try {
      const { data } = await gateway({ path: "/account/token-refreshes", method: "POST",
        body: { refreshToken: old.refresh } });
      const next = readTokens(data);
      // Account may already see NORMAL. Only the tenant detail probe can promote our UI.
      const advanced = session.profile.sessionType === "READY_CHECK_PENDING" && next.sessionType === "NORMAL";
      if (next.expiresAt !== session.profile.expiresAt || (!advanced && next.sessionType !== session.profile.sessionType) ||
          next.tokens.refresh === old.refresh) malformed();
      if (Date.now() >= rotatingUntil) expired();
      if (!await replace(id, claimed, { ...session, tokens: next.tokens })) expired();
      return;
    } catch (error) {
      // A lost Redis reply can follow a committed token swap. Delete only the
      // uncommitted claim and never replay ACC-11 with the previous token.
      await replace(id, claimed, null);
      if (error instanceof ApiError && ["ADMIN_SESSION_STORE", "ADMIN_SESSION_CONFIG"].includes(error.code)) throw error;
      expired();
    }
  }
}

// Proposed Gateway #271 contract. A successful check never promotes a restricted
// session, modifies tokens or extends the absolute deadline.
const validation = { path: "/me/gateway/sessions/current", method: "GET" } as const;
const inFlight = new Map<string, Promise<Session["profile"]>>();

export async function sessionProfile(id: string, context: unknown) {
  const { value } = await requireSession(id, context);
  if ((value.changingUntil ?? 0) > Date.now()) throw new ApiError(409, "ADMIN_BUSY");
  // This state can render only the waiting screen. TNT-02 performs the
  // authenticated check and is the sole way out of the waiting state.
  if (value.profile.sessionType === "READY_CHECK_PENDING") return value.profile;
  const key = id + ":" + value.profile.context;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const check = validate(id, value.profile.context);
  inFlight.set(key, check);
  try { return await check; }
  finally { inFlight.delete(key); }
}

// All protected requests use the same single retry budget and Redis claim.
// A late failure may discard only the version which actually failed.
async function handleUnauthorized(error: ApiError, attempt: number, id: string, before: Snapshot) {
  if (error.status !== 401 || error.code === "ADMIN_EXPIRED") throw error;
  if (attempt === 0 && error.code === "GWY_TOKEN_EXPIRED") {
    return rotate(id, before.value.profile.context, before.value.tokens);
  }
  if (!["GWY_SESSION_ENDED", "GWY_AUTH_REQUIRED", "GWY_TOKEN_EXPIRED"].includes(error.code)) malformed();
  if (!await replace(id, before, null) && await snapshot(id)) throw new ApiError(409, "ADMIN_BUSY");
  if (error.code === "GWY_AUTH_REQUIRED" || error.code === "GWY_SESSION_ENDED") throw new ApiError(401, error.code);
  expired();
}

async function validate(id: string, context: string) {
  for (let attempt = 0; ; attempt++) {
    const before = await available(id, context);
    const { profile, tokens, changingUntil } = before.value;
    if ((changingUntil ?? 0) > Date.now()) throw new ApiError(409, "ADMIN_BUSY");
    let result;
    try {
      result = await gateway(validation, tokens.access);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      const latest = await requireSession(id, context);
      if (latest.raw !== before.raw && (error.code !== "GWY_TOKEN_EXPIRED" || latest.value.changingUntil))
        throw new ApiError(409, "ADMIN_BUSY");
      if (error.status === 403) {
        const type = error.code === "GWY_PASSWORD_CHANGE_REQUIRED" ? "FIRST_CHANGE_RESTRICTED"
          : error.code === "GWY_READY_CHECK_PENDING" && profile.roleCode === "TENANT_MASTER"
            ? "READY_CHECK_PENDING" : null;
        if (!type) throw error;
        if (profile.sessionType === type) return profile;
        const restricted = { ...profile, sessionType: type } satisfies Session["profile"];
        if (!await replace(id, before, { ...before.value, profile: restricted }))
          throw new ApiError(409, "ADMIN_BUSY");
        return restricted;
      }
      await handleUnauthorized(error, attempt, id, before);
      continue;
    }
    if (result.httpStatus !== 200 || !object(result.data) || result.data.valid !== true) malformed();
    if ((await requireSession(id, context)).raw !== before.raw) throw new ApiError(409, "ADMIN_BUSY");
    return profile;
  }
}

async function request(id: string, context: unknown, spec: RequestSpec, mode: "work" | "ready") {
  for (let attempt = 0; ; attempt++) {
    const before = await available(id, context);
    const { profile, tokens } = before.value;
    if (mode === "ready") {
      if (profile.roleCode !== "TENANT_MASTER" || profile.sessionType !== "READY_CHECK_PENDING" ||
          spec.path !== "/admin/tenant/tenants/" + profile.tenantId || spec.method !== "GET") forbidden();
    } else if (profile.sessionType !== (spec.path === "/me/account/password" ? "FIRST_CHANGE_RESTRICTED" : "NORMAL")) {
      forbidden();
    }
    if (profile.tenantId && spec.tenantId && profile.tenantId !== spec.tenantId) forbidden();
    try {
      const result = await gateway(spec, tokens.access);
      await requireSession(id, context);
      const tenant = profile.tenantId ?? spec.tenantId ?? spec.filterTenant;
      if (tenant && !tenantSafe(result.data, tenant)) throw new ApiError(403, "GWY_TENANT_MISMATCH");
      return result;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      await handleUnauthorized(error, attempt, id, before);
    }
  }
}

export function authorized(id: string, context: unknown, spec: RequestSpec) {
  return request(id, context, spec, "work");
}

// Never accept a tenant, a command or an arbitrary path from the waiting screen.
export async function checkReady(id: string, context: unknown) {
  const { value: { profile } } = await available(id, context);
  const tenant = profile.tenantId;
  if (profile.roleCode !== "TENANT_MASTER" || !validTenant(tenant)) forbidden();
  if (profile.sessionType === "NORMAL") return { ready: true }; // another tab completed the probe
  if (profile.sessionType !== "READY_CHECK_PENDING") forbidden();
  try {
    const result = await request(id, context, {
      path: "/admin/tenant/tenants/" + tenant, method: "GET", filterTenant: tenant,
    }, "ready");
    if (result.httpStatus !== 200 || !object(result.data) || result.data.tenantId !== tenant) malformed();
  } catch (error) {
    if (error instanceof ApiError && error.code === "ADMIN_FORBIDDEN") {
      const latest = (await requireSession(id, context)).value.profile;
      if (latest.sessionType === "NORMAL" && latest.tenantId === tenant && latest.roleCode === profile.roleCode)
        return { ready: true };
    }
    throw error;
  }
  for (;;) {
    const latest = await available(id, context);
    const current = latest.value.profile;
    if (current.tenantId !== tenant || current.roleCode !== profile.roleCode) forbidden();
    if (current.sessionType === "NORMAL") return { ready: true };
    if (current.sessionType !== "READY_CHECK_PENDING") forbidden();
    if (await replace(id, latest, { ...latest.value, profile: { ...current, sessionType: "NORMAL" } }))
      return { ready: true };
  }
}

export async function change(id: string, input: Record<string, unknown>) {
  const { currentPassword, newPassword, context } = input;
  const before = await available(id, context);
  const session = before.value;
  if (session.profile.sessionType !== "FIRST_CHANGE_RESTRICTED") forbidden();
  if (typeof currentPassword !== "string" || !currentPassword.trim() || currentPassword.length > 64 ||
      typeof newPassword !== "string" || !validPassword(newPassword) || currentPassword === newPassword) invalid();
  const changingUntil = Date.now() + 60000;
  if ((session.changingUntil ?? 0) > Date.now() ||
      !await replace(id, before, { ...session, changingUntil })) throw new ApiError(409, "ADMIN_BUSY");
  let changed = false;
  try {
    const { data } = await authorized(id, context, { path: "/me/account/password", method: "PUT",
      body: { currentPassword, newPassword } });
    if (!object(data) || data.result !== "CHANGED") {
      const latest = await requireSession(id, context);
      if (!await replace(id, latest, null)) expired();
      if (object(data) && data.result === "CHANGED_LOGIN_REQUIRED") return null;
      malformed();
    }
    changed = true;
    const successor = randomBytes(32).toString("base64url");
    const next = create(data.session, successor);
    if (next.profile.roleCode !== session.profile.roleCode || next.profile.tenantId !== session.profile.tenantId ||
        next.profile.sessionType === "FIRST_CHANGE_RESTRICTED") malformed();

    // Keep the old record reserved until the replacement has been published.
    // A concurrent logout can then follow it, even from another Pod.
    // Web Locks may queue a logout from the previous tab until the new
    // cookie is installed. Accept that context only for this direct successor.
    const until = Math.min(session.profile.expiresAt, Date.now() + 60_000);
    next.previousLogout = { context: session.profile.context, until };
    const installed = await install("", next, successor);
    let published = false;
    try {
      for (;;) {
        const latest = await requireSession(id, context);
        if (latest.value.changingUntil !== changingUntil || changingUntil <= Date.now()) expired();
        const receipt: Session = {
          profile: { ...session.profile, expiresAt: until },
          tokens: { access: "", refresh: "", until: 0 },
          logoutTarget: { id: installed.id, context: installed.profile.context },
        };
        if (!await replace(id, latest, receipt)) continue;
        published = true;
        if (latest.value.logoutRequested) throw new ApiError(401, "ADMIN_SIGNED_OUT");
        return { ...installed, previousUntil: until };
      }
    } finally {
      if (!published) await logout(installed.id, installed.profile.context);
    }
  } catch (error) {
    const latest = await snapshot(id);
    if (latest?.value.changingUntil === changingUntil && !latest.value.rotatingUntil)
      await replace(id, latest, changed ? null : { ...latest.value, changingUntil: undefined });
    throw error;
  }
}

export async function logout(id: string, context: unknown) {
  let record;
  for (let wait = 30; ; wait = Math.min(wait * 2, 250)) {
    record = await snapshot(id, true);
    // A missing web record is not proof of a successful Account logout.
    if (!record) throw new ApiError(502, "ADMIN_LOGOUT_UNCONFIRMED");
    const session = record.value;
    if (session.profile.context !== context &&
        !(session.previousLogout && session.previousLogout.context === context && session.previousLogout.until > Date.now()))
      throw new ApiError(409, "ADMIN_CONTEXT");
    if (session.logoutTarget) {
      id = session.logoutTarget.id;
      context = session.logoutTarget.context;
      continue;
    }
    if (session.rotatingUntil) {
      await delay(wait);
      continue;
    }
    if ((session.changingUntil ?? 0) > Date.now()) {
      if (!session.logoutRequested && !await replace(id, record, { ...session, logoutRequested: true })) continue;
      await delay(wait);
      continue;
    }
    if (await replace(id, record, null)) break;
  }
  // CAS above consumed this exact credential generation. No other Pod can
  // refresh it or reuse a recovery ticket to submit a second logout.
  const { access, refresh, until } = record.value.tokens;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (Date.now() >= record.value.profile.expiresAt) break;
    const useAccess = until > Date.now();
    const body = useAccess ? { accessToken: access } : { refreshToken: refresh };
    try {
      const { data, httpStatus } = await gateway({ path: "/account/logouts", method: "POST", body });
      if (httpStatus !== 200 || !object(data)) malformed();
      if (data.result === "ENDED") return;
      // F-ACC-05 A1: Account may have checked expiry after we sent Access.
      if (data.result === "NOT_CURRENT" && useAccess && Date.now() >= until) continue;
      break;
    } catch (error) {
      if (attempt || !(error instanceof ApiError) || error.status < 500 || error.code === "ADMIN_RESPONSE") throw error;
    }
  }
  throw new ApiError(502, "ADMIN_LOGOUT_UNCONFIRMED");
}
