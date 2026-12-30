/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { roles } = require("../../src/lib/admin/access.ts");
const { requestFor } = require("../../src/lib/admin/commands.ts");
const { paymentCommands, paymentStatuses, refundStatuses, periodError, kstDate, quickPeriod } =
  require("../../src/lib/admin/payment.ts");
const { checkedPayment } = require("../../src/lib/admin/payment-response.ts");

const period = { from: "2028-02-01", to: "2028-02-29" };
const profile = { roleCode: "TENANT_MASTER", tenantId: "001", sessionType: "NORMAL" };
const commands = ["paymentList", "refundList"];
const send = (name, query = period, actor = profile, extra = {}) =>
  requestFor(paymentCommands[name], actor, { query, ...extra });
const invalid = { status: 400, code: "ADMIN_INVALID" };
const denied = { status: 403, code: "ADMIN_FORBIDDEN" };
const malformed = { status: 502, code: "ADMIN_RESPONSE" };

const payment = {
  paymentId: "P1", userId: "U1", sourceType: "PASS_PURCHASE", itemType: "PASS", itemCount: 1,
  amount: 3000, cardAmount: 2100, mileageAmount: 900, status: "SUCCEEDED", isMock: true,
  createdAt: "2028-02-01T00:00:00+09:00", closedAt: "2028-02-01T00:00:01+09:00",
};
const refund = {
  refundId: "R1", paymentId: "P1", paymentItemId: "I1",
  amount: 1000, cardCancelAmount: 700, mileageRestoreAmount: 300, status: "COMPLETED", isMock: true,
  acceptedAt: "2028-02-29T23:59:59.999999+09:00", completedAt: "2028-03-01T00:00:01+09:00",
};
const cases = [["paymentList", payment], ["refundList", refund]];
const lastPage = { nextCursor: null, size: 20 };
const check = (name, data, page = lastPage, query = period) =>
  checkedPayment(name, { query }, { httpStatus: 200, data, page });

test("API-PAY-04·05 지자체 2개 역할의 일반 세션에만 중앙 조회를 허용한다", () => {
  for (const name of commands) {
    for (const roleCode of Object.keys(roles)) {
      const actor = { ...profile, roleCode };
      if (roleCode === "TENANT_MASTER" || roleCode === "TENANT_GENERAL") {
        const spec = send(name, period, actor);
        assert.equal(spec.method, "GET");
        assert.equal(spec.path, "/admin/payment/" + (name === "paymentList" ? "payments" : "refunds") +
          "?from=2028-02-01&to=2028-02-29");
        assert.equal(spec.tenantId, undefined);
        assert.equal(spec.filterTenant, undefined);
        assert.equal(spec.body, undefined);
      } else assert.throws(() => send(name, period, actor), denied);
    }
    for (const sessionType of ["FIRST_CHANGE_RESTRICTED", "READY_CHECK_PENDING"])
      assert.throws(() => send(name, period, { ...profile, sessionType }), denied);
  }
});

test("거래 명령에 지자체·회원·결제 번호나 변경 본문을 추가하지 못한다", () => {
  for (const name of commands) {
    assert.throws(() => send(name, period, profile, { tenantId: "001" }), denied);
    assert.throws(() => send(name, { ...period, tenantId: "002" }), denied);
    for (const patch of [{ tenantId: "001" }, { paymentId: "P1" }, { userId: "U1" }, { page: 2 }])
      assert.throws(() => send(name, { ...period, ...patch }), invalid);
    for (const extra of [{ body: {} }, { params: { refundId: "R1" } }, { key: "write" }])
      assert.throws(() => send(name, period, profile, extra), invalid);
  }
});

test("API-PAY-04 모든 상태와 이용권 구매·미납 결제만 허용하고 API-PAY-05는 두 필터 모두 제외", () => {
  const states = ["PENDING", "APPROVING", "SUCCEEDED", "FAILED", "CANCELED", "EXPIRED"];
  assert.deepEqual(Object.keys(paymentStatuses), states);
  assert.deepEqual(Object.keys(refundStatuses), ["PROCESSING", "COMPLETED", "FAILED"]);
  for (const status of states) {
    for (const sourceType of ["PASS_PURCHASE", "ARREARS_PAYMENT"]) {
      const url = new URL(send("paymentList", { ...period, status, sourceType }).path, "https://example.invalid");
      assert.equal(url.searchParams.get("status"), status);
      assert.equal(url.searchParams.get("sourceType"), sourceType);
    }
  }
  for (const patch of [{ status: "COMPLETED" }, { status: "constructor" }, { status: false },
    { sourceType: "MIGRATED" }, { sourceType: "__proto__" }, { sourceType: 1 }])
    assert.throws(() => send("paymentList", { ...period, ...patch }), invalid);
  for (const patch of [{ status: "COMPLETED" }, { sourceType: "PASS_PURCHASE" }, { status: "" }])
    assert.throws(() => send("refundList", { ...period, ...patch }), invalid);
});

