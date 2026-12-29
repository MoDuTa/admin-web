import { central, local, object } from "./access";
import { uuid7, type Command, type Params } from "./commands";

const query = ["status", "size", "cursor"];
const common = ["action", "baseVersionId", "baseChangeNo", "targetReservationId", "effectiveAt",
  "changeKind", "body", "summary", "followUps"];
const ruleFields = [...common, "directChangeItems", "directChangeMonths", "rule"];
const productFields = [...common, "products"];
const master = ["CENTRAL_MASTER"] as const;
export const policyCommands: Record<string, Command> = {
  termsList: { roles: central, method: "GET", path: "/central/policy/terms-versions", query, validate: listInput },
  termsDetail: { roles: central, method: "GET", path: "/central/policy/terms-versions/:versionId", validate: detailInput },
  termsReview: { roles: master, method: "POST", path: "/central/policy/terms-change-reviews", fields: common, validate: termsInput },
  termsSave: { roles: master, method: "POST", path: "/central/policy/terms-changes", fields: common, validate: termsInput, idempotent: true },
  policyList: { roles: local, method: "GET", path: "/admin/policy/policy-versions", query, validate: listInput },
  policyDetail: { roles: local, method: "GET", path: "/admin/policy/policy-versions/:versionId", validate: detailInput },
  policyReview: { roles: local, method: "POST", path: "/admin/policy/policy-change-reviews", fields: ruleFields, validate: ruleInput },
  policySave: { roles: local, method: "POST", path: "/admin/policy/policy-changes", fields: ruleFields, validate: ruleInput, idempotent: true },
  productReview: { roles: local, method: "POST", path: "/admin/policy/product-change-reviews", fields: productFields, validate: productInput },
  productSave: { roles: local, method: "POST", path: "/admin/policy/product-changes", fields: productFields, validate: productInput, idempotent: true },
};

export type Product = {
  productCode: string; productName: string; productType: string; price: number; rideMinutes: number;
  validityDays: number; saleStatus: "SELLING" | "STOPPED";
};
export type Slot = { month: number; startTime?: string; endTime?: string; isClosed?: boolean };
export type Rule = {
  chargeUnitMinutes: number | null; unitFee: number | null; graceMinutes: number | null; feeCap: number | null;
  theftHours: number; lossHours: number; refundDays: number | null; refundType: string | null;
  monthlyOperatingHours: Slot[];
};

export const statuses = { ACTIVE: "시행 중", PLANNED: "예정", PAST: "지난 버전", CANCELLED: "취소" };
export type Version = {
  versionId: string; lastChangeNo: number; changeNo: number; status: keyof typeof statuses;
  reservationId: string | null; isCurrent: boolean; effectiveAt: string; changeKind: string;
  body: string; summary: string; rule?: Rule; cancelReason?: string; registeredBy?: string;
  tenantId?: string | null; previousVersionId?: string; products?: Product[]; cancelledAt?: string;
  directChangeItems?: string[]; directChangeMonths?: number[]; directChangeFields?: string[];
};
export type Review = {
  tenantId: string | null; documentType: "TERMS" | "LOCAL"; isImmediate: boolean; isSavable?: boolean; lastChangeNo: number;
  conflicts?: { conflictType: string; reservationId?: string }[];
  results: { outcome: "REGISTERED" | "REPLACED" | "CANCELLED" | "RECALCULATED" | "KEPT";
    status: keyof typeof statuses; changeKind: string; changeNo?: number | null; versionId?: string | null;
    products?: Product[] | null; reservationId?: string | null; previousVersionId?: string | null; needsConfirmation: boolean;
    body?: string; summary?: string; effectiveAt: string; minEffectiveAt?: string; noticeAction?: string; rule?: Rule | null }[];
};

export const numbers = {
  chargeUnitMinutes: ["과금 단위(분)", 1, "FARE"], unitFee: ["단위 요금(원)", 0, "FARE"],
  graceMinutes: ["유예시간(분)", 0, "FARE"], feeCap: ["상한(원, 선택)", 0, "FEE_CAP"],
  theftHours: ["도난 기준(시간)", 1, "THEFT_HOURS"], lossHours: ["분실 기준(시간)", 1, "LOSS_HOURS"],
  refundDays: ["환불 기한(일, 선택)", 0, "REFUND"],
} as const;

