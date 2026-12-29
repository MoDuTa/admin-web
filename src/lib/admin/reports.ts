import { central, local, object, validTenant } from "./access";
import { uuid7, type Command, type Params } from "./commands";

const own = { roles: local, region: "own" } as const;
const ended = { roles: ["CENTRAL_MASTER"], region: "select" } as const;
const reports = "/admin/report/reports";
const endedReports = "/central/report/reports";
const reportQuery = ["status", "reportType", "receivedFrom", "receivedTo", "bikeNo", "isLongPending", "cursor", "size"];
const replyFields = ["version", "publicReply"];
const decisionFields = [...replyFields, "decision", "memo", "handlingMethod", "returnStationId", "siteResult", "siteStationId", "siteCheckedAt"];

export const reportCommands: Record<string, Command> = {
  reportList: { ...own, method: "GET", path: reports, query: reportQuery, validate: validQuery },
  reportDetail: { ...own, method: "GET", path: reports + "/:reportId", validate: validId },
  reportDecision: { ...own, method: "POST", path: reports + "/:reportId/decisions", fields: decisionFields, validate: validDecision },
  reportReply: { ...own, method: "PUT", path: reports + "/:reportId/reply", fields: replyFields, validate: validReply },
  endedReportList: { ...ended, method: "GET", path: endedReports, query: reportQuery, validate: validQuery },
  endedReportDetail: { ...ended, method: "GET", path: endedReports + "/:reportId", validate: validId },
  endedReportDecision: { ...ended, method: "POST", path: endedReports + "/:reportId/decisions", fields: decisionFields, validate: validDecision },
  endedReportReply: { ...ended, method: "PUT", path: endedReports + "/:reportId/reply", fields: replyFields, validate: validReply },
  reportSummary: { roles: central, region: "select", method: "GET", path: "/central/report/unprocessed-summary" },
};

export const statuses = { RECEIVED: "접수", IN_PROGRESS: "처리 중", CLOSED: "종료" };
export const types = { USAGE_RETURN: "이용·반납 문제", BREAKDOWN: "고장", LOSS: "분실·도난", INQUIRY: "기타 문의" };
export const decisions = {
  CORRECTION: "이용·반납 보정", NO_ISSUE: "이상 없음", RECOVERY_NEEDED: "회수 필요", SITE_CHECK: "현장 확인", ANSWERED: "답변 완료",
};
export const methods = { RETURN_CORRECTION: "반납 보정", END_NO_CHARGE: "요금 없이 종료", END_AND_INSPECT: "종료 후 점검" };
export const siteResults = { NO_CHANGE: "변경 없음", NOT_FOUND: "미발견", RELOCATED: "위치 정정" };
export type ReportRow = {
  reportId: string; reportType: keyof typeof types; status: keyof typeof statuses; subType: string | null;
  bikeNo: string | null; receivedAt: string; elapsedMinutes: number; hasReply: boolean; isLongPending: boolean;
  finalDecision: keyof typeof decisions | null;
};
export type ReportDetail = ReportRow & {
  version: number; content: string | null; publicReply: string | null; repliedAt: string | null;
  unlockTarget: "RENT_REQUEST" | "TEMP_LOCK" | null; rentalId: string | null; lockedStationId: string | null;
  rentRequestId: string | null; locationLat: number | null; locationLng: number | null; isTheftHold: boolean;
  closure: { closeReason: string; closedAt: string } | null;
  decisions: { decisionId: string; decision: keyof typeof decisions; decisionStatus: "ACCEPTED" | "PENDING" | "REJECTED";
    handlingMethod: keyof typeof methods | "CLOSE_ONLY" | null; returnStationId: string | null;
    resultDetail: ResultDetail | null; decidedAt: string; memo: string | null; rejectCode: string | null; rentalResult: string | null }[];
};

export function optionsFor(report: ReportDetail): (keyof typeof decisions)[] {
  if (report.status !== "RECEIVED" || report.finalDecision || report.decisions.some(d => d.decisionStatus !== "REJECTED")) return [];
  switch (report.reportType) {
    case "USAGE_RETURN": return ["CORRECTION", "NO_ISSUE"];
    case "BREAKDOWN": return ["RECOVERY_NEEDED", "NO_ISSUE"];
    case "LOSS": return ["RECOVERY_NEEDED", "SITE_CHECK", "NO_ISSUE"];
    case "INQUIRY": return ["ANSWERED", "NO_ISSUE"];
  }
}

