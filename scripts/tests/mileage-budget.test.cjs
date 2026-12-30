/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { checkedMileage } = require("../../src/lib/admin/mileage.ts");
const { requestFor } = require("../../src/lib/admin/commands.ts");
const { budgetCommands, budgetOverview, budgetRequest, budgetResult, budgetMatches, latestBudgetTarget,
  validBudgetRequest, validBudgetQuery, validAmount, isDeficit, points, budgetDelta, exhaustion, kstMonth } =
  require("../../src/lib/admin/mileage-budget.ts");

const clock = Date.parse("2027-01-31T23:59:59.999+09:00");
const annual = { fiscalYear: 2027, totalBudget: "120000", remainingBudget: "119900", unallocatedRemaining: "20000",
  expiredEarnedTotal: "300", registeredAt: "2027-01-01T01:00:00+09:00", changedAt: null };
const empty = { ...annual, totalBudget: null, remainingBudget: null, unallocatedRemaining: null, registeredAt: null };
const row = { tenantId: "007", allocated: "1000", allocType: "AUTO", plannedAmount: "1000", paidTotal: "120",
  usedTotal: "-90", potentialTotal: "2000", exhaustionRate: 12, status: "NORMAL", exhaustedAt: null };
const unassigned = { ...row, allocated: null, allocType: null, paidTotal: "0", potentialTotal: "0",
  exhaustionRate: null, status: null, plannedAmount: null };
const month = { targetMonth: "2027-01", planStatus: "PLANNED", nationalLimit: "10000", allocated: "10000",
  paidTotal: "400", usedTotal: "-40", potentialTotal: "2500", tenants: [row] };
const query = { fromMonth: month.targetMonth, toMonth: month.targetMonth };
const target = { annual, month, tenantId: "007" };
const profile = { roleCode: "CENTRAL_MASTER", tenantId: null, sessionType: "NORMAL" };
const send = (command, params, actor = profile) => requestFor(budgetCommands[command], actor, params);
const read = (patch = {}, plan = month, year = annual) =>
  budgetOverview({ ...query, ...patch }, { annual: year, months: [plan] }, 200);
const adjust = (value, patch = {}, reason = "") => budgetRequest({ ...target, ...patch }, value, reason, clock);
const upsert = (value, base = annual, reason = "") => budgetRequest({ annual: base }, value, reason, clock);
const adjusted = { tenantId: row.tenantId, targetMonth: month.targetMonth, allocated: "120",
  paidTotal: row.paidTotal, allocType: "ADJUSTED", status: "EXHAUSTED", unallocatedRemaining: "20880" };
const registered = { fiscalYear: 2027, totalBudget: "40000", remainingBudget: "40000", unallocatedRemaining: "36000",
  changeType: "REGISTER", isAllocationStarted: true };

test("API-MIL-03 중앙 대표와 담당자가 지자체 번호 세 자리를 보존하고 조회, 커서·크기와 지역 라우팅 제외", () => {
  for (const roleCode of ["CENTRAL_MASTER", "CENTRAL_GENERAL"]) {
    const actor = { ...profile, roleCode };
    const spec = send("mileageBudgets", { query: { ...query, tenantId: "007" } }, actor);
    assert.equal(spec.method, "GET");
    assert.equal(spec.path, "/central/mileage/budgets?fromMonth=2027-01&toMonth=2027-01&tenantId=007");
    assert.equal(spec.filterTenant, "007");
    assert.equal(spec.tenantId, undefined);
    assert.equal(send("mileageBudgets", { query }, actor).path, "/central/mileage/budgets?fromMonth=2027-01&toMonth=2027-01");
    for (const patch of [{ cursor: "x" }, { size: 20 }, { tenantId: 7 }, { tenantId: "07" }, { tenantId: "000" }])
      assert.throws(() => send("mileageBudgets", { query: { ...query, ...patch } }, actor), { status: 400 });
  }
});

