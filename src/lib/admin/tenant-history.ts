import { object } from "./access";
import { validReservationTime } from "./tenant-reservations";
import { statuses } from "./tenants";

type HistoryValue = {
  targetStatus?: "PAUSED" | "ENDED";
  effectiveAt?: string;
  operationStatus?: keyof typeof statuses;
};

export type TenantHistoryRow = {
  historyId: number; operationType: string; title: string; actorRole?: string; createdAt?: string;
  changeNo?: number; reservationNo?: number; documentNo?: string; receivedOn?: string; reason?: string;
  before?: HistoryValue; after?: HistoryValue; result?: string;
};

const events: Record<string, string> = {
  REGISTER: "지자체 등록", PREPARE: "준비 전환", ACCEPT: "요청 수락", REJECT: "요청 반려",
  SUBMIT: "요청 제출", WITHDRAW: "요청 취소", INVALIDATE: "요청 무효화", EDIT: "정보 수정",
  SCHEDULE: "예약 등록", REPLACE: "예약 교체", CANCEL: "예약 취소", APPLY: "상태 적용",
  ISSUE: "계정 발급", CLEANUP: "정리 완료", JOB_REQUEST: "인프라 요청", JOB_RESULT: "인프라 결과",
  CORRECT: "정정", NAME_ALERT: "명칭 알림", ACK: "사본 확인",
};

const text = (value: unknown) => typeof value === "string" && value.trim() ? value : undefined;
const number = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;

// API-TNT-03/16 only expose the new reservation number on REPLACE. APPLY
// records the actual state transition, but createdAt is still the work log time.
function summary(value: unknown, applied: boolean): HistoryValue | undefined {
  if (!object(value)) return;
  if (applied) {
    const status = value.operationStatus;
    if (typeof status === "string" && Object.hasOwn(statuses, status))
      return { operationStatus: status as keyof typeof statuses };
    return;
  }
  const { targetStatus, effectiveAt } = value;
  const data: HistoryValue = {};
  if (targetStatus === "PAUSED" || targetStatus === "ENDED") data.targetStatus = targetStatus;
  if (validReservationTime(effectiveAt)) data.effectiveAt = effectiveAt;
  if (data.targetStatus || data.effectiveAt) return data;
}

function title(operation: string, before?: HistoryValue, after?: HistoryValue) {
  const target = operation === "APPLY" ? after?.operationStatus : after?.targetStatus ?? before?.targetStatus;
  const name = target === "PAUSED" ? "운영 중지" : target === "ENDED" ? "운영 종료" : undefined;
  if (name) {
    if (operation === "APPLY") return name + " 적용";
    if (operation === "SCHEDULE") return name + " 예정 등록";
    if (operation === "CANCEL") return name + " 예정 취소";
    if (operation === "REPLACE" && (!before?.targetStatus || before.targetStatus === target)) return name + " 예정 교체";
  }
  return Object.hasOwn(events, operation) ? events[operation] : "기타 변경";
}

export function tenantHistoryRow(value: unknown, tenantId?: string): TenantHistoryRow | undefined {
  if (!object(value) || (tenantId !== undefined && value.tenantId !== undefined && value.tenantId !== tenantId)) return;
  const historyId = number(value.historyId);
  const operationType = text(value.operationType);
  if (!historyId || !operationType) return;
  const applied = operationType === "APPLY";
  const before = applied || operationType === "REPLACE" || operationType === "CANCEL"
    ? summary(value.beforeValue, applied) : undefined;
  const after = applied || operationType === "REPLACE" || operationType === "SCHEDULE"
    ? summary(value.afterValue, applied) : undefined;
  const receivedOn = text(value.receivedOn);
  return {
    historyId, operationType, title: title(operationType, before, after), before, after,
    actorRole: text(value.actorRole), reason: text(value.reason), documentNo: text(value.documentNo),
    receivedOn: receivedOn && validReservationTime(receivedOn + "T00:00:00Z") ? receivedOn : undefined,
    createdAt: validReservationTime(value.createdAt) ? value.createdAt : undefined,
    reservationNo: number(value.reservationNo), changeNo: number(value.changeNo),
    result: object(value.afterValue) ? text(value.afterValue.result) : undefined,
  };
}
