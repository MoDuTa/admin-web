import { object, validTenant, type Profile } from "./access";
import type { Command, Params } from "./commands";
import type { TenantHistoryRow } from "./tenant-history";
import type { TenantDetail } from "./tenants";

export type Reservation = {
  reservationNo: number; targetStatus: "PAUSED" | "ENDED"; effectiveAt: string; flags: Record<string, boolean>;
  status: "RESERVED" | "REPLACED" | "CANCELLED" | "APPLIED"; previousReservationNo: number | null;
  reason: string; requestedBy: string; closedChangeNo: number | null;
};

export type ReservationResult = {
  tenantId: string; operationStatus: string; version: number; appliedNo: number; latestChangeNo: number;
  reservation: Reservation; closedReservationNo: number | null;
};

const operations = {
  SCHEDULE_PAUSE: "SchedulePause", REPLACE_PAUSE: "ReplacePause", CANCEL_PAUSE: "CancelPause",
  SCHEDULE_END: "ScheduleEnd", REPLACE_END: "ReplaceEnd", CANCEL_END: "CancelEnd",
};
export type ReservationAction = keyof typeof operations;

const text = (value: unknown): value is string => typeof value === "string" && !!value.trim();
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;

function calendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

// Tenant detail can contain the database offset and fractional seconds. The
// write response represents the same instant in KST.
export function validReservationTime(value: unknown): value is string {
  return typeof value === "string" && calendarDate(value.slice(0, 10)) &&
    /^T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:(?:0\d|1[0-7]):[0-5]\d|18:00))$/.test(value.slice(10)) &&
    Number.isFinite(Date.parse(value));
}

function sameInstant(a: string, b: string) {
  const fraction = (value: string) => (value.match(/\.(\d+)/)?.[1] ?? "").padEnd(9, "0");
  return Date.parse(a) === Date.parse(b) && fraction(a) === fraction(b);
}

export type ReservationCheckpoint = {
  kind: "unknown"; version: number; latestChangeNo?: number; number?: number;
};

export function reservationCheckpoint(row: TenantDetail): ReservationCheckpoint {
  return { kind: "unknown", version: row.version, latestChangeNo: row.latestChangeNo, number: row.reservation?.reservationNo };
}

export function readCheckpoint(entry: unknown): ReservationCheckpoint | undefined {
  if (!object(entry) || entry.kind !== "unknown" || !positive(entry.version) ||
      (entry.number !== undefined && !positive(entry.number))) return;
  // Tabs opened before the change only have a version. It is not a change number.
  return { kind: "unknown", version: entry.version, number: entry.number,
    latestChangeNo: positive(entry.latestChangeNo) ? entry.latestChangeNo : undefined };
}

// This is display metadata only. Tenant returns the permitted changes in availableActions.
export function reservationOrigin(current: Reservation, rows: TenantHistoryRow[]) {
  const row = rows.find(item => item.reservationNo === current.reservationNo && item.changeNo === current.reservationNo &&
    (item.operationType === "SCHEDULE" || item.operationType === "REPLACE") &&
    (item.actorRole === "CENTRAL_MASTER" || item.actorRole === "TENANT_MASTER") &&
    (!item.after?.targetStatus || item.after.targetStatus === current.targetStatus) &&
    (!item.after?.effectiveAt || sameInstant(item.after.effectiveAt, current.effectiveAt)));
  if (row) return { actorRole: row.actorRole, documentNo: row.documentNo, receivedOn: row.receivedOn };
}

function reservationGroup(scope: "own" | "tenant", kind: "Pause" | "End"): Record<string, Command> {
  const central = scope === "tenant";
  const path = (central ? "/central" : "/admin") + "/tenant/tenants/:tenantId/" + kind.toLowerCase() + "-reservations";
  const common = ["expectedVersion", "reason", ...(central ? ["documentNo", "receivedOn"] : []),
    ...(kind === "End" ? ["confirmText"] : [])];
  function command(suffix = ""): Command {
    const cancel = suffix === "cancellations";
    return {
      roles: [central ? "CENTRAL_MASTER" : "TENANT_MASTER"], method: "POST",
      path: path + (suffix ? "/:reservationNo/" + suffix : ""),
      fields: cancel ? common : [...common, "effectiveAt"],
      validate: ({ params, body }: Params) => !!body && validTenant(params?.tenantId) &&
        (!suffix || (/^[1-9]\d*$/.test(params.reservationNo) && positive(Number(params.reservationNo)))) &&
        positive(body.expectedVersion) && text(body.reason) &&
        (!central || (text(body.documentNo) && calendarDate(body.receivedOn))) &&
        (kind !== "End" || body.confirmText === params.tenantId) &&
        (body.effectiveAt === undefined || validReservationTime(body.effectiveAt)),
    };
  }
  return {
    [scope + "Schedule" + kind]: command(),
    [scope + "Replace" + kind]: command("replacements"),
    [scope + "Cancel" + kind]: command("cancellations"),
  };
}