test("API-MIL-03 같은 회계연도 안에서 시작·끝 연월을 포함하고 역순·다른 연도·잘못된 날짜는 거절", () => {
  for (const patch of [{ fromMonth: undefined }, { toMonth: null }, { fromMonth: "2027-00" },
    { toMonth: "2027-13" }, { fromMonth: "2027-02" }, { toMonth: "2028-01" }, { fromMonth: "2027-1" },
    { fromMonth: "2027-01-01" }, { toMonth: " 2027-02" }]) {
    const invalid = { ...query, ...patch };
    assert.equal(validBudgetQuery(invalid), false);
    assert.throws(() => send("mileageBudgets", { query: invalid }), { status: 400 });
  }
  const full = { ...query, toMonth: "2027-12" };
  const months = Array.from({ length: 12 }, (_, i) => ({
    ...month, targetMonth: "2027-" + String(i + 1).padStart(2, "0"), planStatus: null, nationalLimit: null,
    allocated: "0", paidTotal: "0", usedTotal: "0", potentialTotal: "0", tenants: [],
  }));
  assert.deepEqual(budgetOverview(full, { annual, months }, 200).months, months);
  for (const rows of [months.slice(1), months.toReversed(), [...months.slice(0, 11), months[0]]])
    assert.throws(() => budgetOverview(full, { annual, months: rows }, 200));
});

test("API-MIL-03 지자체 필터는 상세 행에만 적용하고 전국 월 합계·연간 잔액·환불 차감을 그대로 유지", () => {
  const result = read({ tenantId: "007" });
  assert.deepEqual(result.annual, annual);
  assert.equal(result.months[0].paidTotal, "400");
  assert.equal(result.months[0].usedTotal, "-40");
  assert.equal(result.months[0].potentialTotal, "2500");
  assert.deepEqual(result.months[0].tenants, [row]);
  assert.throws(() => read({ tenantId: "009" }));
  assert.throws(() => read({}, { ...month, tenants: [row, row] }));
  assert.equal(read({ tenantId: "009" }, { ...month, tenants: [] }).months[0].tenants.length, 0);
});

test("API-MIL-03 미등록과 실제 0P, 미제공과 0.0% 및 정상화 이후의 마지막 소진 시각을 구분", () => {
  const zero = { ...row, tenantId: "008", allocated: "0", paidTotal: "0", exhaustionRate: null,
    status: "EXHAUSTED", exhaustedAt: "2027-01-01T02:00:00.123456+09:00" };
  const restored = { ...row, tenantId: "009", paidTotal: "0", exhaustionRate: 0, exhaustedAt: zero.exhaustedAt };
  const { tenants } = read({}, { ...month, tenants: [unassigned, zero, restored] }).months[0];
  assert.deepEqual(tenants.map(t => points(t.allocated)), ["미등록", "0P", "1,000P"]);
  assert.deepEqual(tenants.map(t => exhaustion(t.exhaustionRate)), ["—", "—", "0.0%"]);
  assert.equal(exhaustion(71.4), "71.4%");
  assert.equal(tenants[2].exhaustedAt, zero.exhaustedAt);
  for (const invalid of [{ ...zero, exhaustionRate: 0 }, { ...row, exhaustionRate: null },
    { ...row, exhaustionRate: "12" }, { ...row, exhaustionRate: 120 }])
    assert.throws(() => read({}, { ...month, tenants: [invalid] }));
});

