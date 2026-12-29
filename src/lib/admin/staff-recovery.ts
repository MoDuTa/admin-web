import { randomUUID } from "node:crypto";
import { object, type Profile } from "./access";
import { accountCommands, sameStaffTarget, staffReceipt, staffReceiptResult, validCredentialResult, type StaffHistory, type StaffPending } from "./accounts";
import { requestFor, uuid7, type Params } from "./commands";
import { ApiError, forbidden, invalid, type Payload } from "./gateway";
import { authorized } from "./session";
import { snapshot, staffDigest, staffSlot } from "./session-store";

type Entry = {
  pending: StaffPending;
  fingerprint: string;
  state: "waiting" | "processing" | "absent" | "done";
  until: number;
  busyUntil?: number;
  // A manual resubmission reuses the Account request ID but gets a new attempt.
  attempt?: string;
};

type Ended = { requestId: string; until: number };
type Ledger = { entries: Entry[]; ended: Ended[]; until: number };
const holdMs = 60_000;
const recoveryMs = 24 * 60 * 60 * 1000;

async function slotFor(id: string, profile: Profile, group: string) {
  const permission = accountCommands[group + "Result"];
  if (!permission || profile.sessionType !== "NORMAL" || !permission.roles.includes(profile.roleCode)) forbidden();
  const session = (await snapshot(id))?.value;
  if (!session || session.profile.context !== profile.context) throw new ApiError(401, "ADMIN_EXPIRED");
  if (!session.staffOwner) throw new ApiError(409, "ADMIN_STAFF_LOGIN");
  const slot = staffSlot<Entry | Ledger>(session.staffOwner, group);
  const current = await slot.read();
  const value = current?.value;
  // Read the previous single-receipt format without extending its deadline.
  const ledger = value && "entries" in value ? value : { entries: value ? [value] : [], ended: [] };
  const now = Date.now();
  const entries = ledger.entries.filter(row => row.until > now);
  const ended = ledger.ended.filter(row => row.until > now);
  let raw = current?.raw ?? "";
  async function save() {
    const until = Math.max(0, ...entries.map(row => row.until), ...ended.map(row => row.until));
    raw = await slot.write(raw, until ? { entries, ended, until } : null);
  }
  function idle() {
    if (entries.some(row => (row.busyUntil ?? 0) > Date.now())) throw new ApiError(409, "ADMIN_STAFF_PENDING");
  }
  function retire(entry: Entry) {
    entries.splice(entries.indexOf(entry), 1);
    ended.push({ requestId: entry.pending.requestId, until: entry.until });
  }
  return { entries, ended, save, idle, retire, expiresAt: profile.expiresAt };
}

function scope(group: string) {
  return group === "driver" ? "adminStaff" : group === "master" ? "opsStaff" : group;
}

type Book = Awaited<ReturnType<typeof slotFor>>;

function history(book: Book, profile: Profile): StaffHistory {
  for (const { pending } of book.entries) {
    const check = staffReceipt(pending);
    requestFor(accountCommands[check.command], profile, check.args);
  }
  const [pending, ...others] = book.entries.map(row => row.pending);
  const absent = book.entries.filter(row => row.state === "absent").map(row => row.pending.requestId);
  return { pending: pending ?? null, ...(others.length && { others }), ...(absent.length && { absent }) };
}

// Each renewal uses the ciphertext from our last successful CAS. Stop on a
// missed lease or a failed write. The final CAS still has to prove ownership.
async function sendClaimed(book: Book, entry: Entry, send: () => Promise<Payload>) {
  let stopped = false;
  let renewal: Promise<void> | undefined;
  let timer = setTimeout(renew, holdMs / 3);
  function renew() {
    const now = Date.now();
    if (stopped || now >= book.expiresAt || now >= (entry.busyUntil ?? 0) || now >= entry.until) return;
    entry.busyUntil = Math.min(now + holdMs, entry.until);
    renewal = book.save().then(() => {
      if (!stopped) timer = setTimeout(renew, holdMs / 3);
    }, () => { stopped = true; });
  }
  try {
    return await send();
  } finally {
    stopped = true;
    clearTimeout(timer);
    await renewal;
    delete entry.busyUntil;
  }
}

// A stalled process may resume after another tab queried the same attempt.
// Only a validated success may supersede that lookup, never a new submission.
async function saveCompletion(id: string, profile: Profile, book: Book, entry: Entry) {
  entry.state = "done";
  try {
    await book.save();
  } catch (error) {
    if (!(error instanceof ApiError && error.code === "ADMIN_STAFF_PENDING")) throw error;
    const latest = await slotFor(id, profile, scope(entry.pending.group));
    const same = latest.entries.find(row => row.pending.requestId === entry.pending.requestId);
    if (!same || !entry.attempt || same.attempt !== entry.attempt ||
        latest.entries.some(row => row !== same && (row.busyUntil ?? 0) > Date.now())) throw error;
    if (same.state === "done") return;
    same.state = "done";
    delete same.busyUntil;
    await latest.save();
  }
}

async function reconcile(book: Book, entry: Entry, send: () => Promise<Payload>, ending = false) {
  book.idle();
  const wasDone = entry.state === "done";
  if (!wasDone) entry.state = "waiting";
  entry.busyUntil = Math.min(Date.now() + holdMs, entry.until);
  await book.save();
  let result, status;
  try {
    result = await sendClaimed(book, entry, send);
    status = staffReceiptResult(result.httpStatus, result.data, entry.pending.targetId).result;
    if (wasDone && status === "NOT_RECEIVED") throw new ApiError(502, "ADMIN_RESPONSE");
  } catch (error) {
    await book.save();
    throw error;
  }
  // A concurrent Account operation may transiently return PROCESSING.
  // Pass it through without reopening a locally validated completion.
  entry.state = wasDone || status === "DONE" ? "done" : status === "PROCESSING" ? "processing" : "absent";
  if (ending && entry.state === "absent") book.retire(entry);
  await book.save();
  if (ending && entry.state !== "absent") throw new ApiError(409, "ADMIN_STAFF_CHANGED");
  return result;
}