export function correctionMethods(report: ReportDetail): (keyof typeof methods)[] {
  if (report.subType === "RETURN_ISSUE") return ["RETURN_CORRECTION"];
  if (report.subType !== "UNLOCK_FAIL") return [];
  if (report.unlockTarget === "TEMP_LOCK") return ["END_AND_INSPECT", "RETURN_CORRECTION"];
  if (report.unlockTarget === "RENT_REQUEST") return ["END_NO_CHARGE", "RETURN_CORRECTION"];
  return [];
}

export function reportBody(report: ReportDetail, fields: Record<string, string>, tenantId: string) {
  function station(value: string) {
    if (!validTenant(tenantId) || !value?.startsWith(tenantId + "-") || !uuid7.test(value.slice(4)))
      throw new Error("해당 지자체의 대여소 번호를 입력해 주세요.");
    return value;
  }
  const { version } = report;
  const { decision, handlingMethod, siteResult, siteCheckedAt } = fields;
  const reply = fields.publicReply?.trim();
  const memo = fields.memo?.trim();
  if (!Number.isSafeInteger(version) || version < 1) throw new Error("상세를 다시 조회해 주세요.");
  if (["REPLY", "ANSWERED", "NO_ISSUE"].includes(decision) && !reply)
    throw new Error("시민에게 공개할 답변을 입력해 주세요.");
  if (reply && reply.length > 500) throw new Error("공개 답변은 500자까지 입력할 수 있습니다.");
  if (decision === "REPLY") return { version, publicReply: reply };
  if (!optionsFor(report).some(code => code === decision)) throw new Error("가능한 처리 결정을 선택해 주세요.");
  if (memo && memo.length > 300) throw new Error("내부 메모는 300자까지 입력할 수 있습니다.");
  const body: Record<string, unknown> = { version, decision };
  if (reply) body.publicReply = reply;
  if (memo) body.memo = memo;
  const correction = decision === "CORRECTION";
  const site = decision === "SITE_CHECK";
  if (correction) {
    if (!correctionMethods(report).some(method => method === handlingMethod)) throw new Error("처리 방식을 확인해 주세요.");
    body.handlingMethod = handlingMethod;
    if (handlingMethod === "RETURN_CORRECTION") {
      body.returnStationId = station(fields.returnStationId);
    }
  }
  if (site) {
    if (!Object.hasOwn(siteResults, siteResult) || (siteResult !== "NO_CHANGE" && !report.bikeNo))
      throw new Error("현장 확인 결과와 자전거 번호를 확인해 주세요.");
    body.siteResult = siteResult;
    if (siteResult === "RELOCATED") {
      body.siteStationId = station(fields.siteStationId);
    }
  }
  if (site || (correction && handlingMethod === "RETURN_CORRECTION")) {
    if (!siteCheckedAt && (site ? siteResult !== "NO_CHANGE" : report.unlockTarget === "TEMP_LOCK"))
      throw new Error("현장 확인 시각을 입력해 주세요.");
    if (siteCheckedAt) {
      const time = siteCheckedAt + "+09:00";
      if (!Number.isFinite(Date.parse(time)) || Date.parse(time) > Date.now()) throw new Error("현장 확인 시각을 확인해 주세요.");
      body.siteCheckedAt = time;
    }
  }
  return body;
}

// RPT-05/09 decision history exposes the Rental result returned to Report.
// Zero and null have different meanings for an unsettled fee.
type ResultDetail = {
  rental?: { rentalId?: string; status: string; endReason?: string | null; endedAt?: string | null; returnStationId?: string | null } | null;
  fee?: { feeAmount?: number | null; feeRevision: number; isFeeChanged?: boolean } | null;
  bike?: { bikeNo: string } | null;
};

