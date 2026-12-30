import { central, local, object, validTenant, type Profile } from "./access";
import { reservationCommands, type Reservation } from "./tenant-reservations";
import { uuid7, type Command, type Params } from "./commands";

const list = "/central/tenant/tenants";
const tenant = list + "/:tenantId";
const own = "/admin/tenant/tenants/:tenantId";
const master = ["CENTRAL_MASTER"] as const;
const fields = ["tenantName", "officialCode", "mapBounds", "documentNo", "receivedOn", "confirmedPastTenantIds"];
const paging = ["cursor", "size"];

const self = ["TENANT_MASTER"] as const;
const ownRequests = "/admin/tenant/activation-requests";
const requests = "/central/tenant/activation-requests";
const filters = [...paging, "status", "requestType"];
export const requestStates = { PENDING: "대기", ACCEPTED: "수락", REJECTED: "반려", CANCELLED: "취소", INVALID: "무효" };
export const requestTypes = { ACTIVATE: "활성화", RESUME: "운영 재개" };
export const statuses = { REGISTERED: "등록 대기", READY: "운영 준비", ACTIVE: "운영 중", PAUSED: "운영 중지", ENDED: "종료" };

const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const version = (v: unknown) => Number.isSafeInteger(v) && Number(v) >= 1;
const code = (v: unknown) => typeof v === "string" && /^\d{10}$/.test(v);
const optional = (v: unknown) => v == null || v === "";
function documentPair(body: Record<string, unknown>) {
  const { documentNo, receivedOn } = body;
  if (documentNo === undefined && receivedOn === undefined) return true;
  if (!text(documentNo) || !text(receivedOn) || !/^\d{4}-\d{2}-\d{2}$/.test(receivedOn)) return false;
  const d = new Date(receivedOn);
  return Number.isFinite(d.getTime()) && d.toISOString().startsWith(receivedOn);
}
function validForm(body: Params["body"], edit: boolean) {
  if (!body || !documentPair(body)) return false;
  const { tenantName, officialCode, mapBounds: bounds, confirmedPastTenantIds: ids, reason } = body;
  if (ids !== undefined && (!Array.isArray(ids) || !ids.every(validTenant) || new Set(ids).size !== ids.length)) return false;
  if (edit && (!version(body.expectedVersion) || (reason !== undefined && !text(reason)) ||
      [tenantName, officialCode, bounds].every(v => v === undefined))) return false;
  if ((!edit || tenantName !== undefined) && !text(tenantName)) return false;
  if ((!edit || officialCode !== undefined) && !code(officialCode)) return false;
  if (!edit && !text(body.documentNo)) return false;
  if (edit && bounds === undefined) return true;
  if (!object(bounds) || Object.keys(bounds).length !== 4) return false;
  const { southLatitude: s, northLatitude: n, westLongitude: w, eastLongitude: e } = bounds;
  const coordinate = (v: unknown, max: number): v is number =>
    typeof v === "number" && Math.abs(v) <= max && Number(v.toFixed(7)) === v;
  return coordinate(s, 90) && coordinate(n, 90) && coordinate(w, 180) && coordinate(e, 180) && s < n && w < e;
}
function page({query = {}}: Params) {
  const {size, cursor, status, requestType, operationStatus, hasPendingRequest, keyword} = query;
  return (optional(size) || (/^(?:[1-9]\d?|100)$/.test(String(size)))) &&
    (optional(cursor) || text(cursor)) && (optional(keyword) || (text(keyword) && keyword.length <= 50)) &&
    (optional(status) || Object.hasOwn(requestStates, String(status))) &&
    (optional(requestType) || Object.hasOwn(requestTypes, String(requestType))) &&
    (optional(operationStatus) || Object.hasOwn(statuses, String(operationStatus))) &&
    (optional(hasPendingRequest) || ["true", "false"].includes(String(hasPendingRequest)));
}