export async function staffRecovery(id: string, profile: Profile, input: Record<string, unknown>) {
  const { group, confirm, end } = input;
  if (Object.keys(input).some(k => !["group", "context", "confirm", "end"].includes(k)) ||
      (confirm !== undefined && end !== undefined) || typeof group !== "string" ||
      !["adminStaff", "driver", "centralStaff", "opsStaff"].includes(group)) invalid();
  const book = await slotFor(id, profile, scope(group));
  if (confirm === undefined && end === undefined) return history(book, profile);
  const key = end ?? confirm;
  if (typeof key !== "string" || !uuid7.test(key)) invalid();
  if (book.ended.some(row => row.requestId === key)) throw new ApiError(409, "ADMIN_STAFF_ENDED");
  book.idle();
  const current = book.entries.find(row => row.pending.requestId === key);
  if (!current || current.state !== (end !== undefined ? "absent" : "done"))
    throw new ApiError(409, "ADMIN_STAFF_PENDING");
  if (end !== undefined) {
    // Elapsed time alone never proves non-receipt. Repeat the exact read
    // under the current session, and retire only on another NOT_RECEIVED.
    if (Date.now() < current.until - recoveryMs + holdMs) throw new ApiError(409, "ADMIN_STAFF_WAIT");
    const check = staffReceipt(current.pending);
    const spec = requestFor(accountCommands[check.command], profile, check.args);
    await reconcile(book, current, () => authorized(id, profile.context, spec), true);
  } else {
    book.retire(current);
    await book.save();
  }
  return history(book, profile);
}

function mutation(command: string, { params, body }: Params): StaffPending | undefined {
  if (!body || !Object.hasOwn(accountCommands, command)) return;
  const requestId = body.issueRequestId ?? body.changeRequestId;
  if (typeof requestId !== "string") return;
  const group = command.replace(/(Issue|Reissue)$/, "") as StaffPending["group"];
  const action = body.issueRequestId ? "Issue" : body.action === "REPLACE" ? "Replace" : "Reissue";
  return { group, action, requestId, targetId: params?.accountId ?? params?.driverId };
}

function confirmed({ data, httpStatus }: Payload, pending: StaffPending, role: unknown) {
  if (httpStatus !== 200 || !object(data)) return false;
  const account = pending.group === "driver" ? data.driverId : data.accountId;
  return typeof account === "string" && uuid7.test(account) && (!pending.targetId || account === pending.targetId) &&
    validCredentialResult(pending.group, pending.action, data, role);
}

// Only a validated Account response for the exact original operation can
// authorize a resend. Competing results cannot replace a later claim.
export async function runWithReceipt(id: string, profile: Profile, command: string, input: Params,
  send: () => Promise<Payload>): Promise<Payload> {
  const pending = mutation(command, input);
  if (!pending) {
    if (!command.endsWith("StaffResult")) return send();
    const book = await slotFor(id, profile, command.slice(0, -"Result".length));
    const current = book.entries.find(row => row.pending.requestId === input.params?.requestId);
    if (!current) {
      if (book.ended.some(row => row.requestId === input.params?.requestId))
        throw new ApiError(409, "ADMIN_STAFF_ENDED");
      return send();
    }
    const check = staffReceipt(current.pending);
    if (check.args.query?.action !== input.query?.action || current.pending.targetId !== input.query?.targetAccountId)
      throw new ApiError(409, "ADMIN_STAFF_INPUT");
    return reconcile(book, current, send);
  }

  const book = await slotFor(id, profile, scope(pending.group));
  if (book.ended.some(row => row.requestId === pending.requestId)) throw new ApiError(409, "ADMIN_STAFF_ENDED");
  book.idle();
  const fields = Object.entries(input.body ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const fingerprint = staffDigest("input", [pending, fields]);
  const current = book.entries.find(row => row.pending.requestId === pending.requestId);
  if (current) {
    if (current.state !== "absent") throw new ApiError(409, "ADMIN_STAFF_PENDING");
    if (current.fingerprint !== fingerprint) throw new ApiError(409, "ADMIN_STAFF_INPUT");
    book.entries.splice(book.entries.indexOf(current), 1);
  } else if (book.entries.some(row => row.state !== "absent" || sameStaffTarget(row.pending, pending.group, pending.targetId))) {
    throw new ApiError(409, "ADMIN_STAFF_PENDING");
  }
  const entry: Entry = { pending, fingerprint, attempt: randomUUID(), state: "waiting", until: Date.now() + recoveryMs,
    busyUntil: Date.now() + holdMs };
  book.entries.unshift(entry);
  await book.save();
  let result;
  try {
    result = await sendClaimed(book, entry, send);
  } catch (error) {
    const rejected = error instanceof ApiError && error.status >= 400 && error.status < 500 &&
      error.status !== 401 && !["ADMIN_CONTEXT","GWY_TENANT_MISMATCH","ACC_RESULT_UNCONFIRMED"].includes(error.code);
    if (rejected && !(current && error.code === "ACC_REISSUE_IN_PROGRESS")) book.entries.shift();
    await book.save();
    throw error;
  }
  if (confirmed(result, pending, input.body?.roleCode)) {
    await saveCompletion(id, profile, book, entry);
  } else {
    if (object(result.data) && result.data.result === "PROCESSING") entry.state = "processing";
    await book.save();
  }
  return result;
}
