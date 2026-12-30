import { central, object, validTenant } from "./access";
import type { Command } from "./commands";
import { validReservationTime } from "./tenant-reservations";

export type BudgetQuery = { fromMonth: string; toMonth: string; tenantId?: string };
export type AnnualBudget = {
  fiscalYear: number; totalBudget: string | null; remainingBudget: string | null;
  unallocatedRemaining: string | null; expiredEarnedTotal: string; registeredAt: string | null; changedAt: string | null;
};
type Totals = { paidTotal: string; usedTotal: string; potentialTotal: string };
type BudgetStatus = "NORMAL" | "EXHAUSTED";
export type TenantBudget = Totals & {
  tenantId: string; allocated: string | null; allocType: "AUTO" | "ADJUSTED" | null; plannedAmount: string | null;
  exhaustionRate: number | null; status: BudgetStatus | null; exhaustedAt: string | null;
};
export type BudgetMonth = Totals & {
  targetMonth: string; planStatus: "PLANNED" | "NO_BUDGET" | null; nationalLimit: string | null;
  allocated: string; tenants: TenantBudget[];
};
export type BudgetOverview = { annual: AnnualBudget; months: BudgetMonth[] };
export type BudgetTarget = { annual: AnnualBudget; month?: BudgetMonth; tenantId?: string; ended?: boolean };
type AdjustmentBody = {
  tenantId: string; targetMonth: string; allocated: string; expectedAllocated: string | null; changeReason?: string | null;
};
type AnnualBody = {
  fiscalYear: number; totalBudget: string; expectedTotalBudget: string | null; changeReason?: string | null;
};
export type BudgetRequest = { command: "mileageBudgetAdjust"; body: AdjustmentBody } |
  { command: "mileageAnnualSave"; body: AnnualBody };
export type AdjustmentResult = {
  tenantId: string; targetMonth: string; allocated: string; allocType: "ADJUSTED";
  paidTotal: string; status: BudgetStatus; unallocatedRemaining: string;
};
export type AnnualResult = {
  fiscalYear: number; totalBudget: string; remainingBudget: string; unallocatedRemaining: string | null;
  changeType: "REGISTER" | "CHANGE"; isAllocationStarted: boolean;
};

export function kstMonth(now = Date.now()) {
  return new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 7);
}

function validMonth(value: unknown): value is string {
  return typeof value === "string" && /^(?!0000)\d{4}-(?:0[1-9]|1[0-2])$/.test(value);
}

export function validBudgetQuery(input: unknown): input is BudgetQuery {
  return object(input) && validMonth(input.fromMonth) && validMonth(input.toMonth) &&
    input.fromMonth.slice(0, 4) === input.toMonth.slice(0, 4) && input.fromMonth <= input.toMonth &&
    (input.tenantId === undefined || input.tenantId === "" || validTenant(input.tenantId));
}

// The DTO uses decimal strings for Java long values. Keep BigInt local to comparisons and formatting.
const maxAmount = BigInt("9223372036854775807");
const minAmount = BigInt("-9223372036854775808");
export function validAmount(value: unknown): value is string {
  return typeof value === "string" && /^\d{1,19}$/.test(value) && BigInt(value) <= maxAmount;
}

const amount = (value: unknown): value is string => validAmount(value) && String(BigInt(value)) === value;
const nullableAmount = (value: unknown): value is string | null => value === null || amount(value);
// Only refund-adjusted usage and the computed unallocated balance can have a sign.
const signedAmount = (value: unknown): value is string => amount(value) ||
  (typeof value === "string" && /^-[1-9]\d{0,18}$/.test(value) && BigInt(value) >= minAmount);
const nullableBalance = (value: unknown): value is string | null => value === null || signedAmount(value);
const validReason = (value: unknown) => value == null ||
  (typeof value === "string" && !value.includes("\0") && value.trim().length <= 300);

export function isDeficit(value: string | null): boolean {
  return value !== null && BigInt(value) < BigInt(0);
}

export function points(value: string | null, empty = "미등록") {
  return value === null ? empty : BigInt(value).toLocaleString("ko-KR") + "P";
}