const isUuid = (id: unknown): id is string => typeof id === "string" && uuid7.test(id);
function validId({ params }: Params) { return isUuid(params?.reportId); }
const versionNumber = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const text = (s: unknown, max: number): s is string => typeof s === "string" && !!s.trim() && s.length <= max;
const timestamp = (s: unknown) => typeof s === "string" && Number.isFinite(Date.parse(s));
const bikeNumber = (s: unknown): s is string => typeof s === "string" && /^(?!000)\d{3}-\d{6}$/.test(s);
const regionalId = (id: unknown, tenant: string) =>
  typeof id === "string" && id.startsWith(tenant + "-") && isUuid(id.slice(4));

function validQuery({ query = {} }: Params) {
  const { status, reportType, receivedFrom, receivedTo, size, isLongPending, bikeNo, cursor } = query;
  for (const day of [receivedFrom, receivedTo]) {
    if (day == null || day === "") continue;
    if (typeof day !== "string" || !/^\d{4}-\d\d-\d\d$/.test(day) || !timestamp(day) ||
        new Date(day).toISOString().slice(0, 10) !== day) return false;
  }
  return (!receivedFrom || !receivedTo || receivedFrom <= receivedTo) &&
    (status == null || status === "" || (typeof status === "string" && Object.hasOwn(statuses, status))) &&
    (reportType == null || reportType === "" || (typeof reportType === "string" && Object.hasOwn(types, reportType))) &&
    (bikeNo == null || bikeNo === "" || bikeNumber(bikeNo)) && (cursor == null || typeof cursor === "string") &&
    (isLongPending == null || typeof isLongPending === "boolean" || isLongPending === "true" || isLongPending === "false") &&
    (size == null || (versionNumber(size) && size <= 50));
}

function validReply(input: Params) {
  return validId(input) && versionNumber(input.body?.version) && text(input.body?.publicReply, 500);
}

function validDecision(input: Params) {
  if (!input.body || !validId(input)) return false;
  const { version, decision, handlingMethod, returnStationId, siteResult, siteCheckedAt, siteStationId, memo, publicReply } = input.body;
  if (!versionNumber(version) || typeof decision !== "string" || !Object.hasOwn(decisions, decision)) return false;
  if ((publicReply !== undefined || decision === "ANSWERED" || decision === "NO_ISSUE") && !text(publicReply, 500)) return false;
  if (memo !== undefined && !text(memo, 300)) return false;
  if (decision === "CORRECTION" ? typeof handlingMethod !== "string" || !Object.hasOwn(methods, handlingMethod) :
    handlingMethod !== undefined) return false;
  if (decision === "SITE_CHECK" ? typeof siteResult !== "string" || !Object.hasOwn(siteResults, siteResult) :
    siteResult !== undefined) return false;
  if ((handlingMethod === "RETURN_CORRECTION") !== (returnStationId !== undefined) ||
      (siteResult === "RELOCATED") !== (siteStationId !== undefined)) return false;
  // requestFor validates both station IDs against the routed tenant.
  if (siteCheckedAt === undefined) return siteResult !== "RELOCATED" && siteResult !== "NOT_FOUND";
  return (decision === "SITE_CHECK" || handlingMethod === "RETURN_CORRECTION") &&
    typeof siteCheckedAt === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,6})?)?\+09:00$/.test(siteCheckedAt) &&
    Date.parse(siteCheckedAt) <= Date.now();
}

export function validRow(row: ReportRow, tenant: string) {
  if (!row || !isUuid(row.reportId) || typeof row.reportType !== "string" || typeof row.status !== "string" ||
      !Object.hasOwn(types, row.reportType) || !Object.hasOwn(statuses, row.status) ||
      (row.bikeNo != null && (!bikeNumber(row.bikeNo) || !row.bikeNo.startsWith(tenant + "-"))) ||
      (row.finalDecision != null && !Object.hasOwn(decisions, row.finalDecision)) || !timestamp(row.receivedAt) ||
      typeof row.hasReply !== "boolean" || typeof row.isLongPending !== "boolean" ||
      !Number.isSafeInteger(row.elapsedMinutes) || row.elapsedMinutes < 0) return false;
  if (row.reportType === "BREAKDOWN") return !!row.bikeNo && ["BRAKE", "PEDAL", "LOCK", "OTHER"].includes(row.subType ?? "");
  if (row.reportType === "USAGE_RETURN") return row.subType === "RETURN_ISSUE" || row.subType === "UNLOCK_FAIL";
  return row.subType == null;
}