export const tenantCommands: Record<string, Command> = {
  ...reservationCommands,
  ownTenant: { roles: local, method: "GET", path: own },
  ownTenantHistory: { roles: local, method: "GET", path: own + "/operation-histories", query: paging, validate: page },
  tenantList: { roles: central, method: "GET", path: list, query: [...paging, "operationStatus", "hasPendingRequest", "keyword"], validate: page },
  tenantDetail: { roles: central, method: "GET", path: tenant },
  tenantHistory: { roles: central, method: "GET", path: tenant + "/operation-histories", query: paging, validate: page },
  tenantDuplicates: { roles: master, method: "POST", path: "/central/tenant/duplicate-checks",
    fields: ["tenantName", "officialCode", "excludeTenantId"],
    validate: ({body}) => !!body && (body.tenantName !== undefined || body.officialCode !== undefined) &&
      (body.tenantName === undefined || text(body.tenantName)) && (body.officialCode === undefined || code(body.officialCode)) &&
      (body.excludeTenantId === undefined || validTenant(body.excludeTenantId)) },
  tenantCreate: { roles: master, method: "POST", path: list, fields, idempotent: true, validate: ({body}) => validForm(body, false) },
  tenantEdit: { roles: master, method: "PATCH", path: tenant, fields: [...fields, "expectedVersion", "reason"], validate: ({body}) => validForm(body, true) },
  tenantIssue: { roles: master, method: "POST", path: tenant + "/master-issuances", fields: ["expectedVersion", "managerName"],
    validate: ({body}) => version(body?.expectedVersion) && text(body?.managerName) &&
      body.managerName.trim().length >= 2 && body.managerName.trim().length <= 30 },
  ownReadiness: { roles: self, method: "POST", path: own + "/readiness-checks" },
  ownActivationSubmit: { roles: self, method: "POST", path: own + "/activation-requests",
    fields: ["reason"], idempotent: true, validate: ({body}) => text(body?.reason) },
  ownActivationCancel: { roles: self, method: "POST", path: ownRequests + "/:requestId/cancellations" },
  ownActivationList: { roles: local, method: "GET", path: ownRequests, query: filters, validate: page },
  ownActivationDetail: { roles: local, method: "GET", path: ownRequests + "/:requestId" },
  activationList: { roles: central, method: "GET", path: requests, query: [...filters, "tenantId"], validate: page },
  activationDetail: { roles: central, method: "GET", path: requests + "/:requestId" },
  activationAccept: { roles: master, method: "POST", path: requests + "/:requestId/acceptances",
    fields: ["documentNo", "receivedOn"], validate: ({body}) => !!body && documentPair(body) },
  activationReject: { roles: master, method: "POST", path: requests + "/:requestId/rejections",
    fields: ["rejectReason"], validate: ({body}) => body?.rejectReason === undefined || text(body.rejectReason) },
};

export type Tenant = {
  tenantId: string; tenantName: string; officialCode: string; operationStatus: string; deploymentStatus: string;
  masterIssuanceStatus: string; hasPendingRequest?: boolean; registeredAt: string;
};

export type TenantDetail = Tenant & {
  mapBounds: { southLatitude: number; northLatitude: number; westLongitude: number; eastLongitude: number };
  version: number; availableActions: string[]; registrationDocument?: { documentNo: string; receivedOn: string };
  statusReason?: string; deploymentJobId?: string; deploymentFailureReason?: string;
  pendingRequest: { requestId: string; requestType: string; submittedAt: string } | null;
  appliedNo: number; latestChangeNo: number; reservation: Reservation | null;
  flags: Record<string, boolean>;
};

export type Comparison = {
  result: "NONE" | "BLOCKED" | "PAST_RECORD_ONLY";
  matches: { tenantId: string; tenantName: string; officialCode: string; cleanupCompletedAt: string | null }[];
};