export const reservationCommands: Record<string, Command> = {
  ...reservationGroup("own", "Pause"),
  ...reservationGroup("tenant", "Pause"),
  ...reservationGroup("tenant", "End"),
};

const flagNames = ["isSelectable", "isMapVisible", "isPurchaseAllowed", "isRentalAllowed",
  "isPolicySaveAllowed", "isAccountManageAllowed", "isAssetRegistrationAllowed"];

function validReservation(value: unknown): value is Reservation {
  if (!object(value)) return false;
  const { reservationNo, previousReservationNo, flags } = value;
  return positive(reservationNo) && (previousReservationNo === null ||
      (positive(previousReservationNo) && previousReservationNo < reservationNo)) &&
    (value.targetStatus === "PAUSED" || value.targetStatus === "ENDED") &&
    (value.status === "RESERVED" ? value.closedChangeNo === null :
      (value.status === "CANCELLED" && positive(value.closedChangeNo) && value.closedChangeNo > reservationNo)) &&
    validReservationTime(value.effectiveAt) && text(value.reason) && text(value.requestedBy) &&
    object(flags) && flagNames.every(name => typeof flags[name] === "boolean");
}

export function validReservationState(row: TenantDetail) {
  if (!row || !validTenant(row.tenantId) || !positive(row.version) || !positive(row.appliedNo) ||
      !positive(row.latestChangeNo) || row.appliedNo > row.latestChangeNo ||
      !["REGISTERED", "READY", "ACTIVE", "PAUSED", "ENDED"].includes(row.operationStatus)) return false;
  const r = row.reservation;
  if (r === null) return true;
  if (!validReservation(r) || r.status !== "RESERVED" || row.operationStatus === "ENDED" ||
      r.reservationNo > row.latestChangeNo || r.reservationNo === row.appliedNo) return false;
  // An end reservation survives a later transition to READY or ACTIVE.
  if (r.reservationNo < row.appliedNo)
    return r.targetStatus === "ENDED" && ["READY", "ACTIVE"].includes(row.operationStatus);
  return r.targetStatus === "ENDED" || row.operationStatus === "ACTIVE";
}

function actionsForState(row: TenantDetail): ReservationAction[] {
  if (!validReservationState(row) || row.operationStatus === "ENDED" ||
      !Array.isArray(row.availableActions) || !row.availableActions.every(text)) return [];
  return (Object.keys(operations) as ReservationAction[]).filter(action => {
    const end = action.endsWith("_END");
    return row.availableActions.includes(action) && (end || row.operationStatus === "ACTIVE") &&
      (action.startsWith("SCHEDULE") ? !row.reservation : row.reservation?.targetStatus === (end ? "ENDED" : "PAUSED"));
  });
}

export function reservationActions(profile: Profile, row: TenantDetail, now = Date.now()): ReservationAction[] {
  const central = profile.roleCode === "CENTRAL_MASTER" && profile.tenantId === null;
  if (profile.sessionType !== "NORMAL" || !row ||
      (!central && (profile.roleCode !== "TENANT_MASTER" || row.tenantId !== profile.tenantId))) return [];
  const allowed = actionsForState(row);
  if (!allowed.length || (row.reservation && Date.parse(row.reservation.effectiveAt) <= now)) return [];
  // InspectTenant omits local changes to a centrally scheduled pause. The
  // requestedBy account number does not identify the requesting role.
  return central ? allowed : allowed.filter(action => action.endsWith("_PAUSE"));
}