test("API-MIL-03 총예산 미등록과 등록된 0P, 과거·미래 연도의 미배정 잔액 null 유지", () => {
  const plan = { ...month, tenants: [], paidTotal: "0", allocated: "0", potentialTotal: "0",
    planStatus: "NO_BUDGET", nationalLimit: null };
  assert.equal(points(read({}, plan, empty).annual.totalBudget), "미등록");
  assert.equal(points(read({}, { ...plan, planStatus: null }, { ...annual, totalBudget: "0", remainingBudget: "0",
    unallocatedRemaining: "0" }).annual.totalBudget), "0P");
  for (const fiscalYear of [2026, 2028]) {
    const targetMonth = fiscalYear + "-01";
    const output = read({ fromMonth: targetMonth, toMonth: targetMonth }, { ...plan, targetMonth, planStatus: null },
      { ...annual, fiscalYear, unallocatedRemaining: null });
    assert.equal(points(output.annual.unallocatedRemaining, "미제공"), "미제공");
  }
});

test("API-MIL-03 잘못된 HTTP·회계연도·금액·계획·배정 상태는 빈 예산으로 처리하지 않음", () => {
  for (const status of [201, 204, 503]) assert.throws(() => budgetOverview(query, { annual, months: [month] }, status));
  for (const patch of [{ fiscalYear: "2027" }, { fiscalYear: 2026 }, { totalBudget: 120000 },
    { registeredAt: "2027-02-29T02:00:00Z" }, { remainingBudget: null }, { expiredEarnedTotal: "-10" }])
    assert.throws(() => read({}, month, { ...annual, ...patch }));
  for (const patch of [{ allocated: null }, { nationalLimit: null }, { planStatus: "IN_PROGRESS" },
    { paidTotal: "3.5" }, { potentialTotal: 100 }, { usedTotal: "-9223372036854775809" }, { tenants: null }])
    assert.throws(() => read({}, { ...month, ...patch }));
  for (const patch of [{ allocated: undefined }, { allocated: "100" }, { status: "INVALID" },
    { allocType: "MANUAL" }, { tenantId: 7 }, { plannedAmount: "1,000" }])
    assert.throws(() => read({}, { ...month, tenants: [{ ...row, ...patch }] }));
});

test("예산 정수 문자열은 Java long 경계까지 1P 차이와 음수 사용액을 보존하고 그대로 JSON 전송", () => {
  const max = "9223372036854775807";
  const min = "-9223372036854775808";
  const result = read({}, { ...month, usedTotal: min }, { ...annual, totalBudget: max });
  assert.equal(points(result.annual.totalBudget), "9,223,372,036,854,775,807P");
  assert.equal(points(result.months[0].usedTotal), "-9,223,372,036,854,775,808P");
  assert.equal(budgetDelta(max, "9223372036854775806"), "증액 1P");
  assert.equal(budgetDelta("9007199254740992", "9007199254740993"), "감액 1P");
  assert.equal(budgetDelta("0", null), "최초 등록 0P");
  assert.equal(budgetDelta("0", "0"), "변경 없음");
  const request = upsert(max, { ...annual, totalBudget: "9223372036854775806" });
  assert.deepEqual(JSON.parse(JSON.stringify(request.body)), { fiscalYear: 2027, totalBudget: max,
    expectedTotalBudget: "9223372036854775806", changeReason: null });
  for (const value of [null, 1, "", "   ", "1.00", "-1", "1e3", "3,000", "+3", "9223372036854775808"]) {
    assert.equal(validAmount(value), false);
    assert.throws(() => adjust(value));
    assert.throws(() => upsert(value));
  }
});

