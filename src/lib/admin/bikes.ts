import { central, local, object, validTenant, type Profile } from "./access";
import { uuid7, type Command, type Params } from "./commands";

const own = { roles: local, region: "own" } as const;
const regional = { roles: central, region: "select", method: "GET" } as const;
const bikes = "/admin/bike/bikes";
const bikeFilters = ["cursor", "size", "operationStatus", "reasonType", "bikeNo"];
const bikeNumber = /^(?!000)\d{3}-(?!000000)\d{6}$/;
const numberOrRef = ({ params }: Params) => !!params && (bikeNumber.test(params.bikeRef) || uuid7.test(params.bikeRef));
const reason = (value: unknown) => typeof value === "string" && !!value.trim();
const inputType = (value: unknown) => typeof value === "string" && /^(일반|전기)형?$/.test(value.trim());

function list({query:q = {}}: Params) {
  return (!q.bikeNo || (typeof q.bikeNo === "string" && /^[0-9-]{1,10}$/.test(q.bikeNo))) &&
    (!q.operationStatus || Object.hasOwn(bikeStates, String(q.operationStatus))) &&
    (!q.reasonType || Object.hasOwn(reasons, String(q.reasonType))) &&
    (!q.bikeType || Object.hasOwn(bikeTypes, String(q.bikeType))) &&
    (q.cursor == null || (typeof q.cursor === "string" && q.cursor.length > 0)) &&
    (q.size == null || (Number.isInteger(q.size) && Number(q.size) > 0 && Number(q.size) <= 100)) &&
    Object.entries(q).every(([key,v]) => key === "size" || v == null || typeof v === "string");
}

function validDevice(id: unknown, key: unknown) {
  return typeof id === "string" && id.length > 0 && id.length <= 40 && !/[\s\p{Cc}]/u.test(id) &&
    typeof key === "string" && /^[a-zA-Z0-9+/]{42}[AEIMQUYcgkosw048]=$/.test(key);
}

export const bikeCommands: Record<string, Command> = {
  bikeCreate: { ...own, method: "POST", path: bikes, fields: ["bikeType"], idempotent: true,
    validate: ({body}) => inputType(body?.bikeType) },
  bikeList: { ...own, method: "GET", path: bikes, query: [...bikeFilters, "bikeType"], validate: list },
  bikeDetail: { ...own, method: "GET", path: bikes + "/:bikeRef", validate: numberOrRef },
  bikeType: { ...own, method: "PATCH", path: bikes + "/:bikeRef", fields: ["expectedBikeType", "bikeType", "changeReason"],
    validate: input => numberOrRef(input) && inputType(input.body?.bikeType) && reason(input.body?.changeReason) &&
      typeof input.body?.expectedBikeType === "string" && Object.hasOwn(bikeTypes, input.body.expectedBikeType) },
  centralBikeList: { ...regional, path: "/central/bike/bikes", query: bikeFilters, validate: list },
  centralBikeDetail: { ...regional, path: "/central/bike/bikes/:bikeRef", validate: numberOrRef },
  bikeBind: { ...own, method: "POST", path: bikes + "/:bikeNo/device-bindings", idempotent: true,
    fields: ["deviceId", "devicePublicKey", "configured", "changeKind", "expectedBindingId", "changeReason"],
    validate: ({params,body:b}) => !!params && bikeNumber.test(params.bikeNo) && !!b && validDevice(b.deviceId,b.devicePublicKey) &&
      b.configured === true && (b.changeKind === "INITIAL" ? Object.keys(b).length === 4 :
        (b.changeKind === "REPLACE" || b.changeKind === "LOST" || b.changeKind === "STOLEN") &&
        typeof b.expectedBindingId === "string" && uuid7.test(b.expectedBindingId) && reason(b.changeReason)) },
  bikeBlock: { ...own, method: "POST", path: bikes + "/:bikeNo/device-blocks", idempotent: true,
    fields: ["bindingId", "incidentKind"],
    validate: ({params,body:b}) => !!params && bikeNumber.test(params.bikeNo) && typeof b?.bindingId === "string" &&
      uuid7.test(b.bindingId) && (b.incidentKind === "LOST" || b.incidentKind === "STOLEN") },
};

export const bikeStates = { ACTIVE: "운영", INSPECTION: "점검", DEVICE_CHECK: "단말 확인 필요" };
export const bikeTypes = { STANDARD: "일반", ELECTRIC: "전기" };
export const reasons: Record<string, string> = {
  BREAKDOWN_REPORT: "고장 신고", FIELD_FAULT: "현장 고장", BAD_SIGNATURE: "서명 오류", COMM_FAULT: "통신 장애",
  POST_RIDE_CHECK: "이용 후 점검", UNRECOVERED: "미회수", LTE_FAULT: "LTE 장애",
};
export type Bike = {
  bikeNo: string; operationStatus: keyof typeof bikeStates;
  // Central responses omit the type and include only reason codes.
  tenantId?: string; bikeType?: keyof typeof bikeTypes;
  reasons: (string | { reasonType: string; assignedAt: string; basisId: string | null })[];
};
export type BikeDetail = Bike & {
  currentBindingId: string | null; replaceableAt: string | null;
  blockableBindings: { bindingId: string; deviceId: string | null; boundAt: string; keyState: string; expiresAt: string | null }[];
};
export function deviceFields(binding: string | null, fields: Record<string, string>) {
  const { deviceId, devicePublicKey, changeKind, changeReason } = fields;
  if (!validDevice(deviceId, devicePublicKey) || !fields.configured)
    throw new Error("단말 번호, 공개키와 단말 설정 완료 여부를 확인해 주세요.");
  const base = { deviceId, devicePublicKey, configured: true };
  if (!binding) return { ...base, changeKind: "INITIAL" };
  if (!changeReason || !["REPLACE", "LOST", "STOLEN"].includes(changeKind))
    throw new Error("교체 구분과 사유를 입력해 주세요.");
  return { ...base, changeKind, expectedBindingId: binding, changeReason };
}