export function reservationRequest(profile: Profile, row: TenantDetail, action: ReservationAction,
    fields: Record<string, string>, now = Date.now()) {
  if (!reservationActions(profile, row, now).includes(action))
    throw new Error("현재 예약을 변경할 수 없습니다. 최신 운영 상태를 다시 조회해 주세요.");
  if (!text(fields.reason)) throw new Error("사유를 입력해 주세요.");
  const params: Record<string, string> = { tenantId: row.tenantId };
  if (row.reservation) params.reservationNo = String(row.reservation.reservationNo);
  const body: Record<string, unknown> = { expectedVersion: row.version, reason: fields.reason.trim() };
  const central = profile.roleCode === "CENTRAL_MASTER";
  if (central) {
    if (!text(fields.documentNo) || !calendarDate(fields.receivedOn))
      throw new Error("공문 문서번호와 접수일을 확인해 주세요.");
    body.documentNo = fields.documentNo.trim();
    body.receivedOn = fields.receivedOn;
  }
  if (action.endsWith("_END")) {
    if (fields.confirmText !== row.tenantId) throw new Error("확인 문구에 대상 지자체 번호를 정확히 입력해 주세요.");
    body.confirmText = fields.confirmText;
  }
  if (!action.startsWith("CANCEL") && fields.effectiveAt) {
    const raw = fields.effectiveAt;
    const at = raw + (raw.length === 16 ? ":00" : "") + "+09:00";
    if (!validReservationTime(at) || at.includes(".")) throw new Error("적용 예정 날짜와 시각을 확인해 주세요.");
    body.effectiveAt = at;
  }
  return { command: (central ? "tenant" : "own") + operations[action], params, body };
}

export function reservationResult(row: TenantDetail, action: ReservationAction, body: Record<string, unknown>,
    data: unknown, status: number): ReservationResult {
  const invalid = new Error("예약 처리 결과를 확인할 수 없습니다. 최신 상세와 운영 이력을 확인해 주세요.");
  // Validate against the submitted snapshot. The response may arrive after the previous deadline.
  if (!actionsForState(row).includes(action) || !object(body) || body.expectedVersion !== row.version) throw invalid;
  const cancel = action.startsWith("CANCEL");
  const previous = row.reservation;
  if (status !== (cancel ? 200 : 201) ||
      !object(data) || data.tenantId !== row.tenantId || data.operationStatus !== row.operationStatus ||
      !positive(data.version) || data.version !== row.version + 1 || data.appliedNo !== row.appliedNo ||
      !positive(data.latestChangeNo) || data.latestChangeNo !== row.latestChangeNo + 1 ||
      data.closedReservationNo !== (previous?.reservationNo ?? null)) throw invalid;
  const r = data.reservation;
  if (!validReservation(r) || r.targetStatus !== (action.endsWith("_END") ? "ENDED" : "PAUSED")) throw invalid;
  if (cancel) {
    // Cancellation returns the original reservation, not the cancellation reason.
    if (!previous || r.status !== "CANCELLED" || r.reservationNo !== previous.reservationNo ||
        r.previousReservationNo !== previous.previousReservationNo || r.closedChangeNo !== data.latestChangeNo ||
        r.reason !== previous.reason || r.requestedBy !== previous.requestedBy ||
        !sameInstant(r.effectiveAt, previous.effectiveAt)) throw invalid;
  } else if (r.status !== "RESERVED" || r.reservationNo !== data.latestChangeNo ||
      r.previousReservationNo !== data.closedReservationNo || r.reason !== body.reason ||
      (body.effectiveAt !== undefined &&
        (!validReservationTime(body.effectiveAt) || !sameInstant(r.effectiveAt, body.effectiveAt)))) throw invalid;
  return { tenantId: row.tenantId, operationStatus: row.operationStatus, version: data.version, appliedNo: row.appliedNo,
    latestChangeNo: data.latestChangeNo, reservation: r, closedReservationNo: previous?.reservationNo ?? null };
}

// A later version can legitimately reflect another change or the scheduler.
// At the same version the new detail must describe the acknowledged result.
export function matchesReservationRead(row: TenantDetail, result: ReservationResult) {
  if (!validReservationState(row) || row.tenantId !== result.tenantId || row.version < result.version ||
      row.latestChangeNo < result.latestChangeNo || row.appliedNo < result.appliedNo) return false;
  if (row.version > result.version && row.latestChangeNo > result.latestChangeNo) return true;
  if (row.latestChangeNo !== result.latestChangeNo || row.appliedNo !== result.appliedNo ||
      row.operationStatus !== result.operationStatus) return false;
  const expected = result.reservation;
  const current = row.reservation;
  if (expected.status === "CANCELLED") return current === null;
  return current !== null && current.reservationNo === expected.reservationNo &&
    current.targetStatus === expected.targetStatus && current.previousReservationNo === expected.previousReservationNo &&
    current.requestedBy === expected.requestedBy && current.reason === expected.reason &&
    sameInstant(current.effectiveAt, expected.effectiveAt);
}