test("API-MIL-04·05 BFF에서 중앙 대표만 PUT 허용, 읽은 금액은 필수이며 미등록은 명시적 null", t => {
  t.mock.method(Date, "now", () => clock);
  for (const [request, endpoint, expected, amount] of [
    [adjust("500"), "budgets", "expectedAllocated", "allocated"],
    [upsert("200000"), "annual-budgets", "expectedTotalBudget", "totalBudget"],
  ]) {
    const sendBody = patch => send(request.command, { body: { ...request.body, ...patch } });
    const spec = sendBody({});
    assert.equal(spec.method, "PUT");
    assert.equal(spec.path, "/central/mileage/" + endpoint);
    assert.equal(spec.key, undefined);
    assert.equal(spec.tenantId, undefined);
    assert.deepEqual(spec.body, request.body);
    assert.equal(sendBody({ [expected]: null }).body[expected], null);
    for (const patch of [{ [expected]: undefined }, { [expected]: 500 }, { [amount]: 50 },
      { [amount]: "-1" }, { [amount]: "1.0" }, { changeReason: 0 }, { changeReason: "가".repeat(301) }, { extra: true }])
      assert.throws(() => sendBody(patch), { status: 400 });
    for (const roleCode of ["CENTRAL_GENERAL", "TENANT_MASTER", "TENANT_GENERAL", "ROOT", "BILLING_OPERATOR", "ACCOUNT_OPERATOR"])
      assert.throws(() => send(request.command, request, { ...profile, roleCode }), { status: 403 });
  }
});

test("API-MIL-04·05 선택 사유는 공백 제거 후 300자까지 저장", () => {
  for (const submit of [reason => adjust("600", {}, reason), reason => upsert("140000", annual, reason)]) {
    assert.equal(submit(" ").body.changeReason, null);
    assert.equal(submit("  " + "가".repeat(300) + "  ").body.changeReason, "가".repeat(300));
    assert.throws(() => submit("가".repeat(301)), /300자/);
    assert.throws(() => submit("사유\0입력"));
  }
});

test("API-MIL-04 증액·감액은 증감분 대신 변경 후 전체 금액과 원래 배정액을 전송", () => {
  assert.deepEqual(adjust("01200", {}, " 증가 ").body, { tenantId: "007", allocated: "1200",
    expectedAllocated: "1000", targetMonth: "2027-01", changeReason: "증가" });
  assert.equal(adjust("500").body.allocated, "500");
  assert.throws(() => adjust("1000"), /같은 금액/);
});

test("API-MIL-04 지급 총액과 동일한 감액 및 미배정 잔액을 모두 쓰는 증액은 허용", () => {
  assert.equal(adjust("120").body.allocated, "120");
  assert.throws(() => adjust("119"), /지급 총액/);
  assert.equal(adjust("21000").body.allocated, "21000");
  assert.throws(() => adjust("21001"), /미배정/);
});

test("API-MIL-04 현재 행이 없는 신규 지자체와 사용·환불만 있는 지자체 모두 최초 배정 가능", () => {
  assert.deepEqual(adjust("20000", { tenantId: "005" }).body, { tenantId: "005", targetMonth: "2027-01",
    allocated: "20000", expectedAllocated: null, changeReason: null });
  assert.equal(adjust("0", { month: { ...month, tenants: [unassigned] } }).body.expectedAllocated, null);
  assert.equal(adjust("5", { month: { ...month, tenants: [{ ...row, allocated: "0", paidTotal: "0" }] } })
    .body.expectedAllocated, "0");
  assert.throws(() => adjust("1", { ended: true }), /운영 종료/);
  assert.throws(() => adjust("1", { tenantId: "07" }), /지자체/);
});

test("API-MIL-04 계획 전·총예산 미등록·지자체별 자동 배정 저장 중은 신규 수동 배정과 구분", () => {
  for (const planStatus of [null, "NO_BUDGET"])
    assert.throws(() => adjust("100", { month: { ...month, planStatus } }), /계획/);
  assert.throws(() => adjust("100", { annual: empty }), /총예산/);
  for (const plannedAmount of ["0", "1000"]) {
    const pending = read({}, { ...month, tenants: [{ ...unassigned, plannedAmount }] });
    assert.throws(() => adjust("100", { month: pending.months[0] }), /자동 배정/);
  }
});