export function validReportPage(rows: ReportRow[], tenant: string, filters: Record<string, string>) {
  const { receivedFrom, receivedTo, status, reportType, bikeNo, isLongPending } = filters;
  const start = receivedFrom ? Date.parse(receivedFrom + "T00:00:00+09:00") : -Infinity;
  const end = receivedTo ? Date.parse(receivedTo + "T00:00:00+09:00") + 86_400_000 : Infinity;
  return rows.every(row => validRow(row, tenant) && (!status || row.status === status) &&
    (!reportType || row.reportType === reportType) && (!bikeNo || row.bikeNo === bikeNo) &&
    (isLongPending !== "true" || row.isLongPending) && Date.parse(row.receivedAt) >= start && Date.parse(row.receivedAt) < end) &&
    new Set(rows.map(row => row.reportId)).size === rows.length;
}

function validResultDetail(detail: ResultDetail | null, report: ReportDetail, tenant: string) {
  if (detail == null) return true;
  const { rental, bike, fee } = detail;
  // REJECTED can return current rental status alone. FIX_ACCEPTED can
  // include a revision while its corrected amount is still unconfirmed.
  return object(detail) && (rental == null || typeof rental.status === "string" &&
    (rental.rentalId === undefined || (regionalId(rental.rentalId, tenant) &&
      (!(report.rentalId ?? report.rentRequestId) || rental.rentalId === (report.rentalId ?? report.rentRequestId)))) &&
    (rental.returnStationId == null || regionalId(rental.returnStationId, tenant)) &&
    (rental.endedAt == null || timestamp(rental.endedAt))) &&
    (fee == null || versionNumber(fee.feeRevision) &&
      (fee.feeAmount == null || (Number.isSafeInteger(fee.feeAmount) && fee.feeAmount >= 0))) &&
    (bike == null || bikeNumber(bike.bikeNo) && bike.bikeNo.startsWith(tenant + "-") &&
      (!report.bikeNo || report.bikeNo === bike.bikeNo));
}

// Validate the response shape and tenant before reading any comparison values.
function validDetailFields(row: ReportDetail, reportId: string, tenant: string) {
  if (!validRow(row, tenant) || row.reportId !== reportId || !versionNumber(row.version) ||
      (row.locationLat != null && (!Number.isFinite(row.locationLat) || Math.abs(row.locationLat) > 90)) ||
      (row.locationLng != null && (!Number.isFinite(row.locationLng) || Math.abs(row.locationLng) > 180)) ||
      (row.content != null && typeof row.content !== "string") ||
      (row.publicReply != null && typeof row.publicReply !== "string") ||
      (row.closure != null && (!timestamp(row.closure.closedAt) || typeof row.closure.closeReason !== "string")) ||
      ![row.rentalId, row.rentRequestId, row.lockedStationId].every(id => id == null || regionalId(id, tenant)) ||
      !Array.isArray(row.decisions) || !row.decisions.every(d => d && isUuid(d.decisionId) &&
        Object.hasOwn(decisions, d.decision) && ["PENDING", "ACCEPTED", "REJECTED"].includes(d.decisionStatus) &&
        [d.memo, d.rejectCode, d.rentalResult].every(s => s == null || typeof s === "string") &&
        (d.returnStationId == null || regionalId(d.returnStationId, tenant)) && validResultDetail(d.resultDetail, row, tenant) &&
        (d.decision !== "CORRECTION" || (d.handlingMethod != null && Object.hasOwn(methods, d.handlingMethod))) &&
        (d.handlingMethod === "RETURN_CORRECTION" ? d.decision === "CORRECTION" : d.returnStationId == null)) ||
      new Set(row.decisions.map(d => d.decisionId)).size !== row.decisions.length) return false;
  if (row.reportType !== "USAGE_RETURN") return true;
  if (row.subType === "RETURN_ISSUE") return !!row.rentalId && !row.rentRequestId && !row.unlockTarget;
  return row.unlockTarget === "RENT_REQUEST" ? !!row.rentRequestId && !row.rentalId :
    row.unlockTarget === "TEMP_LOCK" && !!row.rentalId && !row.rentRequestId;
}

