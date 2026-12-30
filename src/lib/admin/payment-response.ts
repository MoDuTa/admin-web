import { object } from "./access";
import type { Params } from "./commands";
import { malformed, type Payload } from "./gateway";
import { items, paymentStatuses, refundStatuses, sources, validCursor, type Payment, type Refund } from "./payment";
import { validReservationTime } from "./tenant-reservations";

const id = (value: unknown): value is string =>
  typeof value === "string" && !!value.trim() && value.length <= 40 && !/\p{Cc}/u.test(value);
const integer = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 2_147_483_647;
const timestamp = (value: unknown): value is string => validReservationTime(value) && value.endsWith("+09:00");
const known = <T extends object>(labels: T, value: unknown): value is keyof T =>
  typeof value === "string" && Object.hasOwn(labels, value);

// All rows use KST. Compare YYYYMMDDhhmmss + nine fraction digits, padding omitted seconds too.
const orderKey = (value: string) => value.slice(0, -6).replace(/\D/g, "").padEnd(23, "0");

function payment(row: Record<string, unknown>, query: NonNullable<Params["query"]>): Payment {
  const { paymentId, userId, sourceType, itemType, itemCount, amount, cardAmount, mileageAmount,
    status, isMock, createdAt, closedAt } = row;
  if (!id(paymentId) || !id(userId) || !known(sources, sourceType) || !known(items, itemType) ||
      !integer(itemCount) || itemCount < 1 ||
      (sourceType === "PASS_PURCHASE" ? itemType !== "PASS" || itemCount !== 1 : itemType !== "ARREARS") ||
      !integer(amount) || !amount || !integer(cardAmount) || !integer(mileageAmount) || cardAmount + mileageAmount !== amount ||
      isMock !== (cardAmount > 0) || !known(paymentStatuses, status) ||
      (query.status !== undefined && status !== query.status) ||
      (query.sourceType !== undefined && sourceType !== query.sourceType) ||
      !timestamp(createdAt) || !(closedAt === null || timestamp(closedAt)) ||
      (closedAt === null) !== (status === "PENDING" || status === "APPROVING")) malformed();
  return { paymentId, userId, sourceType, itemType, itemCount, amount, cardAmount, mileageAmount,
    status, isMock, createdAt, closedAt };
}

function refund(row: Record<string, unknown>): Refund {
  const { refundId, paymentId, paymentItemId, amount, cardCancelAmount, mileageRestoreAmount,
    status, isMock, acceptedAt, completedAt } = row;
  if (!id(refundId) || !id(paymentId) || !id(paymentItemId) || !integer(amount) || !amount ||
      !integer(cardCancelAmount) || !integer(mileageRestoreAmount) || cardCancelAmount + mileageRestoreAmount !== amount ||
      isMock !== (cardCancelAmount > 0) || !known(refundStatuses, status) ||
      !timestamp(acceptedAt) || !(completedAt === null || timestamp(completedAt)) ||
      (completedAt !== null) !== (status === "COMPLETED")) malformed();
  return { refundId, paymentId, paymentItemId, amount, cardCancelAmount, mileageRestoreAmount,
    status, isMock, acceptedAt, completedAt };
}

export function checkedPayment(command: string, { query }: Params, result: Payload): Payload {
  const { httpStatus, data, page } = result;
  if ((command !== "paymentList" && command !== "refundList") || httpStatus !== 200 ||
      !query || !Array.isArray(data) || !object(page)) malformed();
  const { from, to, cursor } = query;
  const { size, nextCursor } = page;
  if (typeof from !== "string" || typeof to !== "string" || !integer(size) || size < 1 || size > 100 ||
      size !== (query.size ?? 20) || data.length > size ||
      (nextCursor !== null && (!validCursor(nextCursor) || nextCursor === cursor || !data.length))) malformed();

  const seen = new Set<string>();
  let previous: string | undefined;
  const rows = data.map(raw => {
    if (!object(raw)) malformed();
    const row = command === "paymentList" ? payment(raw, query) : refund(raw);
    const key = "refundId" in row ? row.refundId : row.paymentId;
    const time = "acceptedAt" in row ? row.acceptedAt : row.createdAt;
    const date = time.slice(0, 10);
    const order = orderKey(time);
    if (seen.has(key) || date < from || date > to || (previous && order > previous)) malformed();
    seen.add(key);
    previous = order;
    return row;
  });
  return { httpStatus, data: rows, page: { size, nextCursor } };
}