test("API-MIL-04 당월 KST 경계를 넘어선 요청은 차단하고 이전 달 저장 응답은 최초 요청과 대조", t => {
  t.mock.method(Date, "now", () => clock + 1);
  assert.equal(kstMonth(clock), "2027-01");
  assert.equal(kstMonth(), "2027-02");
  const request = adjust("120");
  assert.throws(() => budgetRequest(target, "120", ""), /이번 달/);
  assert.throws(() => send(request.command, request), { status: 400 });
  assert.throws(() => adjust("120", { month: { ...month, targetMonth: "2027-02" } }), /이번 달/);
  assert.deepEqual(budgetResult(request, adjusted, 200), adjusted);
});

test("API-MIL-04 정상에서 적립 중단, 적립 중단에서 정상 재개 모두 정상 응답으로 처리", () => {
  assert.equal(budgetResult(adjust("120"), adjusted, 200).status, "EXHAUSTED");
  const resume = adjust("1000", { month: { ...month, tenants: [{ ...row, allocated: "120", status: "EXHAUSTED" }] } });
  assert.equal(budgetResult(resume, { ...adjusted, allocated: "1000", status: "NORMAL",
    unallocatedRemaining: "20000" }, 200).status, "NORMAL");
});

test("API-MIL-04 저장 응답의 대상·금액·상태가 잘못되면 완료 판정 거절", () => {
  const request = adjust("120");
  for (const patch of [{ tenantId: "008" }, { targetMonth: "2027-02" }, { allocated: "121" },
    { allocated: 120 }, { allocType: "AUTO" }, { status: "PAUSED" }, { paidTotal: "121" },
    { unallocatedRemaining: null }])
    assert.throws(() => budgetResult(request, { ...adjusted, ...patch }, 200), /저장 결과/);
  assert.throws(() => budgetResult(request, adjusted, 201), /저장 결과/);
});

test("API-MIL-04 응답 유실·동시 변경 뒤 원래 요청을 보존하고 같은 월·지자체의 현재 금액만 확인", () => {
  const request = adjust("120", {}, "재조정");
  const saved = JSON.parse(JSON.stringify(request));
  assert.equal(validBudgetRequest(saved), true);
  assert.equal(budgetMatches(request, read()), false);
  const newer = { ...month, tenants: [{ ...row, ...adjusted, exhaustionRate: 100, exhaustedAt: "2027-01-20T00:00:00Z" }] };
  const updated = read({}, newer);
  assert.equal(budgetMatches(request, updated), true);
  assert.equal(budgetMatches(request, { annual, months: [{ ...newer, targetMonth: "2027-02" }] }), false);
  assert.equal(budgetMatches(request, { annual, months: [{ ...month, tenants: [{ ...adjusted, tenantId: "008" }] }] }), false);
  assert.deepEqual(request, saved);
  assert.equal(request.body.expectedAllocated, "1000");
});

test("API-MIL-05 올해·미래 총예산 신규 등록과 0P, 기존 예산 변경의 기준값을 분리", () => {
  assert.deepEqual(upsert("0", empty).body, { fiscalYear: 2027, totalBudget: "0", expectedTotalBudget: null, changeReason: null });
  assert.equal(upsert("500", { ...annual, totalBudget: "0" }).body.expectedTotalBudget, "0");
  const next = upsert("40000", { ...empty, fiscalYear: 2028 });
  const result = { ...registered, fiscalYear: 2028, unallocatedRemaining: null, isAllocationStarted: false };
  assert.deepEqual(budgetResult(next, result, 200), result);
  assert.equal(upsert("130000").body.expectedTotalBudget, "120000");
  assert.equal(upsert("100000").body.totalBudget, "100000");
  assert.throws(() => upsert("99999"), /미배정/);
  assert.throws(() => upsert("120000"), /같은 금액/);
});

