import { object, type Profile } from "./access";
import { accountCommands, staffReceipt, staffReceiptResult, validCredentialResult, type StaffPending } from "./accounts";
import { requestFor, uuid7, type Params } from "./commands";
import { ApiError, forbidden, invalid, type Payload } from "./gateway";
import { snapshot, staffDigest, staffSlot } from "./session-store";

type Entry = {
  pending: StaffPending;
  fingerprint: string;
  state: "waiting" | "absent" | "done";
  until: number;
  busyUntil?: number;
};

const recoveryMs = 24 * 60 * 60 * 1000;

async function slotFor(id: string, profile: Profile, group: string) {
  const permission = accountCommands[group + "Result"];
  if (!permission || profile.sessionType !== "NORMAL" || !permission.roles.includes(profile.roleCode)) forbidden();
  const session = (await snapshot(id))?.value;
  if (!session || session.profile.context !== profile.context) throw new ApiError(401, "ADMIN_EXPIRED");
  if (!session.staffOwner) throw new ApiError(409, "ADMIN_STAFF_LOGIN");
  return staffSlot<Entry>(session.staffOwner, group);
}

function scope(group: string) {
  return group === "driver" ? "adminStaff" : group === "master" ? "opsStaff" : group;
}

// This authenticated BFF operation never returns a credential, input or digest.
// Acknowledgement is separate: a successful upstream response may be lost.
export async function staffRecovery(id: string, profile: Profile, input: Record<string, unknown>) {
  const { group, confirm } = input;
  if (Object.keys(input).some(k => !["group", "context", "confirm"].includes(k)) ||
      typeof group !== "string" || !["adminStaff", "driver", "centralStaff", "opsStaff"].includes(group)) invalid();
  const slot = await slotFor(id, profile, scope(group));
  const current = await slot.read();
  if (confirm !== undefined) {
    if (!current || current.value.pending.requestId !== confirm || current.value.state !== "done")
      throw new ApiError(409, "ADMIN_STAFF_PENDING");
    await slot.write(current.raw, null);
    return { pending: null };
  }
  const pending = current?.value.pending;
  if (pending) {
    const check = staffReceipt(pending);
    requestFor(accountCommands[check.command], profile, check.args);
  }
  return { pending: pending ?? null };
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
    const slot = await slotFor(id, profile, command.slice(0, -"Result".length));
    const current = await slot.read();
    if (!current) return send();
    const { value, raw } = current;
    const check = staffReceipt(value.pending);
    if (check.args.params?.requestId !== input.params?.requestId || check.args.query?.action !== input.query?.action ||
        value.pending.targetId !== input.query?.targetAccountId) return send();
    if ((value.busyUntil ?? 0) > Date.now()) throw new ApiError(409, "ADMIN_STAFF_PENDING");
    const result = await send();
    const { result: status } = staffReceiptResult(result.httpStatus, result.data, value.pending.targetId);
    // A stale lookup must not turn a confirmed write into a resend permit.
    if (value.state === "done") {
      if (status === "NOT_RECEIVED") throw new ApiError(502, "ADMIN_RESPONSE");
      return result;
    }
    const state = status === "DONE" ? "done" : status === "NOT_RECEIVED" ? "absent" : "waiting";
    await slot.write(raw, { ...value, state });
    return result;
  }

  const slot = await slotFor(id, profile, scope(pending.group));
  const current = await slot.read();
  const fields = Object.entries(input.body ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const fingerprint = staffDigest("input", [pending, fields]);
  if (current) {
    if (current.value.pending.requestId !== pending.requestId || current.value.state !== "absent")
      throw new ApiError(409, "ADMIN_STAFF_PENDING");
    if (current.value.fingerprint !== fingerprint) throw new ApiError(409, "ADMIN_STAFF_INPUT");
  }
  const entry: Entry = { pending, fingerprint, state: "waiting", until: Date.now() + recoveryMs };
  const claim = await slot.write(current?.raw ?? "", { ...entry, busyUntil: Date.now() + 60_000 });
  let result;
  try {
    result = await send();
  } catch (error) {
    const rejected = error instanceof ApiError && error.status >= 400 && error.status < 500 &&
      error.status !== 401 && !["ADMIN_CONTEXT","GWY_TENANT_MISMATCH","ACC_RESULT_UNCONFIRMED"].includes(error.code);
    await slot.write(claim, rejected ? null : entry);
    throw error;
  }
  if (confirmed(result, pending, input.body?.roleCode)) entry.state = "done";
  await slot.write(claim, entry);
  return result;
}