const isText = (s: unknown): s is string => typeof s === "string" && !!s.trim() && !s.includes("\0");
const id = (s: unknown) => typeof s === "string" && uuid7.test(s);
const int = (n: unknown, min: number, max = 2147483647): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;
const time = (s: unknown) => isText(s) && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);
const dateTime = (s: unknown) => isText(s) && /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,6})?)?\+09:00$/.test(s) &&
  Number.isFinite(Date.parse(s)) && localMinute(s) === s.slice(0, 16);
const kind = (k: unknown) => k === "GENERAL" || k === "ADVERSE";
const only = (record: Record<string, unknown>, allowed: string[]) => Object.keys(record).every(k => allowed.includes(k));

function listInput({ query: q = {} }: Params) {
  return (q.status == null || q.status === "" || (typeof q.status === "string" && Object.hasOwn(statuses, q.status))) &&
    (q.cursor == null || typeof q.cursor === "string") && (q.size == null || int(q.size, 1, 100));
}

function detailInput({ params }: Params) {
  return !!params && only(params, ["versionId"]) && id(params.versionId);
}

function validChange(b: Record<string, unknown>, group: "terms" | "policy" | "product") {
  const first = group === "terms" && b.baseVersionId === null && b.baseChangeNo === null;
  const register = b.action === "REGISTER";
  if (!first && !(id(b.baseVersionId) && int(b.baseChangeNo, 1, Number.MAX_SAFE_INTEGER))) return false;
  if (register ? b.targetReservationId != null :
    first || !id(b.targetReservationId) || !["ADD", "REPLACE", "CANCEL"].some(a => a === b.action)) return false;
  const follow = b.followUps === undefined ? [] : b.followUps;
  if (!Array.isArray(follow) || !follow.every(f =>
    object(f) && only(f, ["reservationId", "body", "summary", "effectiveAt", "changeKind"]) &&
    id(f.reservationId) && f.reservationId !== b.targetReservationId &&
    (group !== "terms" && f.body == null || isText(f.body)) && (f.summary == null || isText(f.summary)) &&
    (f.changeKind == null || kind(f.changeKind)) && (f.effectiveAt == null || dateTime(f.effectiveAt))) ||
    new Set(follow.map(f => f.reservationId)).size !== follow.length) return false;
  if (b.action === "CANCEL") return only(b, ["action", "baseVersionId", "baseChangeNo", "targetReservationId", "followUps"]);
  if (b.effectiveAt == null) {
    if (!register || b.changeKind != null || (group === "terms" && !first)) return false;
  } else if (first || !dateTime(b.effectiveAt) || !kind(b.changeKind)) return false;
  const optional = group === "product" && b.effectiveAt == null;
  return (optional && b.body == null || isText(b.body)) && (optional && b.summary == null || isText(b.summary));
}

function termsInput({ body }: Params) {
  return !!body && validChange(body, "terms");
}

function validSlot(slot: unknown) {
  if (!object(slot) || !int(slot.month, 1, 12)) return false;
  return slot.isClosed === true ? only(slot, ["month", "isClosed"]) :
    only(slot, ["month", "startTime", "endTime"]) && time(slot.startTime) &&
    (time(slot.endTime) || slot.endTime === "24:00") && slot.startTime !== slot.endTime;
}

function validSlots(slots: unknown) {
  return Array.isArray(slots) && slots.every(validSlot) && new Set(slots.map(s => s.month)).size === slots.length;
}

// The initial rule can have no fare yet. A submitted rule must include all three amounts.
export function validRule(rule: unknown, editing = false) {
  if (!object(rule) || !only(rule, [...Object.keys(numbers), "refundType", "monthlyOperatingHours"])) return false;
  const noFare = !editing && rule.chargeUnitMinutes === null && rule.unitFee === null && rule.graceMinutes === null;
  for (const [key, [, min, group]] of Object.entries(numbers)) {
    if (rule[key] == null && (key === "refundDays" || key === "feeCap" || (group === "FARE" && noFare))) continue;
    if (!int(rule[key], min, key === "lossHours" ? 72 : undefined)) return false;
  }
  if (rule.refundDays == null ? rule.refundType != null : rule.refundType !== "NONE" && rule.refundType !== "PRORATED") return false;
  return (editing && rule.monthlyOperatingHours === undefined) || validSlots(rule.monthlyOperatingHours);
}

