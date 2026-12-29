import { central, local, object, validTenant, type Profile, type Role } from "./access";
import { uuid7, type Command, type Params } from "./commands";

const root = ["ROOT"] as const;
const tenantMaster = ["TENANT_MASTER"] as const;
const centralMaster = ["CENTRAL_MASTER"] as const;
const paging = ["cursor", "size"];
const search = [...paging, "name", "loginId", "status"];
const issue = ["name", "issueRequestId"];
const password = ["changeRequestId", "reason"];
const reissue = [...password, "action", "newName"];

function text(value: unknown, min: number, max: number): value is string {
  if (typeof value !== "string" || value !== value.trim()) return false;
  const chars = Array.from(value);
  return chars.length >= min && chars.length <= max &&
    chars.every(char => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127);
}

const phone = (value: unknown) => typeof value === "string" && /^[0-9]{10,11}$/.test(value);
const uuid = (value: unknown): value is string => typeof value === "string" && uuid7.test(value);
const stateVersion = (version: unknown) => typeof version === "number" && Number.isSafeInteger(version) && version >= 0;
const validState = ({ body }: Params) => stateVersion(body?.expectedStateVersion);
const validPasswordRequest = ({ body }: Params) => uuid(body?.changeRequestId) && text(body?.reason, 5, 200);
const validChange = (input: Params) => validPasswordRequest(input) &&
  (input.body?.action === "REPLACE" ? text(input.body.newName, 2, 30)
    : input.body?.action === "REISSUE" && input.body.newName === undefined);

function validSearch({ query = {} }: Params, driver = false) {
  const { name, loginId, status, roleCode, cursor, size } = query;
  return (name == null || name === "" || text(name, 1, 30)) &&
    (loginId == null || loginId === "" || text(loginId, 1, 40)) &&
    (status == null || status === "" || status === "ACTIVE" || status === "STOPPED" || (driver && status === "STOPPING")) &&
    (roleCode == null || roleCode === "" || roleCode === "CENTRAL_GENERAL" ||
      roleCode === "TENANT_MASTER" || roleCode === "BILLING_OPERATOR") &&
    (cursor == null || typeof cursor === "string") &&
    (size == null || (typeof size === "number" && Number.isInteger(size) && size >= 1 && size <= 100));
}

function validReceipt({ query = {} }: Params, group: string) {
  const { action, targetAccountId } = query;
  if (action === "ISSUE_ADMIN" || (group === "admin" && action === "ISSUE_DRIVER")) {
    return targetAccountId == null;
  }
  if (action !== "REISSUE" && action !== "REPLACE") return false;
  // ROOT acts on the sole central master without selecting an account.
  if (group === "ops") return targetAccountId == null || (action === "REISSUE" && uuid(targetAccountId));
  return uuid(targetAccountId);
}

// Account and tenant are central services. Even /admin routes use the tenant
// in the authenticated session, without a client-selected X-Tenant-ID.
function staff(
  group: string, resource: string, readers: readonly Role[], writers: readonly Role[],
): Record<string, Command> {
  const path = "/" + group + "/account/" + resource;
  const item = path + "/:accountId";
  return {
    [group + "StaffList"]: { roles: readers, method: "GET", path, validate: input => validSearch(input),
      query: group === "central" ? [...search, "tenantId", "roleCode"] : search },
    [group + "StaffDetail"]: { roles: readers, method: "GET", path: item },
    [group + "StaffIssue"]: { roles: writers, method: "POST", path,
      fields: group === "central" ? [...issue, "roleCode"] : issue,
      validate: ({ body }) => text(body?.name, 2, 30) && uuid(body?.issueRequestId) &&
        (group !== "central" || body?.roleCode === "CENTRAL_GENERAL" || body?.roleCode === "BILLING_OPERATOR") },
    [group + "StaffStop"]: { roles: writers, method: "POST", path: item + "/stops", fields: ["expectedStateVersion"], validate: validState },
    [group + "StaffResume"]: { roles: writers, method: "POST", path: item + "/resumes", fields: ["expectedStateVersion"], validate: validState },
    [group + "StaffReissue"]: { roles: writers, method: "POST", path: item + "/reissues",
      fields: group === "ops" ? password : reissue, validate: group === "ops" ? validPasswordRequest : validChange },
    [group + "StaffResult"]: { roles: writers, method: "GET", path: "/" + group + "/account/staff-requests/:requestId",
      query: ["action", "targetAccountId"], validate: input => validReceipt(input, group) },
  };
}