export function validDetail(row: ReportDetail, reportId: string, tenant: string) {
  return validDetailFields(row, reportId, tenant) && row.decisions.every(d =>
    d.handlingMethod !== "RETURN_CORRECTION" || matchesStation(d, d.returnStationId));
}

// Re-read the authoritative report just before a write. A rental request and a
// rental use the same number format but must not be silently interchanged.
export function sameTarget(before: ReportDetail, latest: ReportDetail, tenant: string) {
  return validDetail(latest, before.reportId, tenant) &&
    (["version", "reportType", "subType", "status", "finalDecision", "bikeNo", "rentalId", "rentRequestId",
      "lockedStationId", "unlockTarget", "publicReply", "hasReply", "repliedAt", "receivedAt", "content",
      "locationLat", "locationLng", "isTheftHold"] as const).every(key => before[key] === latest[key]) &&
    latest.decisions.length === before.decisions.length &&
    latest.decisions.every(item => before.decisions.some(d => d.decisionId === item.decisionId && d.decisionStatus === item.decisionStatus));
}

// RNT-14 readback is specified but has no regional controller in 563b67b.
// Keep its identifier check separate from the active RPT-05/09 contract.
export type RentalDetail = {
  rentalId: string; bikeNo: string; status: string;
  lastLock: { lockedAt: string; result: string; denyReason: string | null } | null;
  hasSessionEndEvidence: boolean | null;
  correctionEnd: { basis: string; endedAt: string | null; lastUnlockedAt: string | null } | null;
};
export function matchesRental(report: ReportDetail, rental: RentalDetail) {
  return !!report.rentalId && report.rentalId === rental.rentalId && bikeNumber(rental.bikeNo) &&
    rental.bikeNo.slice(0, 3) === report.rentalId.slice(0, 3) && (!report.bikeNo || rental.bikeNo === report.bikeNo);
}

const rejections: Record<string, string> = {
  ALREADY_RESOLVED: "이미 처리된 요청입니다.", RESOLUTION_NOT_ALLOWED: "현재 상태에 맞지 않는 처리 방식입니다.",
  STATION_NOT_FOUND: "반납 또는 현장 대여소를 찾을 수 없습니다.", RENTAL_ENDED: "이미 종료된 대여입니다.",
  RENTAL_IN_USE: "현재 이용 중인 대여입니다. 현장 확인 시각과 처리 방식을 확인해 주세요.",
  REQUEST_PENDING: "대여 요청이 아직 처리 중입니다.", REQUEST_FAILED: "실패한 대여 요청입니다.",
  STATE_MISMATCH: "현장 확인 이후 자전거 상태나 대여소가 변경됐습니다.",
  OTHER_TENANT: "다른 지자체의 자전거입니다.", BIKE_NOT_REGISTERED: "등록되지 않은 자전거입니다.",
};
export function rejectReason(code: string) {
  return Object.hasOwn(rejections, code) ? rejections[code] : "거절 사유를 확인해 주세요.";
}
const results: Record<string, string> = {
  FIXED: "보정이 완료됐습니다.", FIX_ACCEPTED: "정정이 접수됐습니다. 최종 반영 결과를 확인해 주세요.",
  CLOSED: "보정 없이 종료됐습니다.", RELOCATED: "현재 대여소를 정정했습니다.", LOST_SET: "미회수로 변경했습니다.",
};

export type ReportReceipt = {
  reportId: string; version: number; decisionId?: string; decisionStatus?: ReportDetail["decisions"][number]["decisionStatus"];
  decision?: string; handlingMethod?: string; returnStationId?: string;
};

// D-RPT-20. The first scheduled check is not a completion deadline.
export const pendingNotice = "처리 결과 확인 중입니다. 대여 서비스의 결과를 받지 못해 서버가 자동으로 다시 확인합니다. " +
  "첫 재확인까지 약 20분이 걸릴 수 있으며, 처리 상황에 따라 더 늦어질 수 있습니다. 잠시 후 ‘상세 새로고침’으로 결정 이력을 확인해 주세요.";

function matchesReport(report: ReportDetail, receipt: ReportReceipt) {
  return report.reportId === receipt.reportId && versionNumber(report.version) && report.version >= receipt.version;
}

