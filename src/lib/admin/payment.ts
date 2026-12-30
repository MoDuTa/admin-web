import { local } from "./access";
import type { Command, Params } from "./commands";
import { validReservationTime } from "./tenant-reservations";

export const paymentStatuses = {
  PENDING: "결제 대기", APPROVING: "승인 중", SUCCEEDED: "성공",
  FAILED: "실패", CANCELED: "사용자 취소", EXPIRED: "만료",
};
export const refundStatuses = { PROCESSING: "처리 중", COMPLETED: "완료", FAILED: "실패" };
export const sources = { PASS_PURCHASE: "이용권 구매", ARREARS_PAYMENT: "미납 결제" };
export const items = { PASS: "이용권", ARREARS: "미납 납부" };

export type Payment = {
  paymentId: string; userId: string; sourceType: keyof typeof sources; itemType: keyof typeof items;
  itemCount: number; amount: number; cardAmount: number; mileageAmount: number;
  status: keyof typeof paymentStatuses; isMock: boolean; createdAt: string; closedAt: string | null;
};
export type Refund = {
  refundId: string; paymentId: string; paymentItemId: string; amount: number;
  cardCancelAmount: number; mileageRestoreAmount: number; status: keyof typeof refundStatuses;
  isMock: boolean; acceptedAt: string; completedAt: string | null;
};

export function kstDate(now = Date.now()) {
  return new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function quickPeriod(label: "오늘" | "최근 7일" | "최근 30일" | "이번 달", now = Date.now()) {
  const to = kstDate(now);
  const daysBack = label === "최근 7일" ? 6 : label === "최근 30일" ? 29 : 0;
  return { from: label === "이번 달" ? to.slice(0, 8) + "01" : kstDate(now - daysBack * 86_400_000), to };
}

export function periodError(from: string, to: string) {
  if (![from, to].every(day => typeof day === "string" && day.length === 10 && validReservationTime(day + "T00:00:00+09:00")))
    return "조회 시작일과 종료일을 올바르게 입력해 주세요.";
  if (from > to) return "시작일은 종료일보다 늦을 수 없습니다.";
  // QueryPeriod.ofDates requires from > to.minusMonths(12). Leap day clamps to February 28.
  const priorYear = String(Number(to.slice(0, 4)) - 1).padStart(4, "0");
  if (from <= priorYear + (to.endsWith("-02-29") ? "-02-28" : to.slice(4)))
    return "시작일과 종료일을 포함해 최대 12개월까지 조회할 수 있습니다.";
  return "";
}

export function validCursor(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && !/[\s\p{Cc}]/u.test(value);
}

function validQuery({ query }: Params) {
  if (!query) return false;
  const { from, to, size, cursor } = query;
  return typeof from === "string" && typeof to === "string" && !periodError(from, to) &&
    (size === undefined || (typeof size === "number" && Number.isInteger(size) && size >= 1 && size <= 100)) &&
    (cursor === undefined || validCursor(cursor));
}

// RT-GWY-25 uses the session's own tenant on a central service.
const fields = ["from", "to", "cursor", "size"];
export const paymentCommands: Record<string, Command> = {
  paymentList: {
    roles: local, method: "GET", path: "/admin/payment/payments", query: [...fields, "status", "sourceType"],
    validate: input => {
      const { status, sourceType } = input.query ?? {};
      return validQuery(input) &&
        (status === undefined || (typeof status === "string" && Object.hasOwn(paymentStatuses, status))) &&
        (sourceType === undefined || (typeof sourceType === "string" && Object.hasOwn(sources, sourceType)));
    },
  },
  refundList: {
    roles: local, method: "GET", path: "/admin/payment/refunds", query: fields, validate: validQuery,
  },
};