export function exhaustion(rate: number | null) {
  return rate === null ? "—" : rate.toFixed(1) + "%";
}

export function budgetDelta(next: string, before: string | null) {
  if (!validAmount(next)) return "—";
  if (before === null) return "최초 등록 " + points(next);
  const delta = BigInt(next) - BigInt(before);
  if (delta === BigInt(0)) return "변경 없음";
  return delta > 0 ? "증액 " + points(String(delta)) : "감액 " + points(String(-delta));
}

const adjustmentFields = ["tenantId", "targetMonth", "allocated", "changeReason", "expectedAllocated"];
const annualFields = ["fiscalYear", "totalBudget", "changeReason", "expectedTotalBudget"];

function adjustment(body: unknown): body is AdjustmentBody {
  return object(body) && validTenant(body.tenantId) && validMonth(body.targetMonth) &&
    amount(body.allocated) && nullableAmount(body.expectedAllocated) && validReason(body.changeReason);
}

function annualUpdate(body: unknown): body is AnnualBody {
  return object(body) && typeof body.fiscalYear === "number" && Number.isInteger(body.fiscalYear) &&
    body.fiscalYear >= 2000 && body.fiscalYear <= 2999 && amount(body.totalBudget) &&
    nullableAmount(body.expectedTotalBudget) && validReason(body.changeReason);
}

// A delayed response or a recovery read may legitimately arrive in the following month.
export function validBudgetRequest(value: unknown): value is BudgetRequest {
  if (!object(value) || !object(value.body)) return false;
  const fields = Object.keys(value.body);
  if (value.command === "mileageBudgetAdjust") return fields.every(k => adjustmentFields.includes(k)) && adjustment(value.body);
  return value.command === "mileageAnnualSave" && fields.every(k => annualFields.includes(k)) && annualUpdate(value.body);
}

const path = "/central/mileage/budgets";
export const budgetCommands: Record<string, Command> = {
  mileageBudgets: { roles: central, method: "GET", path, query: ["fromMonth", "toMonth", "tenantId"],
    validate: ({ query }) => validBudgetQuery(query) },
  mileageBudgetAdjust: { roles: ["CENTRAL_MASTER"], method: "PUT", path,
    fields: adjustmentFields,
    validate: ({ body }) => adjustment(body) && body.targetMonth === kstMonth() },
  mileageAnnualSave: { roles: ["CENTRAL_MASTER"], method: "PUT", path: "/central/mileage/annual-budgets",
    fields: annualFields,
    validate: ({ body }) => annualUpdate(body) && body.fiscalYear >= Number(kstMonth().slice(0, 4)) },
};

function validAnnual(row: unknown, year: number): row is AnnualBudget {
  if (!object(row) || row.fiscalYear !== year || !amount(row.expiredEarnedTotal)) return false;
  if (row.totalBudget === null) return row.remainingBudget === null && row.unallocatedRemaining === null &&
    row.registeredAt === null && row.changedAt === null;
  return amount(row.totalBudget) && amount(row.remainingBudget) && nullableBalance(row.unallocatedRemaining) &&
    validReservationTime(row.registeredAt) && (row.changedAt === null || validReservationTime(row.changedAt));
}

function totals(row: Record<string, unknown>): row is Record<string, unknown> & Totals {
  return amount(row.paidTotal) && amount(row.potentialTotal) && signedAmount(row.usedTotal);
}

function validRow(row: unknown, tenantId?: string): row is TenantBudget {
  if (!object(row) || !validTenant(row.tenantId) || (tenantId && row.tenantId !== tenantId) ||
      !totals(row) || !nullableAmount(row.plannedAmount)) return false;
  const { allocated, paidTotal, allocType, status, exhaustedAt, exhaustionRate } = row;
  if (allocated === null) return allocType === null && status === null && exhaustedAt === null &&
    exhaustionRate === null && paidTotal === "0" && row.potentialTotal === "0";
  return amount(allocated) && BigInt(paidTotal) <= BigInt(allocated) &&
    (allocType === "AUTO" || allocType === "ADJUSTED") && (status === "NORMAL" || status === "EXHAUSTED") &&
    (validReservationTime(exhaustedAt) || (exhaustedAt === null && status === "NORMAL")) &&
    (allocated === "0" ? exhaustionRate === null :
      typeof exhaustionRate === "number" && exhaustionRate >= 0 && exhaustionRate <= 100);
}