function ruleInput({ body }: Params) {
  if (!body || !validChange(body, "policy")) return false;
  if (body.action === "CANCEL") return true;
  const { directChangeItems: items, directChangeMonths: months = [], rule } = body;
  if (!Array.isArray(items) || (!items.length && body.action !== "REPLACE") ||
    items.some(i => i !== "MONTHLY_OPERATING_HOURS" && !Object.values(numbers).some(n => i === n[2])) ||
    new Set(items).size !== items.length || !Array.isArray(months) || !months.every(m => int(m, 1, 12)) ||
    new Set(months).size !== months.length || items.includes("MONTHLY_OPERATING_HOURS") !== !!months.length ||
    !object(rule) || (months.length && rule.monthlyOperatingHours === undefined)) return false;
  return validRule(rule, true);
}

export function validProducts(products: unknown): products is Product[] {
  return Array.isArray(products) && products.every(p =>
    object(p) && only(p, ["productCode", "productName", "productType", "price", "rideMinutes", "validityDays", "saleStatus"]) &&
    isText(p.productCode) && p.productCode.length <= 40 && isText(p.productName) && p.productName.length <= 100 &&
    isText(p.productType) && /^[A-Z][A-Z0-9_]{0,63}$/.test(p.productType) &&
    int(p.price, 0) && int(p.rideMinutes, 1) && int(p.validityDays, 1) &&
    (p.saleStatus === "SELLING" || p.saleStatus === "STOPPED")) &&
    new Set(products.map(p => p.productCode)).size === products.length;
}

function productInput({ body }: Params) {
  return !!body && validChange(body, "product") && (body.action === "CANCEL" || validProducts(body.products));
}

export function ruleChange(fields: Record<string, string>, version: Version, replace: boolean) {
  const original = version.rule;
  if (!original) throw new Error("기준 정책을 확인할 수 없습니다.");
  const items = new Set<string>(replace ? version.directChangeItems?.filter(x => x !== "PRODUCTS") : []);
  const months = new Set<number>(replace ? version.directChangeMonths : []);
  const rule: Record<string, unknown> = {};
  for (const name of Object.keys(numbers) as (keyof typeof numbers)[]) {
    const [label, min, item] = numbers[name];
    const value = fields[name] ? Number(fields[name]) : null;
    if (value === null ? name !== "feeCap" && name !== "refundDays" :
      !int(value, min, name === "lossHours" ? 72 : undefined))
      throw new Error(label + " 값을 확인해 주세요.");
    rule[name] = value;
    if (value !== original[name]) items.add(item);
  }
  rule.refundType = fields.refundType || null;
  if ((rule.refundType === null) !== (rule.refundDays === null)) throw new Error("환불 기한과 환불 방식을 함께 입력해 주세요.");
  if (rule.refundType && rule.refundType !== "NONE" && rule.refundType !== "PRORATED") throw new Error("환불 방식을 확인해 주세요.");
  if (rule.refundType !== original.refundType) items.add("REFUND");
  const hours: Slot[] = [];
  for (let month = 1; month <= 12; month++) {
    const previous = original.monthlyOperatingHours.find(slot => slot.month === month);
    const mode = fields["month" + month];
    const next = mode === "closed" ? { month, isClosed: true } :
      mode === "hours" ? { month, startTime: fields["start" + month], endTime: fields["end" + month] } : undefined;
    if (next && !validSlot(next))
      throw new Error(month + "월 운영시간을 확인해 주세요.");
    if (previous?.isClosed !== next?.isClosed || previous?.startTime !== next?.startTime || previous?.endTime !== next?.endTime)
      months.add(month);
    if (next) hours.push(next);
  }
  if (months.size) items.add("MONTHLY_OPERATING_HOURS");
  if (!items.size && !replace) throw new Error("변경할 운영 기준을 선택해 주세요.");
  return { rule: { ...rule, monthlyOperatingHours: hours }, directChangeItems: [...items], directChangeMonths: [...months] };
}