const drivers = "/admin/account/drivers";
const driver = drivers + "/:driverId";
const master = "/ops/account/central-masters";

export const accountCommands: Record<string, Command> = {
  ...staff("admin", "admins", local, tenantMaster),
  ...staff("central", "admins", central, centralMaster),
  ...staff("ops", "operators", root, root),
  masterIssue: { roles: root, method: "POST", path: master, fields: ["name"], validate: ({ body }) => text(body?.name, 2, 30) },
  masterReissue: { roles: root, method: "POST", path: master + "/reissues", fields: reissue, validate: validChange },
  tenantMasterDetail: { roles: central, method: "GET", path: "/central/account/tenant-masters/:tenantId" },
  driverList: { roles: tenantMaster, method: "GET", path: drivers, query: search, validate: input => validSearch(input, true) },
  driverDetail: { roles: tenantMaster, method: "GET", path: driver },
  driverStopResult: { roles: tenantMaster, method: "GET", path: driver + "/stop-result" },
  driverIssue: { roles: tenantMaster, method: "POST", path: drivers, fields: [...issue, "phone"],
    validate: ({ body }) => uuid(body?.issueRequestId) && text(body?.name, 2, 30) && phone(body?.phone) },
  driverEdit: { roles: tenantMaster, method: "PATCH", path: driver, fields: ["name", "phone"],
    validate: ({ body }) => !!body && (body.name !== undefined || body.phone !== undefined) &&
      (body.name === undefined || text(body.name, 2, 30)) && (body.phone === undefined || phone(body.phone)) },
  driverResume: { roles: tenantMaster, method: "POST", path: driver + "/resumes", fields: ["stopRequestId"],
    validate: ({ body }) => uuid(body?.stopRequestId) },
  driverReissue: { roles: tenantMaster, method: "POST", path: driver + "/reissues", fields: password, validate: validPasswordRequest },
};

export type Staff = {
  accountId?: string; driverId?: string; loginId: string; name: string; roleCode?: Role;
  status: "ACTIVE" | "STOPPED" | "STOPPING"; tenantId?: string | null; phone?: string;
  isChangeRequired: boolean; issuedAt: string; temporaryExpiresAt?: string | null;
  stateVersion?: number | null; stopReason?: string | null; currentStopRequestId?: string | null; updatedAt?: string;
};

// Summary responses omit the local tenant. Admin detail includes it, while
// driver responses never carry tenantId and are scoped by the authenticated user.
export function visibleStaff(profile: Profile, group: StaffGroup, row: unknown, detail = false): row is Staff {
  if (profile.sessionType !== "NORMAL" || !object(row) || typeof row.name !== "string" || !row.name ||
      typeof row.loginId !== "string" || !row.loginId || typeof row.issuedAt !== "string" ||
      typeof row.isChangeRequired !== "boolean" ||
      !(row.status === "ACTIVE" || row.status === "STOPPED" || (group === "driver" && row.status === "STOPPING"))) return false;
  if (group === "driver" || group === "adminStaff") {
    if (!validTenant(profile.tenantId) || (row.tenantId != null && row.tenantId !== profile.tenantId)) return false;
    if (group === "driver") return profile.roleCode === "TENANT_MASTER" && uuid(row.driverId) &&
      row.accountId == null && row.roleCode == null && phone(row.phone);
    if (detail && row.tenantId !== profile.tenantId) return false;
  }
  if (!uuid(row.accountId) || row.driverId != null) return false;
  if (group === "adminStaff") return (profile.roleCode === "TENANT_MASTER" || profile.roleCode === "TENANT_GENERAL") &&
    (row.roleCode === "TENANT_MASTER" || (profile.roleCode === "TENANT_MASTER" && row.roleCode === "TENANT_GENERAL"));
  if (group === "opsStaff") return profile.roleCode === "ROOT" && row.roleCode === "ACCOUNT_OPERATOR" && row.tenantId == null;
  if (group !== "centralStaff" || !(profile.roleCode === "CENTRAL_MASTER" || profile.roleCode === "CENTRAL_GENERAL")) return false;
  if (row.roleCode === "TENANT_MASTER") return validTenant(row.tenantId);
  return profile.roleCode === "CENTRAL_MASTER" && row.tenantId == null &&
    (row.roleCode === "CENTRAL_GENERAL" || row.roleCode === "BILLING_OPERATOR");
}