function validMonthRow(row: unknown, month: string, tenantId?: string): row is BudgetMonth {
  if (!object(row) || row.targetMonth !== month || !amount(row.allocated) || !totals(row) ||
      !Array.isArray(row.tenants)) return false;
  if (row.planStatus === "PLANNED") {
    if (!amount(row.nationalLimit)) return false;
  } else if ((row.planStatus !== null && row.planStatus !== "NO_BUDGET") || row.nationalLimit !== null) return false;
  const tenants = row.tenants;
  return tenants.every((tenant, i) => validRow(tenant, tenantId) && (!i || tenants[i - 1].tenantId < tenant.tenantId));
}

export function budgetOverview(query: unknown, data: unknown, status: number): BudgetOverview {
  const invalid = new Error("조회 조건에 맞는 예산 현황을 확인할 수 없습니다. 다시 조회해 주세요.");
  if (status !== 200 || !validBudgetQuery(query) || !object(data)) throw invalid;
  const year = query.fromMonth.slice(0, 4);
  const first = Number(query.fromMonth.slice(5));
  const last = Number(query.toMonth.slice(5));
  // The API returns one row per month even when no plan exists. tenantId only filters tenants[].
  if (!validAnnual(data.annual, Number(year)) || !Array.isArray(data.months) || data.months.length !== last - first + 1 ||
      !data.months.every((row, i) => validMonthRow(row, year + "-" + String(first + i).padStart(2, "0"), query.tenantId)))
    throw invalid;
  return { annual: data.annual, months: data.months };
}

export function budgetRequest(target: BudgetTarget, value: string, reason: string, now = Date.now()): BudgetRequest {
  if (!validAmount(value)) throw new Error("금액은 0부터 9,223,372,036,854,775,807P까지 정수로 입력해 주세요.");
  if (typeof reason !== "string" || !validReason(reason)) throw new Error("변경 사유를 확인해 주세요. 최대 300자까지 입력할 수 있습니다.");
  const { annual, month, tenantId } = target;
  const { fiscalYear, totalBudget, unallocatedRemaining } = annual;
  const current = kstMonth(now);
  const year = Number(current.slice(0, 4));
  const changeReason = reason.trim() || null;
  const next = BigInt(value);
  if (!month && tenantId === undefined) {
    if (!Number.isInteger(fiscalYear) || fiscalYear < 2000 || fiscalYear < year || fiscalYear > 2999)
      throw new Error("올해부터 2999년까지의 총예산만 등록하거나 변경할 수 있습니다.");
    if (totalBudget === String(next)) throw new Error("기존 총예산과 같은 금액입니다.");
    if (totalBudget !== null && unallocatedRemaining !== null && BigInt(totalBudget) - next > BigInt(unallocatedRemaining))
      throw new Error(isDeficit(unallocatedRemaining)
        ? "미배정 잔액 부족분 이상으로 총예산을 증액해 주세요." : "감액 규모가 미배정 남은 예산을 초과합니다.");
    return { command: "mileageAnnualSave", body: {
      fiscalYear, totalBudget: String(next), expectedTotalBudget: totalBudget, changeReason,
    } };
  }
  if (!month || month.targetMonth !== current || fiscalYear !== year)
    throw new Error("한국 시각 기준 이번 달 예산만 조정할 수 있습니다. 조회 기간을 확인해 주세요.");
  if (!validTenant(tenantId)) throw new Error("지자체 번호 세 자리를 확인해 주세요.");
  if (target.ended) throw new Error("운영 종료 지자체는 예산을 조정할 수 없습니다.");
  if (totalBudget === null || month.planStatus !== "PLANNED" || unallocatedRemaining === null)
    throw new Error("총예산과 이번 달 배정 계획을 확인한 뒤 다시 조회해 주세요.");
  const row = month.tenants.find(t => t.tenantId === tenantId);
  const expectedAllocated = row?.allocated ?? null;
  // A missing row is allowed for a newly active tenant. A planned but unsaved row must wait.
  if (expectedAllocated === null && row?.plannedAmount != null)
    throw new Error("자동 배정을 저장하고 있습니다. 잠시 후 다시 조회해 주세요.");
  if (expectedAllocated === String(next)) throw new Error("기존 배정 예산과 같은 금액입니다.");
  if (row && next < BigInt(row.paidTotal)) throw new Error("이번 달 지급 총액보다 적게 배정할 수 없습니다.");
  if (next - BigInt(expectedAllocated ?? "0") > BigInt(unallocatedRemaining))
    throw new Error(isDeficit(unallocatedRemaining)
      ? "미배정 잔액 부족분 이상으로 배정 예산을 감액해 주세요." : "증액 규모가 미배정 남은 예산을 초과합니다.");
  return { command: "mileageBudgetAdjust", body: {
    tenantId, targetMonth: month.targetMonth, allocated: String(next), expectedAllocated, changeReason,
  } };
}