export function tenantActions(profile: Profile, row: TenantDetail) {
  const master = profile.roleCode === "CENTRAL_MASTER" && profile.sessionType === "NORMAL" &&
    Number.isSafeInteger(row.version) && row.version >= 1 && Array.isArray(row.availableActions);
  const ready = master && row.operationStatus === "REGISTERED" && row.deploymentStatus === "COMPLETED";
  return {
    edit: master && row.operationStatus !== "ENDED" && row.availableActions.includes("EDIT_INFO"),
    issue: ready && row.masterIssuanceStatus === "NOT_ISSUED" && row.availableActions.includes("ISSUE_MASTER"),
    recheck: ready && row.masterIssuanceStatus === "UNKNOWN" && row.availableActions.includes("RECHECK_MASTER_ISSUANCE"),
  };
}

export function tenantForm(fields: Record<string, string>, current?: TenantDetail) {
  const { tenantName, officialCode, documentNo, receivedOn, reason } = fields;
  if (!text(tenantName) || !code(officialCode)) throw new Error("지자체명과 공식 코드 10자리를 확인해 주세요.");
  if ((!documentNo && !current) || ((documentNo || receivedOn) && !documentPair(fields))) throw new Error("공문 문서번호와 접수일을 함께 입력해 주세요.");
  const coordinate = (s: string, max: number) => {
    if (!/^-?\d+(?:\.\d{1,7})?$/.test(s) || Math.abs(Number(s)) > max) {
      throw new Error("위도는 ±90, 경도는 ±180 이내에서 소수점 아래 7자리까지 입력해 주세요.");
    }
    return Number(s);
  };
  const mapBounds = {
    southLatitude: coordinate(fields.southLatitude, 90), northLatitude: coordinate(fields.northLatitude, 90),
    westLongitude: coordinate(fields.westLongitude, 180), eastLongitude: coordinate(fields.eastLongitude, 180),
  };
  if (mapBounds.southLatitude >= mapBounds.northLatitude || mapBounds.westLongitude >= mapBounds.eastLongitude)
    throw new Error("남쪽 위도는 북쪽보다, 서쪽 경도는 동쪽보다 작아야 합니다.");
  return {
    tenantName, officialCode, mapBounds,
    ...(documentNo ? { documentNo, receivedOn } : {}),
    ...(current ? { expectedVersion: current.version, ...(reason && { reason }) } : {}),
  };
}

export function pastRecords(comparison: Comparison) {
  if (comparison?.result === "BLOCKED") throw new Error("현재 사용 중이거나 정리되지 않은 기록과 중복됩니다.");
  if (Array.isArray(comparison?.matches)) {
    if (comparison.result === "NONE" && comparison.matches.length === 0) return [];
    if (comparison.result === "PAST_RECORD_ONLY" && comparison.matches.length &&
        comparison.matches.every(match => validTenant(match.tenantId) && match.cleanupCompletedAt)) {
      return comparison.matches.map(match => match.tenantId);
    }
  }
  throw new Error("중복 확인 결과가 올바르지 않습니다. 다시 조회해 주세요.");
}

type RequestType = keyof typeof requestTypes;
export type ActivationRetry = {
  requestType: RequestType;
  args: {params: {tenantId: string}; body: {reason: string}; key: string};
};

export function canRetryActivation(profile: Profile, detail: TenantDetail, retry: ActivationRetry) {
  return profile.sessionType === "NORMAL" && profile.roleCode === "TENANT_MASTER" &&
    detail?.tenantId === profile.tenantId && detail.tenantId === retry.args.params.tenantId &&
    detail.operationStatus === (retry.requestType === "ACTIVATE" ? "READY" : "PAUSED") &&
    detail.pendingRequest === null && Array.isArray(detail.availableActions) &&
    detail.availableActions.includes("PRECHECK") && detail.availableActions.includes("SUBMIT_REQUEST");
}