export function staffActions(profile: Profile, target: Staff) {
  const driver = target.driverId != null;
  const identity = driver ? uuid(target.driverId) && target.accountId == null && target.roleCode == null : uuid(target.accountId);
  const valid = profile.sessionType === "NORMAL" && target.stopReason !== "TERMINATED" &&
    identity && (target.status === "ACTIVE" || target.status === "STOPPED") && (
      (profile.roleCode === "ROOT" && target.roleCode === "ACCOUNT_OPERATOR" && target.tenantId == null) ||
      (profile.roleCode === "CENTRAL_MASTER" && (target.roleCode === "TENANT_MASTER"
        ? validTenant(target.tenantId)
        : (target.roleCode === "CENTRAL_GENERAL" || target.roleCode === "BILLING_OPERATOR") && target.tenantId == null)) ||
      (profile.roleCode === "TENANT_MASTER" && validTenant(profile.tenantId) && ((driver &&
        (target.tenantId == null || target.tenantId === profile.tenantId)) ||
        (target.roleCode === "TENANT_GENERAL" && profile.tenantId === target.tenantId)))
    );
  const change = valid && !driver && target.roleCode !== "TENANT_MASTER" && stateVersion(target.stateVersion);
  const reissue = valid && target.status === "ACTIVE";
  return {
    reissue,
    replace: reissue && !driver && target.roleCode !== "BILLING_OPERATOR" && target.roleCode !== "ACCOUNT_OPERATOR",
    stop: change && target.status === "ACTIVE",
    resume: (change || (valid && driver && uuid(target.currentStopRequestId))) && target.status === "STOPPED" && target.stopReason === "ADMIN",
    edit: valid && driver,
  };
}

export type StaffAction = "Issue" | "Reissue" | "Replace" | "Stop" | "Resume" | "Edit";
export type StaffGroup = "adminStaff" | "centralStaff" | "opsStaff" | "driver" | "master";
export type Receipt = { command: string; args: Params };

export type StaffPending = {
  group: StaffGroup; action: "Issue" | "Reissue" | "Replace"; requestId: string; targetId?: string;
};

export function staffRecoveryTarget(profile: Profile, pending: StaffPending, row: unknown): row is Staff {
  const { group, action, targetId } = pending;
  if (action === "Issue" || !targetId || !visibleStaff(profile, group, row, true) ||
      (group === "driver" ? row.driverId : row.accountId) !== targetId) return false;
  const allowed = staffActions(profile, row);
  return action === "Replace" ? allowed.replace : action === "Reissue" && allowed.reissue;
}

// Issuance has no target ID yet. Conservatively serialize it per resource;
// replacement and password reset on the same account are never independent.
export function sameStaffTarget(a: StaffPending, group: StaffGroup, targetId?: string) {
  return a.group === group && a.targetId === targetId;
}

export type StaffHistory = {
  pending: StaffPending | null;
  others?: StaffPending[];
  absent?: string[];
};

export function staffReceipt({ group, action, requestId, targetId }: StaffPending): Receipt {
  const operation = action === "Issue" ? group === "driver" ? "ISSUE_DRIVER" : "ISSUE_ADMIN" : action.toUpperCase();
  return {
    command: (group === "driver" ? "adminStaff" : group === "master" ? "opsStaff" : group) + "Result",
    args: { params: { requestId }, query: { action: operation, targetAccountId: targetId } },
  };
}