export function budgetResult(request: unknown, data: unknown, status: number): AdjustmentResult | AnnualResult {
  const invalid = new Error("예산 저장 결과를 확인할 수 없습니다. 예산 현황을 다시 조회해 주세요.");
  if (status !== 200 || !validBudgetRequest(request) || !object(data)) throw invalid;
  if (request.command === "mileageAnnualSave") {
    const { fiscalYear, totalBudget, expectedTotalBudget } = request.body;
    const changeType = expectedTotalBudget === null ? "REGISTER" : "CHANGE";
    if (data.fiscalYear !== fiscalYear || data.totalBudget !== totalBudget || data.changeType !== changeType ||
        !amount(data.remainingBudget) || !nullableBalance(data.unallocatedRemaining) ||
        typeof data.isAllocationStarted !== "boolean" ||
        (data.isAllocationStarted && (changeType !== "REGISTER" || data.unallocatedRemaining === null))) throw invalid;
    return { fiscalYear, totalBudget, changeType, remainingBudget: data.remainingBudget,
      unallocatedRemaining: data.unallocatedRemaining, isAllocationStarted: data.isAllocationStarted };
  }
  const { tenantId, targetMonth, allocated } = request.body;
  if (data.tenantId !== tenantId || data.targetMonth !== targetMonth || data.allocated !== allocated ||
      data.allocType !== "ADJUSTED" || !amount(data.paidTotal) || BigInt(data.paidTotal) > BigInt(allocated) ||
      !signedAmount(data.unallocatedRemaining) || (data.status !== "NORMAL" && data.status !== "EXHAUSTED")) throw invalid;
  return { tenantId, targetMonth, allocated, allocType: data.allocType, paidTotal: data.paidTotal,
    status: data.status, unallocatedRemaining: data.unallocatedRemaining };
}

// A missing entry is meaningful only for a first allocation in the selected tenant's empty month.
export function latestBudgetTarget({ body }: BudgetRequest, { annual, months }: BudgetOverview): BudgetTarget | undefined {
  if ("fiscalYear" in body) return body.fiscalYear === annual.fiscalYear ? { annual } : undefined;
  if (Number(body.targetMonth.slice(0, 4)) !== annual.fiscalYear) return;
  const month = months.find(item => item.targetMonth === body.targetMonth);
  if (!month) return;
  const row = month.tenants.find(item => item.tenantId === body.tenantId);
  if (!row && (body.expectedAllocated !== null || month.tenants.length > 0)) return;
  return { annual, month, tenantId: body.tenantId };
}

// A matching balance alone cannot identify which administrator submitted the change.
export function budgetMatches(request: BudgetRequest, overview: BudgetOverview) {
  const latest = latestBudgetTarget(request, overview);
  if (!latest) return false;
  if (request.command === "mileageAnnualSave") return request.body.totalBudget === latest.annual.totalBudget;
  return latest.month?.tenants.find(row => row.tenantId === latest.tenantId)?.allocated === request.body.allocated;
}