// Both services recalculate which reservations are affected. Terms can clear
// needsConfirmation once confirmed, even while another conflict remains.
export function followUpIds(result: Review | undefined, submitted: string[]) {
  const ids = new Set<string>();
  for (const row of result?.results ?? []) {
    if (row.reservationId && (row.needsConfirmation || submitted.includes(row.reservationId)))
      ids.add(row.reservationId);
  }
  return ids;
}

export function canSave(result: Review, confirmed: string[] = []) {
  return result.isSavable === true && result.conflicts?.length === 0 && result.results.length > 0 &&
    confirmed.every(id => result.results.some(row => row.reservationId === id)) &&
    result.results.every(row => row.needsConfirmation === false || (!!row.reservationId && confirmed.includes(row.reservationId)));
}

type Result = Review["results"][number];

const ruleKeys = [...Object.keys(numbers), "refundType"] as (keyof Rule)[];

export function validResultContent(row: Result, document: Review["documentType"]) {
  if (document === "TERMS") return row.rule == null && row.products == null &&
    (row.body == null || isText(row.body)) && (row.summary == null || isText(row.summary));
  const rule = row.rule;
  return isText(row.body) && isText(row.summary) && !!rule && validRule(rule) &&
    ruleKeys.every(key => Object.hasOwn(rule, key)) &&
    rule.monthlyOperatingHours.every((slot, i, slots) => !i || slots[i - 1].month < slot.month) &&
    validProducts(row.products);
}

function sameContent(row: Result, preview: Result, document: Review["documentType"]) {
  if (!validResultContent(row, document) || !validResultContent(preview, document) ||
      row.body !== preview.body || row.summary !== preview.summary) return false;
  if (document === "TERMS") return true;
  const a = row.rule, b = preview.rule;
  if (!a || !b || !row.products || !preview.products || row.products.length !== preview.products.length ||
      ruleKeys.some(key => a[key] !== b[key]) || a.monthlyOperatingHours.length !== b.monthlyOperatingHours.length)
    return false;
  // Monthly slots are specified in ascending month order. Products are identified by code.
  for (const [index, slot] of a.monthlyOperatingHours.entries()) {
    const other = b.monthlyOperatingHours[index];
    if (slot.month !== other.month || slot.isClosed !== other.isClosed ||
        slot.startTime !== other.startTime || slot.endTime !== other.endTime) return false;
  }
  const byCode = new Map(preview.products.map(product => [product.productCode, product]));
  return row.products.every(product => {
    const other = byCode.get(product.productCode);
    return !!other && product.productName === other.productName && product.productType === other.productType &&
      product.price === other.price && product.rideMinutes === other.rideMinutes &&
      product.validityDays === other.validityDays && product.saleStatus === other.saleStatus;
  });
}

// POL-08/09 omit the text. Confirm the saved version from POL-07 against the
// exact reviewed submission, including the full body sent for ADD.
export function confirmedTermsText(row: Result, detail: Version, body: unknown, summary: unknown) {
  return detail.versionId === row.versionId && detail.reservationId === row.reservationId &&
    isText(body) && isText(summary) && detail.body === body && detail.summary === summary &&
    (row.body == null || row.body === body) && (row.summary == null || row.summary === summary);
}

// Only the direct registration gets a new reservation ID on save. An immediate
// registration has no reservation and each call uses the server's current time.
function resultKey(row: Result) {
  return row.outcome === "REGISTERED" ? "REGISTERED" : row.reservationId;
}

function sameResult(row: Result, preview: Result, immediate: boolean) {
  const direct = row.outcome === "REGISTERED";
  const startsNow = direct && immediate;
  if (row.outcome !== preview.outcome || row.status !== preview.status ||
      row.changeKind !== preview.changeKind || row.noticeAction !== preview.noticeAction ||
      row.previousVersionId !== preview.previousVersionId || row.needsConfirmation !== preview.needsConfirmation ||
      (!startsNow && row.effectiveAt !== preview.effectiveAt)) return false;
  if (startsNow) return row.status === "ACTIVE" && row.reservationId == null && preview.reservationId == null;
  if (!id(row.reservationId) || row.status !== (row.outcome === "CANCELLED" ? "CANCELLED" : "PLANNED")) return false;
  if (direct) return preview.reservationId == null || id(preview.reservationId);
  if (row.outcome === "REPLACED") return id(row.previousVersionId) && row.versionId !== row.previousVersionId;
  return row.versionId === preview.versionId;
}