test("API-MIL-05 과거 연도·범위 밖·숫자 문자열 연도는 차단하고 새해 KST부터 연도 재검사", t => {
  const midnight = Date.parse("2028-01-01T00:00:00+09:00");
  t.mock.method(Date, "now", () => midnight);
  for (const fiscalYear of [2026, "2028", 2028.5, 3000]) assert.throws(() => upsert("40000", { ...empty, fiscalYear }));
  const request = budgetRequest({ annual: empty }, "40000", "", midnight - 1);
  assert.throws(() => budgetRequest({ annual: empty }, "40000", ""), /올해/);
  assert.throws(() => send(request.command, request), { status: 400 });
  for (const fiscalYear of ["2028", 2028.5, 3000])
    assert.throws(() => send(request.command, { body: { ...request.body, fiscalYear } }), { status: 400 });
  assert.deepEqual(budgetResult(request, registered, 200), registered);
});

test("API-MIL-05 최초 등록의 월 배정 시작 신호와 기존 총예산 변경을 구분하여 검증", () => {
  const initial = upsert("40000", empty);
  assert.equal(budgetResult(initial, registered, 200).isAllocationStarted, true);
  const changed = upsert("130000");
  const response = { ...registered, totalBudget: "130000", isAllocationStarted: false, changeType: "CHANGE" };
  assert.equal(budgetResult(changed, response, 200).changeType, "CHANGE");
  for (const patch of [{ changeType: "REGISTER" }, { fiscalYear: 2026 }, { totalBudget: "129999" },
    { remainingBudget: null }, { unallocatedRemaining: 0 }, { isAllocationStarted: "false" }, { isAllocationStarted: true }])
    assert.throws(() => budgetResult(changed, { ...response, ...patch }, 200));
  assert.throws(() => budgetResult(initial, registered, 204));
});

test("API-MIL-05 총예산 재조회 결과와 입력액을 같은 회계연도에서만 대조하고 최초 기대값 유지", () => {
  const request = upsert("130000");
  const before = structuredClone(request);
  assert.equal(budgetMatches(request, read()), false);
  assert.equal(budgetMatches(request, read({}, month, { ...annual, totalBudget: "130000" })), true);
  assert.equal(budgetMatches(request, { annual: { ...annual, fiscalYear: 2028, totalBudget: "130000" }, months: [] }), false);
  assert.deepEqual(request, before);
  assert.equal(validBudgetRequest({ ...request, body: { ...request.body, expectedTotalBudget: undefined } }), false);
  assert.equal(validBudgetRequest({ ...request, body: { ...request.body, allocated: "500" } }), false);
});

const overviewWith = unallocatedRemaining => checkedMileage("mileageBudgets", { query }, {
  httpStatus: 200, data: { annual: { ...annual, unallocatedRemaining }, months: [month] },
}).data;
const resultWith = (request, saved, unallocatedRemaining) => checkedMileage(request.command, request, {
  httpStatus: 200, data: { ...saved, unallocatedRemaining },
}).data;
const changed = { ...registered, totalBudget: "130000", changeType: "CHANGE", isAllocationStarted: false };

test("API-MIL-03 BFF가 음수 미배정 잔액과 환불 차감을 함께 전달하고 전국·지자체 집계를 유지", () => {
  for (const [balance, label] of [
    ["1200000", "1,200,000P"], ["0", "0P"], ["-1", "-1P"], ["-200000", "-200,000P"],
    ["-9007199254740993", "-9,007,199,254,740,993P"], ["-9223372036854775808", "-9,223,372,036,854,775,808P"],
    [null, "미제공"],
  ]) {
    const result = JSON.parse(JSON.stringify(overviewWith(balance)));
    assert.equal(result.annual.unallocatedRemaining, balance);
    assert.equal(points(result.annual.unallocatedRemaining, "미제공"), label);
    assert.deepEqual(result.months, [month]);
    assert.equal(points(result.months[0].tenants[0].usedTotal), "-90P");
  }
});