test("거래 조회는 날짜 둘 다 필수이며 잘못된 형식·존재하지 않는 날·역순을 거절한다", () => {
  for (const name of commands) {
    for (const date of ["", undefined, null, 20280201, "2028-2-1", "2027-02-29", "2028-02-30",
      "2028-00-01", "2028-13-01", "2028-02-01Z", "2028-02-01 ", "+12028-02-01"]) {
      for (const key of ["from", "to"])
        assert.throws(() => send(name, { ...period, [key]: date }), invalid);
    }
    assert.throws(() => send(name, { from: period.to, to: period.from }), invalid);
  }
  assert.match(periodError("2028-02-29", "2028-02-28"), /시작일.*종료일/);
});

test("QueryPeriod.ofDates와 같은 종료일 포함 12개월 경계를 평년·윤년·월말에 적용한다", () => {
  for (const [from, to, tooEarly] of [
    ["2026-01-01", "2026-12-31", "2025-12-31"],
    ["2026-03-15", "2027-03-14", "2026-03-14"],
    ["2027-03-01", "2028-02-29", "2027-02-28"],
    ["2028-02-29", "2029-02-28", "2028-02-28"],
    ["2028-05-01", "2029-04-30", "2028-04-30"],
  ]) {
    assert.equal(periodError(from, to), "");
    assert.equal(periodError(to, to), "");
    assert.match(periodError(tooEarly, to), /12개월/);
    for (const name of commands) {
      assert.doesNotThrow(() => send(name, { from, to }));
      assert.throws(() => send(name, { from: tooEarly, to }), invalid);
    }
  }
});

test("거래 기간 빠른 선택은 한국 자정 기준이며 오늘을 포함해 7일·30일을 센다", () => {
  const now = Date.parse("2027-12-31T15:00:00Z");
  assert.equal(kstDate(now - 1), "2027-12-31");
  assert.deepEqual(quickPeriod("오늘", now), { from: "2028-01-01", to: "2028-01-01" });
  assert.deepEqual(quickPeriod("최근 7일", now), { from: "2027-12-26", to: "2028-01-01" });
  assert.deepEqual(quickPeriod("이번 달", Date.parse("2028-02-29T23:59:59+09:00")), period);
  assert.deepEqual(quickPeriod("최근 30일", Date.parse("2028-03-01T00:00:00+09:00")),
    { from: "2028-02-01", to: "2028-03-01" });
});

test("거래 조회 size 1~100과 불투명 커서의 형식·인코딩을 확인한다", () => {
  for (const name of commands) {
    for (const size of [1, 10, 20, 100]) {
      const cursor = "다음+쪽&값";
      const spec = send(name, { ...period, size, cursor });
      const params = new URL(spec.path, "https://example.invalid").searchParams;
      assert.equal(params.get("size"), String(size));
      assert.equal(params.get("cursor"), cursor);
      assert.equal(params.size, 4);
    }
    for (const size of [0, 101, -1, 1.5, null, "10", true, Number.NaN])
      assert.throws(() => send(name, { ...period, size }), invalid);
    for (const cursor of ["", " ", "a\0b", "last\n", null, 1, true])
      assert.throws(() => send(name, { ...period, cursor }), invalid);
  }
});

test("거래 행과 page에서 계약 필드만 전달하고 다른 응답 필드를 제거한다", () => {
  for (const [name, row] of cases) {
    const data = [{ ...row, debug: "internal", details: { trace: "unneeded" } }];
    const result = checkedPayment(name, { query: period }, {
      httpStatus: 200, data, page: { ...lastPage, total: 2000 }, extra: "internal",
    });
    assert.deepEqual(result, { httpStatus: 200, data: [row], page: lastPage });
    assert.notEqual(result.data[0], data[0]);
    assert.deepEqual(check(name, []).data, []);
  }
});