export function confirmedSave(data: Review, reviewed: Review) {
  if (!Array.isArray(data.results) || !Array.isArray(reviewed.results) ||
      !data.results.length || data.results.length !== reviewed.results.length ||
      data.isSavable !== undefined || data.conflicts !== undefined || data.documentType !== reviewed.documentType ||
      data.tenantId !== reviewed.tenantId || data.isImmediate !== reviewed.isImmediate) return false;

  const expected = new Map(reviewed.results.map(row => [resultKey(row), row]));
  if (expected.size !== reviewed.results.length ||
      new Set(reviewed.results.map(row => row.reservationId)).size !== reviewed.results.length ||
      new Set(data.results.map(row => row.reservationId)).size !== data.results.length ||
      new Set(data.results.map(row => row.versionId)).size !== data.results.length) return false;

  const changed: { changeNo: number; step: number }[] = [];
  for (const row of data.results) {
    const key = resultKey(row);
    const preview = expected.get(key);
    if (!preview || !id(row.versionId) || !sameResult(row, preview, data.isImmediate) ||
        !sameContent(row, preview, data.documentType)) return false;
    expected.delete(key);
    if (row.outcome === "KEPT") {
      if (row.changeNo != null) return false;
    } else {
      if (typeof row.changeNo !== "number" || !Number.isSafeInteger(row.changeNo)) return false;
      // A LOCAL replacement records cancellation and insertion separately.
      const step = data.documentType === "LOCAL" && row.outcome === "REPLACED" ? 2 : 1;
      changed.push({ changeNo: row.changeNo, step });
    }
  }
  let latest = reviewed.lastChangeNo;
  for (const row of changed.sort((a, b) => a.changeNo - b.changeNo)) {
    latest += row.step;
    if (row.changeNo !== latest) return false;
  }
  return latest === data.lastChangeNo;
}

// A planned version supplies editor defaults only. When earlier reservations
// can change the price, POL-14 resolves the timeline without the replaced row.
export function readProducts(form: FormData, originals: Product[], before: Product[] | null = originals) {
  const columns = Object.fromEntries(["productName", "productType", "price", "rideMinutes", "validityDays", "saleStatus"]
    .map(name => [name, form.getAll(name)]));
  const products = form.getAll("productCode").map((code, i) => {
    const field = (name: string) => String(columns[name][i] ?? "");
    const numeric = (name: string) => field(name).trim() ? Number(field(name)) : NaN;
    const productCode = String(code);
    const existing = before?.find(p => p.productCode === productCode);
    const price = numeric("price");
    if (existing && field("saleStatus") === "STOPPED" && existing.price !== price)
      throw new Error("판매를 중지할 상품의 가격은 변경할 수 없습니다.");
    return {
      productCode, productName: field("productName"), productType: field("productType"),
      price, rideMinutes: numeric("rideMinutes"), validityDays: numeric("validityDays"),
      saleStatus: field("saleStatus"),
    };
  });
  if (!originals.length && !products.length) throw new Error("추가할 상품을 입력해 주세요.");
  if (new Set(products.map(p => p.productCode)).size !== products.length) throw new Error("상품 코드는 중복될 수 없습니다.");
  if (!validProducts(products)) throw new Error("상품별 필수 항목과 가격, 이용 시간, 유효기간을 확인해 주세요.");
  return products;
}

export function localMinute(value: string) {
  return new Date(Date.parse(value) + 9 * 3600000).toISOString().slice(0, 16);
}

export function schedule(value: string, original?: string) {
  // Unchanged reservations may include microseconds. ADD requires an exact match.
  if (original && localMinute(original) === value) {
    // Platform terms timestamps may be returned in UTC by PostgreSQL.
    const seconds = original.match(/T\d\d:\d\d(:\d\d(?:\.\d{1,6})?)/)?.[1] ?? ":00";
    return value + seconds + "+09:00";
  }
  const result = value + ":00+09:00";
  if (!dateTime(result) || value !== localMinute(result)) throw new Error("시행 시각을 확인해 주세요.");
  return result;
}