function receiptDecision(report: ReportDetail, receipt: ReportReceipt) {
  return report.decisions.find(d => d.decisionId === receipt.decisionId && d.decision === receipt.decision &&
    (!receipt.handlingMethod || d.handlingMethod === receipt.handlingMethod) &&
    (receipt.decisionStatus === "PENDING" || d.decisionStatus === receipt.decisionStatus));
}

// D-RPT-21 can acknowledge just a fee revision. Under D-RNT-84 the bike can
// be recovered while the rental retains its theft end reason and null station.
function stationException(result: string | null, detail: ResultDetail | null) {
  const rental = detail?.rental;
  if (result === "FIX_ACCEPTED" && rental == null && versionNumber(detail?.fee?.feeRevision))
    return "정정 접수 · 반납처 미확인. 요금 정정이 접수됐으며 반납 대여소 정보는 없습니다.";
  if ((result === "FIXED" || result === "FIX_ACCEPTED") && rental?.status === "ENDED" &&
      rental.endReason === "THEFT_CONVERTED" && rental.returnStationId === null)
    return "도난 전환 · 반납처 미기록. 도난 전환으로 종료된 대여에는 반납 대여소가 기록되지 않습니다.";
}

export function stationNote(entry: ReportDetail["decisions"][number]) {
  if (entry.handlingMethod === "RETURN_CORRECTION" && entry.decisionStatus === "ACCEPTED")
    return stationException(entry.rentalResult, entry.resultDetail);
}

function matchesStation(entry: ReportDetail["decisions"][number], requested?: string | null) {
  return !!requested && entry.returnStationId === requested &&
    (entry.decisionStatus !== "ACCEPTED" || entry.resultDetail?.rental?.returnStationId === requested || !!stationNote(entry));
}

// History may already be final after a 202. A rejection can show an old rental.
export function reflectsReceipt(report: ReportDetail, receipt?: ReportReceipt) {
  if (!receipt) return true;
  if (!matchesReport(report, receipt)) return false;
  if (!receipt.decisionId) return true;
  const entry = receiptDecision(report, receipt);
  return !!entry && (receipt.handlingMethod !== "RETURN_CORRECTION" || matchesStation(entry, receipt.returnStationId));
}

// Read-only evidence for the same decision. Never use this in place of validDetail for a write.
export function stationComparison(report: ReportDetail, reportId: string, tenant: string, receipt?: ReportReceipt) {
  if (receipt?.handlingMethod !== "RETURN_CORRECTION" || !validTenant(tenant) ||
      !regionalId(receipt.returnStationId, tenant) || !validDetailFields(report, reportId, tenant) ||
      report.reportType !== "USAGE_RETURN" || !matchesReport(report, receipt)) return;
  const entry = receiptDecision(report, receipt);
  if (!entry || matchesStation(entry, receipt.returnStationId)) return;
  return {
    reportId, decisionId: entry.decisionId, requested: receipt.returnStationId,
    history: entry.returnStationId ?? null,
    rental: entry.decisionStatus === "ACCEPTED" ? entry.resultDetail?.rental?.returnStationId ?? null : null,
  };
}

export const stationCheckNotice = "요청한 반납 대여소와 처리 결과가 일치하는지 확인할 수 없습니다. ‘다시 시도’를 눌러 상세를 조회해 주세요. 보정 요청은 다시 전송되지 않습니다.";

export class UnconfirmedCorrection extends Error {
  constructor(readonly receipt: ReportReceipt) {
    super(stationCheckNotice);
  }
}

const checkLatestReply = "제출한 답변의 반영 여부를 최신 공개 답변에서 확인해 주세요.";
type Outcome = { text: string; warning: boolean; replyWarning?: string; pendingId?: string; receipt: ReportReceipt };