test("결제 생성일·환불 접수일 기준으로 조회하고 다음날 종료·완료된 건도 허용한다", () => {
  const paid = { ...payment, createdAt: refund.acceptedAt, closedAt: refund.completedAt };
  assert.deepEqual(check("paymentList", [paid]).data, [paid]);
  assert.deepEqual(check("refundList", [refund]).data, [refund]);
  for (const time of ["2028-02-30T00:00:00+09:00", "2028-02-29T24:00:00+09:00",
    "2028-02-29T01:30:00", "2028-01-31T23:59:59.999999+09:00", refund.completedAt]) {
    assert.throws(() => check("paymentList", [{ ...payment, createdAt: time }]), malformed);
    assert.throws(() => check("refundList", [{ ...refund, acceptedAt: time }]), malformed);
  }
});

test("결제·환불 시각의 소수점 정밀도와 서버 정렬을 유지하고 역순·중복 행을 거절한다", () => {
  for (const [name, row] of cases) {
    const [at, id] = name === "paymentList" ? ["createdAt", "paymentId"] : ["acceptedAt", "refundId"];
    const newer = { ...row, [at]: "2028-02-01T00:00:00.000002+09:00" };
    const older = { ...row, [at]: "2028-02-01T00:00:00.000001+09:00", [id]: "A" };
    const tied = { ...older, [id]: "0" };
    assert.deepEqual(check(name, [newer, older, tied]).data, [newer, older, tied]);
    assert.throws(() => check(name, [older, newer]), malformed);
    assert.throws(() => check(name, [newer, newer]), malformed);
  }
});

test("분까지만 제공한 시각을 정각 0초로 비교하고 1나노초 역전도 거절한다", () => {
  const first = { ...payment, paymentId: "P2", createdAt: "2028-02-01T12:34+09:00" };
  const second = { ...payment, createdAt: "2028-02-01T12:34:00.000000000+09:00" };
  const later = { ...payment, createdAt: "2028-02-01T12:34:00.000000001+09:00" };
  assert.deepEqual(check("paymentList", [first, second]).data, [first, second]);
  assert.deepEqual(check("paymentList", [later, first]).data, [later, first]);
  assert.throws(() => check("paymentList", [first, later]), malformed);
});

test("결제 대기·승인 중에는 종료 시각이 없고 종료 상태에는 시각이 필요하다", () => {
  for (const status of Object.keys(paymentStatuses)) {
    const open = ["PENDING", "APPROVING"].includes(status);
    const row = { ...payment, status, closedAt: open ? null : payment.closedAt };
    assert.deepEqual(check("paymentList", [row]).data, [row]);
    for (const closedAt of [open ? payment.closedAt : null, "2028-02-30T00:00:00+09:00"])
      assert.throws(() => check("paymentList", [{ ...row, closedAt }]), malformed);
  }
});

test("환불은 완료 상태에만 완료 시각이 있으며 여러 환불의 원 결제 번호가 같아도 허용한다", () => {
  const rows = Object.keys(refundStatuses).map((status, i) => ({
    ...refund, refundId: "R" + (3 - i), status, completedAt: status === "COMPLETED" ? refund.completedAt : null,
  }));
  assert.deepEqual(check("refundList", rows).data, rows);
  for (const row of rows) {
    for (const completedAt of [row.completedAt ? null : refund.completedAt, "2028-02-30T00:00:00+09:00"])
      assert.throws(() => check("refundList", [{ ...row, completedAt }]), malformed);
  }
});

test("미납 복수 항목과 이용권 단일 항목을 구분하고 요청한 결제 필터를 대조한다", () => {
  const row = { ...payment, sourceType: "ARREARS_PAYMENT", itemType: "ARREARS", itemCount: 2 };
  const query = { ...period, sourceType: "ARREARS_PAYMENT", status: "SUCCEEDED" };
  assert.deepEqual(check("paymentList", [row], lastPage, query).data, [row]);
  assert.throws(() => check("paymentList", [payment], lastPage, query), malformed);
  assert.throws(() => check("paymentList", [row], lastPage, { ...query, status: "FAILED" }), malformed);
  for (const patch of [{ itemCount: 0 }, { itemCount: 2 }, { itemCount: 1.5 }, { sourceType: "MIGRATED" },
    { sourceType: "ARREARS_PAYMENT" }, { itemType: "ARREARS" }, { itemType: "constructor" }])
    assert.throws(() => check("paymentList", [{ ...payment, ...patch }]), malformed);
});