const timestamp = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value));
const optionalTime = (value: unknown) => value === null || timestamp(value);

export type BikeAttempt = { fingerprint: string; key: string; block?: Record<string, unknown> };

// One outstanding block per dialog. A different operation cannot evict its recovery key.
export function bikeAttempt(previous: BikeAttempt | undefined, profile: Profile, command: string,
                            body: Record<string, unknown>, params: Params["params"], newKey: () => string): BikeAttempt {
  const fingerprint = JSON.stringify([profile.context, profile.tenantId, command, params, body]);
  if (previous?.fingerprint === fingerprint) return previous;
  if (previous?.block) throw new Error("먼저 기존 단말 차단 결과를 확인해 주세요.");
  return { fingerprint, key: newKey(), block: command === "bikeBlock" ? body : undefined };
}

export function validBlockReceipt(data: Record<string, unknown>, body: Record<string, unknown>) {
  return data.bindingId === body.bindingId && data.incidentKind === body.incidentKind && timestamp(data.incidentAt);
}

export function blockRejected(status: number, code: string) {
  return (status === 400 && code === "BIK_INVALID_REQUEST") || (status === 403 && code === "BIK_ACCESS_DENIED") ||
    (status === 404 && code === "BIK_NOT_FOUND") ||
    (status === 409 && (code === "BIK_BINDING_CONFLICT" || code === "BIK_KEY_CONFLICT"));
}

export function blockReflected(detail: BikeDetail, bindingId: string) {
  return detail.currentBindingId !== bindingId && !detail.blockableBindings.some(b => b.bindingId === bindingId);
}

export function bikeRow(row: unknown, tenant: string, centralView: boolean): row is Bike {
  if (!object(row) || !validTenant(tenant) || typeof row.bikeNo !== "string" || !bikeNumber.test(row.bikeNo) ||
      !row.bikeNo.startsWith(tenant + "-") || typeof row.operationStatus !== "string" ||
      !Object.hasOwn(bikeStates,row.operationStatus) || !Array.isArray(row.reasons)) return false;
  if (centralView) return row.reasons.every(r => typeof r === "string" && Object.hasOwn(reasons,r));
  return row.tenantId === tenant && typeof row.bikeType === "string" && Object.hasOwn(bikeTypes,row.bikeType) &&
    row.reasons.every(r => object(r) && typeof r.reasonType === "string" && Object.hasOwn(reasons,r.reasonType) &&
      timestamp(r.assignedAt) && (r.basisId == null || typeof r.basisId === "string"));
}

export function bikeDetail(row: unknown, tenant: string, bikeNo: string, centralView: boolean): row is BikeDetail {
  if (!bikeRow(row,tenant,centralView) || row.bikeNo !== bikeNo) return false;
  if (centralView) return true;
  if (!("blockableBindings" in row) || !Array.isArray(row.blockableBindings) ||
      !("currentBindingId" in row) || !("replaceableAt" in row) || !optionalTime(row.replaceableAt)) return false;
  const bindings = row.blockableBindings;
  if (!bindings.every(b => object(b) && typeof b.bindingId === "string" && uuid7.test(b.bindingId) &&
      (b.deviceId === null || typeof b.deviceId === "string") && timestamp(b.boundAt) && optionalTime(b.expiresAt) &&
      typeof b.keyState === "string" && ["CURRENT","PREVIOUS","HELD"].includes(b.keyState))) return false;
  const active = bindings.filter(b => b.keyState === "CURRENT");
  return new Set(bindings.map(b => b.bindingId)).size === bindings.length &&
    (row.currentBindingId === null ? !active.length : active.length === 1 && active[0].bindingId === row.currentBindingId);
}

// Rental's controller is pending. These shapes are deliberately absent from the live registry.
export type BikeUsage = {
  bikeNo: string; usageStatus: string; unrecoveredReason: string | null; currentStationId: string | null;
  lastLatitude: number | null; lastLongitude: number | null; locatedAt: string | null;
  isSignalLost: boolean; lteReceivedAt: string | null; isLongUnrecovered: boolean; hasPendingRestriction: boolean;
};
export type UsageHistory = {
  historyId: string; changedAt: string; fromStatus: string | null; toStatus: string; toReason: string | null;
  fromStationId: string | null; toStationId: string | null; causeType: string; causeId: string | null; actorId: string | null;
};

export function rentalSummary(usage?: BikeUsage, history?: UsageHistory[]) {
  return {
    "대여 이용 상태": usage?.usageStatus ?? "연동 준비 중",
    "현재 대여소": usage ? usage.currentStationId ?? "대여소 밖" : "연동 준비 중",
    "최근 1년 상태·대여소 변경 이력": history ? history.length + "건" : "연동 준비 중",
  };
}
