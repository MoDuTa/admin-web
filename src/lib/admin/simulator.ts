import { object, validTenant } from "./access";
import type { Command } from "./commands";

// RT-GWY-49 is central. Tenant selection is a query filter, not a regional route.
const read = (resource: string, lookup?: Lookup, query: string[] = []): Command => ({
  roles: ["ROOT"], method: "GET", path: "/ops/simulator/" + resource, query,
  validate: ({query: input = {}}) => {
    const values: Record<string, string> = {};
    for (const [key, value] of Object.entries(input)) {
      if (value == null || value === "") continue;
      if (key === "size") {
        if (!Number.isInteger(value) || Number(value) < 1 || Number(value) > 200) return false;
      } else {
        if (typeof value !== "string" || !value.trim() || (key !== "cursor" && value.length > 40)) return false;
        values[key] = value;
      }
    }
    return !lookup || !searchError(lookup, values);
  },
});
const paging = ["cursor", "size"];
export const simulatorCommands: Record<string, Command> = {
  simulatorReadiness: read("readiness"),
  simulatorDevices: read("devices", "simulatorDevices", ["tenantId", "stationId", "bikeNo", ...paging]),
  simulatorBeacons: read("beacons", "simulatorBeacons", ["tenantId", "stationId", ...paging]),
  simulatorTransactions: read("mock-transactions", "simulatorTransactions", ["paymentId", "refundId"]),
  simulatorActions: read("console-actions", "simulatorActions", ["bikeNo", "targetType", "targetId", ...paging]),
};

export const targets = { DEVICE: "가상 단말", BEACON: "가상 비콘", PG: "결제", TENANT: "지자체", NONE: "대상 없음" };
export type Lookup = "simulatorDevices" | "simulatorBeacons" | "simulatorTransactions" | "simulatorActions";

export function resetLookup(lookup: Lookup, revision = 0): { query: Record<string, string>; revision: number } | null {
  return lookup === "simulatorActions" ? { query: {}, revision } : null;
}

// SIM-07, 08 and 11 combine supplied filters with exact equality, including stationId in transit.
const filters = ["tenantId", "stationId", "bikeNo", "targetType", "targetId"];
export function matchesFilters(row: unknown, query: Record<string, string>) {
  return object(row) && filters.every(key => !query[key] || row[key] === query[key]);
}

export function searchError(lookup: Lookup, values: Record<string, string>) {
  const { tenantId, bikeNo, stationId, paymentId, refundId, targetType, targetId } = values;
  if (tenantId && !validTenant(tenantId)) return "지자체 번호는 001~999 사이의 세 자리 숫자로 입력해 주세요.";
  if (bikeNo && !/^(?!000)\d{3}-\d{6}$/.test(bikeNo)) return "자전거 번호를 001-000001 형식으로 입력해 주세요.";
  if (tenantId && bikeNo && tenantId !== bikeNo.slice(0, 3)) return "자전거 번호와 지자체 번호가 다릅니다.";
  if (lookup === "simulatorDevices" && !tenantId && !stationId && !bikeNo) return "지자체, 대여소, 자전거 번호 중 하나 이상을 입력해 주세요.";
  if (lookup === "simulatorBeacons" && !tenantId && !stationId) return "지자체 또는 대여소 번호를 입력해 주세요.";
  if (lookup === "simulatorTransactions" && !!paymentId === !!refundId) return "결제 번호와 환불 번호 중 하나만 입력해 주세요.";
  if (targetType && !Object.hasOwn(targets, targetType)) return "대상 종류를 확인해 주세요.";
  if (lookup === "simulatorActions" && targetId && !targetType) return "대상 번호를 조회하려면 대상 종류를 선택해 주세요.";
  if (targetId && (targetType === "PG" || targetType === "NONE")) return "결제와 대상 없음에는 대상 번호를 입력할 수 없습니다.";
  return "";
}