test("카드가 포함된 모의 거래와 마일리지 전액 사용·복구를 구분한다", () => {
  for (const [name, row] of cases) {
    const [card, mileage] = name === "paymentList" ? ["cardAmount", "mileageAmount"] :
      ["cardCancelAmount", "mileageRestoreAmount"];
    const pointsOnly = { ...row, [card]: 0, [mileage]: row.amount, isMock: false };
    const cardOnly = { ...row, [card]: row.amount, [mileage]: 0 };
    assert.deepEqual(check(name, [pointsOnly]).data, [pointsOnly]);
    assert.deepEqual(check(name, [cardOnly]).data, [cardOnly]);
    for (const isMock of [false, "true", 1, null])
      assert.throws(() => check(name, [{ ...row, isMock }]), malformed);
  }
});

test("금액은 양의 int이며 카드와 마일리지의 합이 맞지 않거나 자료형이 다르면 거절한다", () => {
  for (const [name, row] of cases) {
    const [card, mileage] = name === "paymentList" ? ["cardAmount", "mileageAmount"] :
      ["cardCancelAmount", "mileageRestoreAmount"];
    const max = { ...row, amount: 2147483647, [card]: 2147483647, [mileage]: 0 };
    assert.deepEqual(check(name, [max]).data, [max]);
    for (const patch of [{ amount: 0, [card]: 0, [mileage]: 0, isMock: false },
      { amount: 2147483648, [card]: 2147483648, [mileage]: 0 }, { amount: row.amount + 1 },
      { [card]: row.amount + 1, [mileage]: -1 }, { [card]: -1, [mileage]: row.amount + 1, isMock: false },
      { [mileage]: null }, { [card]: String(row[card]) }, { amount: String(row.amount) },
      { [card]: 0.5, [mileage]: row.amount - 0.5 }])
      assert.throws(() => check(name, [{ ...row, ...patch }]), malformed);
  }
});

test("거래별 필수 필드 누락·모르는 상태·잘못된 식별자를 거절한다", () => {
  for (const [name, row] of cases) {
    for (const key of Object.keys(row)) {
      const copy = { ...row };
      delete copy[key];
      assert.throws(() => check(name, [copy]), malformed);
      if (key.endsWith("Id")) {
        for (const id of [1, "", " ", null, "x".repeat(41), "a\nb"])
          assert.throws(() => check(name, [{ ...row, [key]: id }]), malformed);
      }
    }
    for (const status of ["UNKNOWN", "__proto__", "constructor", 1])
      assert.throws(() => check(name, [{ ...row, status }]), malformed);
  }
});

test("거래 조회는 200과 배열을 요구하고 잘못된 명령·행은 빈 목록으로 대체하지 않는다", () => {
  assert.throws(() => check("paymentUnknown", []), malformed);
  for (const [name, row] of cases) {
    for (const httpStatus of [201, 202, 204])
      assert.throws(() => checkedPayment(name, { query: period }, { httpStatus, data: [row], page: lastPage }), malformed);
    for (const data of [null, {}, "[]", [null], [false], [row, {}]])
      assert.throws(() => check(name, data), malformed);
  }
});

test("적용 size·다음 커서·최종 쪽·빈 목록과 이전 커서 반복을 검증한다", () => {
  for (const [name, row] of cases) {
    const page = { nextCursor: "다음", size: 10 };
    const query = { ...period, size: 10, cursor: "첫쪽" };
    assert.deepEqual(check(name, [row], page, query).page, page);
    assert.deepEqual(check(name, [], { ...page, nextCursor: null }, query).data, []);
    assert.throws(() => check(name, [], page, query), malformed);
    assert.throws(() => check(name, [row, row], { size: 1, nextCursor: null }, { ...period, size: 1 }), malformed);
    assert.throws(() => checkedPayment(name, { query }, { httpStatus: 200, data: [] }), malformed);
    for (const bad of [null, [], {}, { size: 10 }, { nextCursor: null }, { ...page, size: "10" }, lastPage,
      ...["", " ", query.cursor, true, 12].map(nextCursor => ({ ...page, nextCursor }))])
      assert.throws(() => check(name, [row], bad, query), malformed);
  }
});