// Issuance returns a credential once. Replayed changes and withheld passwords
// can confirm the change without returning a password or an expiry.
export function validCredentialResult(group: StaffGroup, action: StaffAction, data: unknown, requestedRole?: unknown) {
  if (!object(data) || typeof data.loginId !== "string" || !data.loginId.trim()) return false;
  const absent = data.temporaryPassword == null && data.temporaryExpiresAt == null;
  const issued = typeof data.temporaryPassword === "string" && !!data.temporaryPassword.trim() &&
    typeof data.temporaryExpiresAt === "string" && Number.isFinite(Date.parse(data.temporaryExpiresAt));
  if (action === "Issue") {
    if (group === "centralStaff" && data.roleCode !== requestedRole) return false;
    if (group === "opsStaff" && data.roleCode !== "ACCOUNT_OPERATOR") return false;
    if (group === "master") return data.result === undefined && issued;
    return data.result === "ISSUED" ? issued : data.result === "ALREADY_ISSUED" && absent;
  }
  return (action === "Replace" || action === "Reissue") && data.result === "DONE" &&
    typeof data.isPasswordWithheld === "boolean" && (absent || (!data.isPasswordWithheld && issued));
}

export function staffReceiptResult(status: number, data: unknown, targetId?: string) {
  if (status === 200 && object(data)) {
    if (data.result === "DONE" && uuid(data.accountId) && (!targetId || data.accountId === targetId) &&
        typeof data.loginId === "string" && data.loginId.trim()) return { result: "DONE" as const, loginId: data.loginId };
    if ((data.result === "PROCESSING" || data.result === "NOT_RECEIVED") &&
        data.accountId == null && data.loginId == null && data.name == null) return { result: data.result };
  }
  throw new Error("처리 결과를 확인할 수 없습니다.");
}

export function staffRequest(group: StaffGroup, action: StaffAction, target: Partial<Staff> | undefined,
  fields: Record<string, string>, requestId: string) {
  const driver = group === "driver";
  if ((action === "Issue" || action === "Replace" || action === "Edit") && !text(fields.name, 2, 30)) {
    throw new Error("이름을 앞뒤 공백 없이 2~30자로 입력해 주세요.");
  }
  if (driver && (action === "Issue" || action === "Edit") && !phone(fields.phone)) {
    throw new Error("연락처는 숫자 10~11자리로 입력해 주세요.");
  }
  if ((action === "Replace" || action === "Reissue") && !text(fields.reason, 5, 200)) {
    throw new Error("사유를 앞뒤 공백 없이 5~200자로 입력해 주세요.");
  }
  const id = target?.driverId ?? target?.accountId;
  const params: Record<string, string> = {};
  if (id) params[driver ? "driverId" : "accountId"] = id;
  const command = group + (action === "Replace" ? "Reissue" : action);
  const body: Record<string, unknown> = {};
  let check: Receipt | undefined;
  switch (action) {
    case "Issue":
      body.name = fields.name;
      if (group === "centralStaff") body.roleCode = fields.roleCode;
      if (driver) body.phone = fields.phone;
      if (group !== "master") {
        body.issueRequestId = requestId;
        check = staffReceipt({ group, action, requestId });
      }
      break;
    case "Replace":
    case "Reissue":
      body.changeRequestId = requestId;
      body.reason = fields.reason;
      if (!driver && group !== "opsStaff") body.action = action.toUpperCase();
      if (action === "Replace") body.newName = fields.name;
      check = staffReceipt({ group, action, requestId, targetId: id });
      break;
    case "Edit":
      if (fields.name !== target?.name) body.name = fields.name;
      if (fields.phone !== target?.phone) body.phone = fields.phone;
      if (!Object.keys(body).length) throw new Error("수정할 내용을 입력해 주세요.");
      break;
    case "Stop":
    case "Resume":
      if (driver) body.stopRequestId = target?.currentStopRequestId;
      else body.expectedStateVersion = target?.stateVersion;
  }
  return { command, args: { params, body }, check };
}