export type Anomaly = { anomalyType: string; turnedOnAt: string };
export type Readiness = {
  waitingDeviceCount: number; linkedDeviceCount: number; waitingPendingEventCount: number;
  serverKeys: { tenantId: string; isConfigured: boolean; signKeyIds: string[]; hasSealKey: boolean }[];
  pgAnomalies: Anomaly[];
  copySyncs: { tenantId: string; source: string; lastSyncedAt: string | null; failCount: number }[];
};
export type Device = {
  deviceId: string; tenantId: string; stationId: string | null; bikeNo: string; locationType: string;
  latitude: number | null; longitude: number | null; lockState: string; hasSession: boolean;
  pendingEventCount: number; ackedSeq: number; lastReportAt: string | null; anomalies: Anomaly[]; keyFingerprint: string;
};
export type Beacon = { beaconId: string; tenantId: string; stationId: string; status: string; anomalies: Anomaly[] };
export type Action = {
  operatorId: string; actionType: string; targetType: keyof typeof targets; targetId: string | null;
  bikeNo: string | null; detail: Record<string, unknown> | null; actedAt: string;
};
export type Transactions = {
  payment: { paymentId: string; amount: number; mockCard: string; result: string;
    requestedAt: string; visibleAt: string; canceledTotal: number } | null;
  cancels: { refundId: string; paymentId: string; cancelAmount: number; result: string;
    declineReason: string | null; processedAt: string }[];
};

const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const text = (value: unknown): value is string => typeof value === "string" && !!value;
const nullableText = (value: unknown) => value == null || text(value);
const validAnomalies = (items: unknown) => Array.isArray(items) &&
  items.every(row => object(row) && text(row.anomalyType) && text(row.turnedOnAt));

export function isReadiness(row: unknown): row is Readiness {
  return object(row) && count(row.linkedDeviceCount) && count(row.waitingDeviceCount) && count(row.waitingPendingEventCount)
    && validAnomalies(row.pgAnomalies)
    && Array.isArray(row.copySyncs) && row.copySyncs.every(sync => object(sync) && count(sync.failCount)
      && text(sync.source) && text(sync.tenantId) && nullableText(sync.lastSyncedAt))
    && Array.isArray(row.serverKeys) && row.serverKeys.every(key => object(key) && text(key.tenantId)
      && typeof key.isConfigured === "boolean" && typeof key.hasSealKey === "boolean"
      && Array.isArray(key.signKeyIds) && key.signKeyIds.every(text));
}

export function isTransactions(row: unknown): row is Transactions {
  return object(row) && (row.payment === null || (object(row.payment) && count(row.payment.amount)
      && count(row.payment.canceledTotal) && text(row.payment.paymentId) && text(row.payment.result)
      && text(row.payment.mockCard) && text(row.payment.requestedAt) && text(row.payment.visibleAt)))
    && Array.isArray(row.cancels) && row.cancels.every(cancel => object(cancel) && count(cancel.cancelAmount)
      && text(cancel.refundId) && text(cancel.paymentId) && text(cancel.result)
      && nullableText(cancel.declineReason) && text(cancel.processedAt));
}

export function matchesTransactions(row: unknown, query: Record<string, string>): row is Transactions {
  if (!isTransactions(row) || searchError("simulatorTransactions", query)) return false;
  const { payment, cancels } = row;
  // GetMockTransactions looks up cancellations independently of the original payment.
  if (query.paymentId) {
    return (!payment || payment.paymentId === query.paymentId) &&
      cancels.every(cancel => cancel.paymentId === query.paymentId);
  }
  // A refund selects only its own cancellation, never the payment's other refunds.
  if (!cancels.length) return payment === null;
  return cancels.length === 1 && cancels[0].refundId === query.refundId &&
    (!payment || payment.paymentId === cancels[0].paymentId);
}

export function isDevice(row: unknown): row is Device {
  return object(row) && text(row.deviceId) && text(row.bikeNo) && text(row.tenantId) && text(row.locationType)
    && nullableText(row.stationId) && (row.latitude == null || Number.isFinite(row.latitude))
    && (row.longitude == null || Number.isFinite(row.longitude)) && text(row.lockState)
    && typeof row.hasSession === "boolean" && count(row.pendingEventCount) && count(row.ackedSeq)
    && nullableText(row.lastReportAt) && validAnomalies(row.anomalies) && text(row.keyFingerprint);
}

export function isBeacon(row: unknown): row is Beacon {
  return object(row) && text(row.beaconId) && text(row.tenantId) && text(row.stationId)
    && text(row.status) && validAnomalies(row.anomalies);
}

export function isAction(row: unknown): row is Action {
  return object(row) && text(row.operatorId) && text(row.actionType) && text(row.targetType) && Object.hasOwn(targets, row.targetType)
    && nullableText(row.targetId) && nullableText(row.bikeNo) && text(row.actedAt)
    && (row.detail == null || object(row.detail));
}