export function reportOutcome(report: ReportDetail, body: Record<string, unknown>, status: number, data: unknown, tenant: string): Outcome {
  const unknown = new Error("처리 결과를 확인할 수 없습니다. 상세에서 이력을 확인해 주세요.");
  if (!object(data) || data.reportId !== report.reportId || !versionNumber(data.version) ||
      data.version < report.version || typeof data.status !== "string" || !Object.hasOwn(statuses, data.status)) throw unknown;
  if (!body.decision) {
    if (status !== 200 || data.status !== report.status || !versionNumber(data.replySeq) ||
        data.publicReply !== body.publicReply || !timestamp(data.repliedAt)) throw unknown;
    const unchanged = data.changeKind === null && data.publicReply === report.publicReply && data.version === report.version;
    if (!unchanged && (data.changeKind !== (report.hasReply ? "EDIT" : "NEW") || data.version === report.version)) throw unknown;
    return { text: unchanged ? "기존 공개 답변과 같습니다." : "공개 답변을 저장했습니다.", warning: false, receipt: { reportId: report.reportId, version: data.version } };
  }
  const detail = data.resultDetail as ResultDetail | null;
  if (!isUuid(data.decisionId) || !timestamp(data.decidedAt) || data.version <= report.version ||
      report.decisions.some(d => d.decisionId === data.decisionId) ||
      !validResultDetail(detail, report, tenant)) throw unknown;
  const { rentalResult, rejectCode, version, decisionId } = data;
  const { decision, handlingMethod, returnStationId } = body;
  if (typeof decision !== "string" || (handlingMethod === "RETURN_CORRECTION" && !regionalId(returnStationId, tenant))) throw unknown;
  const submitted = {
    reportId: report.reportId, version, decisionId, decision,
    handlingMethod: typeof handlingMethod === "string" ? handlingMethod : undefined,
    returnStationId: typeof returnStationId === "string" ? returnStationId : undefined,
  };
  if (status === 202 && data.decisionStatus === "PENDING" && data.finalDecision == null && !rentalResult && !rejectCode &&
      (body.decision === "CORRECTION" ? data.status === "IN_PROGRESS" : data.status === "RECEIVED"))
    return { text: pendingNotice, warning: true, pendingId: decisionId,
      receipt: { ...submitted, decisionStatus: "PENDING" } };
  if (status === 200 && data.decisionStatus === "REJECTED" && data.status === "RECEIVED" &&
      data.finalDecision == null && rentalResult === "REJECTED" && text(rejectCode, 80))
    return { text: "처리가 거절됐습니다. " + rejectReason(rejectCode) + " (" + rejectCode + ")", warning: true,
      receipt: { ...submitted, decisionStatus: "REJECTED" } };
  if (status !== 200 || data.decisionStatus !== "ACCEPTED" || data.finalDecision !== body.decision ||
      rejectCode != null ||
      data.status !== (body.decision === "RECOVERY_NEEDED" ? "IN_PROGRESS" : "CLOSED")) throw unknown;
  const allowed = body.decision === "CORRECTION" ? ["FIXED", "FIX_ACCEPTED"] :
    body.decision === "NO_ISSUE" && report.reportType === "USAGE_RETURN" ? ["CLOSED"] :
    body.siteResult === "RELOCATED" ? ["RELOCATED"] : body.siteResult === "NOT_FOUND" ? ["LOST_SET"] : [];
  const receipt: ReportReceipt = { ...submitted, decisionStatus: "ACCEPTED" };
  const replyChanged = body.publicReply != null && (body.publicReply !== data.publicReply || !timestamp(data.repliedAt));
  if (allowed.length) {
    if (typeof rentalResult !== "string" || !allowed.includes(rentalResult)) throw unknown;
    if (handlingMethod === "RETURN_CORRECTION" && detail?.rental?.returnStationId !== returnStationId) {
      const note = stationException(rentalResult, detail);
      // The history renders this note. Keep the D-RPT-26 warning independent of it.
      if (note) return { text: note, warning: true, replyWarning: replyChanged ? checkLatestReply : undefined, receipt };
      throw new UnconfirmedCorrection(receipt);
    }
    // D-RPT-26 preserves a newer reply written while Rental was processing the decision.
    if (replyChanged) return { text: results[rentalResult] + " " + checkLatestReply, warning: true, receipt };
    return { text: results[rentalResult], warning: false, receipt };
  }
  if (rentalResult != null || replyChanged) throw unknown;
  return { text: body.decision === "RECOVERY_NEEDED" ? "회수 필요로 전환했습니다." : "처리 결정을 수락했습니다.", warning: false, receipt };
}
