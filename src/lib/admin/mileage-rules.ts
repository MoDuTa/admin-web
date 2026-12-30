import { central, object } from "./access";
import { uuid7, type Command, type Params } from "./commands";
import { validReservationTime } from "./tenant-reservations";

export const ruleLabels = {
  minPayout: "최소 지급 기준", maxPayout: "건당 최대 지급 상한", rideLimit: "1회 적립 한도",
  dailyLimit: "하루 적립 한도", monthlyLimit: "한 달 적립 한도",
};
type Limit = keyof typeof ruleLabels;
export const limits = Object.keys(ruleLabels) as Limit[];
type Amounts = Record<Limit, number>;
export type PayoutRule = Amounts & { ruleId: string; effectiveAt: string; changeReason: string | null };
export type PayoutRules = { current: PayoutRule; history: PayoutRule[] };
export type RuleDraft = Record<Limit | "changeReason", string>;
export type RuleCheck = Amounts & { expectedRuleId: string };

const path = "/central/mileage/rules";
const id = (value: unknown) => typeof value === "string" && uuid7.test(value);
const cursor = (value: unknown) => typeof value === "string" && !!value.trim();
const reason = (value: unknown) => value === null ||
  (typeof value === "string" && !value.includes("\0") && value.length <= 300);

function amountError(values: Record<string, unknown>, key: Limit) {
  const value = values[key];
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 2_147_483_647)
    return "1~2,147,483,647 사이의 정수를 입력해 주세요.";
  const previous = limits[limits.indexOf(key) - 1];
  if (previous && typeof values[previous] === "number" && value < values[previous])
    return ruleLabels[previous] + " 이상으로 입력해 주세요.";
}

const validAmounts = (values: Record<string, unknown>) => limits.every(key => !amountError(values, key));
const sameAmounts = (a: Amounts, b: Amounts) => limits.every(key => a[key] === b[key]);

export const ruleCommands: Record<string, Command> = {
  mileageRules: {
    roles: central, method: "GET", path, query: ["size", "cursor"],
    validate: ({ query: { size, cursor: after } = {} }) =>
      (size === undefined || (typeof size === "number" && Number.isInteger(size) && size >= 1 && size <= 50)) &&
      (after === undefined || cursor(after)),
  },
  mileageRulesSave: {
    roles: ["CENTRAL_MASTER"], method: "PUT", path, fields: [...limits, "changeReason", "expectedRuleId"],
    validate: ({ body }) => !!body && id(body.expectedRuleId) && validAmounts(body) &&
      (body.changeReason === undefined || reason(body.changeReason)),
  },
};

function validRule(value: unknown): value is PayoutRule {
  return object(value) && id(value.ruleId) && validAmounts(value) && reason(value.changeReason) &&
    validReservationTime(value.effectiveAt);
}

export function validRules(data: unknown, page: unknown, query: Params["query"] = {}): data is PayoutRules {
  if (!object(page) || page.size !== (query.size ?? 20) || typeof page.size !== "number" ||
      !Number.isInteger(page.size) || page.size < 1 || page.size > 50 ||
      !(page.nextCursor === null || (cursor(page.nextCursor) && page.nextCursor !== query.cursor)) ||
      !object(data) || !validRule(data.current) || !Array.isArray(data.history)) return false;
  const { current, history } = data;
  if (history.length > page.size || !history.every(validRule)) return false;
  const ids = new Set(history.map(row => row.ruleId));
  if (ids.size !== history.length) return false;
  // The first page already contains the current row. Further pages use rule_seq order, not UUID order.
  if (query.cursor) return !ids.has(current.ruleId);
  const first = history[0];
  return !first || (first.ruleId === current.ruleId && first.effectiveAt === current.effectiveAt &&
    first.changeReason === current.changeReason && sameAmounts(first, current));
}

export function validRuleSave(data: unknown, body: unknown): data is PayoutRule {
  return validRule(data) && object(body) && id(body.expectedRuleId) && data.ruleId !== body.expectedRuleId &&
    limits.every(key => data[key] === body[key]) &&
    (body.changeReason == null || typeof body.changeReason === "string") &&
    data.changeReason === (body.changeReason?.trim() || null);
}

export function ruleDraft(current: PayoutRule): RuleDraft {
  return {
    minPayout: String(current.minPayout), maxPayout: String(current.maxPayout),
    rideLimit: String(current.rideLimit), dailyLimit: String(current.dailyLimit),
    monthlyLimit: String(current.monthlyLimit), changeReason: "",
  };
}

export function reviewRule(draft: RuleDraft, current?: PayoutRule) {
  const errors: Partial<RuleDraft> = {};
  const values = {} as Amounts;
  for (const key of limits) {
    const raw = draft[key];
    values[key] = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : NaN;
    const error = amountError(values, key);
    if (error) errors[key] = error;
  }
  if (typeof draft.changeReason !== "string" || !reason(draft.changeReason))
    errors.changeReason = "변경 사유를 300자 이내로 입력해 주세요.";
  const unchanged = !!current && sameAmounts(current, values);
  const body = current && !unchanged && !Object.keys(errors).length
    ? { ...values, changeReason: draft.changeReason.trim() || null, expectedRuleId: current.ruleId } : undefined;
  return { errors, unchanged, body };
}

// Keep only the proposed amounts and the version that the operator reviewed, never the free text.
export function ruleCheck(value: unknown): RuleCheck | undefined {
  if (!object(value) || !id(value.expectedRuleId) || !validAmounts(value)) return;
  const { minPayout, maxPayout, rideLimit, dailyLimit, monthlyLimit, expectedRuleId } = value;
  return { minPayout, maxPayout, rideLimit, dailyLimit, monthlyLimit, expectedRuleId } as RuleCheck;
}