test("API-MIL-04·05 저장 응답의 음수 미배정 잔액을 보존하고 지자체 조정의 null은 거절", () => {
  for (const balance of ["-1", "-200000", "-9223372036854775808", "0", "1200000"]) {
    assert.equal(resultWith(adjust("120"), adjusted, balance).unallocatedRemaining, balance);
    assert.equal(resultWith(upsert("130000"), changed, balance).unallocatedRemaining, balance);
  }
  assert.equal(resultWith(upsert("130000"), changed, null).unallocatedRemaining, null);
  assert.throws(() => resultWith(adjust("120"), adjusted, null), { status: 502 });
});

test("API-MIL-03~05 미배정 잔액의 잘못된 부호·자료형·소수와 long 범위 이탈은 거절", () => {
  for (const invalid of [undefined, -1, 1, true, [], {}, "", " ", "0.0", "-1.5", "n", "1e3", "01", "-01",
    "-0", "-", "--1", "+1", "- 1", " 1", "-1 ", "1,000", "9223372036854775808", "-9223372036854775809"]) {
    const malformed = { status: 502, code: "ADMIN_RESPONSE" };
    assert.throws(() => overviewWith(invalid), malformed);
    assert.throws(() => resultWith(adjust("120"), adjusted, invalid), malformed);
    assert.throws(() => resultWith(upsert("130000"), changed, invalid), malformed);
  }
  assert.throws(() => read({}, month, { ...empty, unallocatedRemaining: "-1" }));
});

test("API-MIL-03~05 음수 입력값·동시 변경 기준·지급액은 계속 거절", t => {
  t.mock.method(Date, "now", () => clock);
  for (const [request, fields] of [
    [adjust("120"), ["allocated", "expectedAllocated"]],
    [upsert("130000"), ["totalBudget", "expectedTotalBudget"]],
  ]) {
    for (const field of fields) {
      const invalid = { ...request, body: { ...request.body, [field]: "-1" } };
      assert.equal(validBudgetRequest(invalid), false);
      assert.throws(() => send(invalid.command, invalid), { status: 400 });
    }
  }
  for (const field of ["totalBudget", "remainingBudget", "expiredEarnedTotal"])
    assert.throws(() => read({}, month, { ...annual, [field]: "-1" }));
  for (const field of ["allocated", "paidTotal", "potentialTotal", "nationalLimit"])
    assert.throws(() => read({}, { ...month, [field]: "-1" }));
  for (const field of ["allocated", "paidTotal", "potentialTotal", "plannedAmount"])
    assert.throws(() => read({}, { ...month, tenants: [{ ...row, [field]: "-1" }] }));
  assert.throws(() => resultWith(adjust("120"), { ...adjusted, paidTotal: "-1" }, "-1"), { status: 502 });
  assert.throws(() => resultWith(upsert("130000"), { ...changed, remainingBudget: "-1" }, "-1"), { status: 502 });
});

test("API-MIL-04 미배정 부족분을 모두 해소하는 배정 감액만 허용하고 기지급액 하한 유지", () => {
  const shortage = { annual: { ...annual, unallocatedRemaining: "-200" } };
  assert.throws(() => adjust("1001", shortage), /미배정/);
  assert.throws(() => adjust("801", shortage), /배정 예산을 감액/);
  assert.equal(adjust("800", shortage).body.expectedAllocated, "1000");
  assert.equal(adjust("120", shortage).body.allocated, "120");
  assert.throws(() => adjust("119", shortage), /지급 총액/);
});

test("API-MIL-05 미배정 잔액이 음수일 때 부족분 이상 총예산 증액으로 복구 가능", () => {
  const shortage = { ...annual, unallocatedRemaining: "-200000" };
  assert.throws(() => upsert("119999", shortage), /미배정/);
  assert.throws(() => upsert("319999", shortage), /총예산을 증액/);
  assert.equal(upsert("320000", shortage).body.expectedTotalBudget, annual.totalBudget);
  assert.equal(upsert("320001", shortage).body.totalBudget, "320001");
});