export type Readiness = {
  requestType: RequestType; isPassed: boolean; checkedAt: string; isMigrationTarget: boolean | null;
  items: { itemCode: string; result: string; measuredCount: number | null; reasonCode: string | null;
    source: string; nextAction: string }[];
};
export type Activation = {
  requestId: string; tenantId: string; tenantName: string; requestType: RequestType;
  status: keyof typeof requestStates; reason: string; submittedAt: string; handledAt?: string;
};
type Evidence = { migrationCheck: string; policySourceRevision?: number; importVersionId?: string };
export type ActivationDetail = Activation & {
  submittedBy: string; handledBy?: string; rejectReason?: string;
  acceptanceDocument?: { documentNo: string; receivedOn: string };
  submittedCheck: Evidence & { isPolicyReady: boolean; passCount: number; returnStationCount: number;
    rentableStationCount: number; driverCount: number; migrationReason?: string };
  acceptedCheck?: Evidence; currentCheck?: Readiness;
};

export function validActivation(row: Activation, scope: string | null) {
  return !!row && typeof row.requestId === "string" && uuid7.test(row.requestId) && validTenant(row.tenantId) &&
    (!scope || row.tenantId === scope) && text(row.tenantName) && text(row.reason) && text(row.submittedAt) &&
    Object.hasOwn(requestStates, row.status) && Object.hasOwn(requestTypes, row.requestType);
}

export function validCheck(check: unknown, type: RequestType): check is Readiness {
  if (!object(check) || check.requestType !== type || !text(check.checkedAt) ||
      typeof check.isPassed !== "boolean" || !Array.isArray(check.items)) return false;
  const expected = new Set(["OPERATION_POLICY", "PASS_PRODUCT", "STATION", "BIKE", "DRIVER"]);
  if (type === "ACTIVATE") expected.add("MIGRATION_READY");
  let passed = true;
  for (const item of check.items) {
    if (!object(item) || !text(item.itemCode) || !expected.delete(item.itemCode) ||
        !text(item.result) || !["MET", "NOT_MET", "UNKNOWN", "NOT_APPLICABLE"].includes(item.result) ||
        (item.result === "NOT_APPLICABLE" && item.itemCode !== "MIGRATION_READY") ||
        !text(item.nextAction) || (item.reasonCode != null && !text(item.reasonCode)) ||
        (item.measuredCount != null && (!Number.isSafeInteger(item.measuredCount) || Number(item.measuredCount) < 0))) return false;
    if (item.result === "NOT_MET" || item.result === "UNKNOWN") passed = false;
  }
  return !expected.size && passed === check.isPassed;
}

export function submission(data: unknown, status: number, type: RequestType) {
  if (object(data) && validCheck(data.check, type)) {
    if (status === 201 && data.result === "SUBMITTED" && data.check.isPassed &&
        data.requestStatus === "PENDING" && text(data.requestId) && uuid7.test(data.requestId))
      return { check: data.check, requestId: data.requestId };
    if (status === 200 && data.result === "NOT_PASSED" && !data.check.isPassed &&
        data.requestId == null && data.requestStatus == null) return { check: data.check };
  }
  throw new Error("요청 접수 결과를 확인할 수 없습니다. 목록에서 처리 여부를 확인해 주세요.");
}

export type Decision = "activationAccept" | "activationReject" | "ownActivationCancel";

export function decisionResult(action: Decision, row: Activation, data: unknown, status: number) {
  if (status === 200 && object(data) && data.requestId === row.requestId) {
    if (action === "ownActivationCancel" && data.requestStatus === "CANCELLED") return;
    if (data.tenantId === row.tenantId) {
      if (action === "activationReject" && data.requestStatus === "REJECTED") return;
      if (action === "activationAccept" && validCheck(data.check, row.requestType)) {
        if (data.result === "ACCEPTED" && data.requestStatus === "ACCEPTED" &&
            data.operationStatus === "ACTIVE" && data.check.isPassed) return;
        if (data.result === "NOT_PASSED" && data.requestStatus === "PENDING" && !data.check.isPassed)
          return data.check;
      }
    }
  }
  throw new Error("처리 결과를 확인할 수 없습니다. 최신 요청 상태를 확인해 주세요.");
}