test("API-MIL-03 정상·부족·회복 재조회에 따라 경고를 변경하고 숫자 0P와 미제공을 구분", () => {
  const balances = ["1200000", "-200000", "-1", "0", "200000", null];
  const states = balances.map(balance => isDeficit(overviewWith(balance).annual.unallocatedRemaining));
  assert.deepEqual(states, [false, true, true, false, false, false]);
});

test("API-MIL-04 충돌 후 재검토 시 이전 요청을 보존하고 최신 배정액·지급액·미배정 잔액을 적용", () => {
  const request = adjust("1400", {}, "추가 배정");
  const original = structuredClone(request);
  const current = { ...row, allocated: "1300", paidTotal: "390", exhaustionRate: 30, allocType: "ADJUSTED" };
  const overview = read({ tenantId: "007" }, { ...month, tenants: [current] }, { ...annual, unallocatedRemaining: "100" });
  const latest = latestBudgetTarget(request, overview);
  assert.equal(budgetMatches(request, overview), false);
  assert.throws(() => budgetRequest(latest, "389", "", clock), /지급 총액/);
  assert.throws(() => budgetRequest(latest, "1401", "", clock), /미배정/);
  const next = budgetRequest(latest, request.body.allocated, request.body.changeReason, clock);
  assert.deepEqual(next.body, { ...original.body, expectedAllocated: "1300" });
  assert.equal(budgetDelta(next.body.allocated, next.body.expectedAllocated), "증액 100P");
  assert.deepEqual(request, original);
});

test("API-MIL-05 총예산 재검토 시 새로운 요청에만 최신 총예산을 적용하고 사유와 원래 요청 보존", () => {
  const request = upsert("130000", annual, "하반기 증액");
  const original = structuredClone(request);
  const overview = read({}, month, { ...annual, totalBudget: "125000" });
  const latest = latestBudgetTarget(request, overview);
  const next = budgetRequest(latest, request.body.totalBudget, request.body.changeReason, clock);
  assert.deepEqual(next.body, { ...original.body, expectedTotalBudget: "125000" });
  assert.equal(budgetDelta(next.body.totalBudget, next.body.expectedTotalBudget), "증액 5,000P");
  assert.deepEqual(request, original);
});

test("API-MIL-04~05 재조회 연도·월·지자체 불일치와 기존 배정 행 누락은 재검토와 금액 일치 판정에서 제외", () => {
  const request = adjust("1400");
  const same = { ...month, tenants: [{ ...row, allocated: "1400" }] };
  const otherYear = { annual: { ...annual, fiscalYear: 2028, totalBudget: "130000" }, months: [same] };
  for (const [sent, overview] of [
    [upsert("130000"), otherYear],
    [request, otherYear],
    [request, { annual, months: [{ ...same, targetMonth: "2027-02" }] }],
    [request, read({}, { ...month, tenants: [{ ...same.tenants[0], tenantId: "008" }] })],
    [request, read({ tenantId: "007" }, { ...month, tenants: [] })],
  ]) {
    assert.equal(latestBudgetTarget(sent, overview), undefined);
    assert.equal(budgetMatches(sent, overview), false);
  }
});

test("API-MIL-04 최초 배정의 빈 조회는 허용하고 자동 배정 저장 중인 행은 표시하되 재제출 차단", () => {
  const filter = { tenantId: "009" };
  const request = adjust("500", filter);
  const vacant = read(filter, { ...month, tenants: [] });
  const latest = latestBudgetTarget(request, vacant);
  assert.deepEqual(budgetRequest(latest, "500", "", clock), request);
  assert.equal(budgetMatches(request, vacant), false);
  assert.equal(latestBudgetTarget(request, read()), undefined);
  const pending = read(filter, { ...month, tenants: [{ ...unassigned, ...filter, plannedAmount: "0" }] });
  const waiting = latestBudgetTarget(request, pending);
  assert.deepEqual(waiting, { annual, month: pending.months[0], ...filter });
  assert.throws(() => budgetRequest(waiting, "500", "", clock), /자동 배정/);
});
