/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { roles } = require("../../src/lib/admin/access.ts");
const { requestFor } = require("../../src/lib/admin/commands.ts");
const { limits, reviewRule, ruleCheck, ruleCommands, ruleDraft, validRules, validRuleSave } =
  require("../../src/lib/admin/mileage-rules.ts");

const base = { ruleId: "01900000-0000-7000-8000-000000000001", minPayout: 10, maxPayout: 300,
  rideLimit: 300, dailyLimit: 600, monthlyLimit: 6000, changeReason: null, effectiveAt: "2026-12-01T00:00:00+09:00" };
const initial = ruleDraft(base);
const draft = { ...initial, maxPayout: "200", changeReason: "  기준 조정  " };
const body = reviewRule(draft, base).body;
const saved = { ...base, ruleId: "0193d4e7-1da0-7fa4-a501-f4c7b1632002",
  effectiveAt: "2026-12-19T10:00:00.123456+09:00", maxPayout: 200, changeReason: "기준 조정" };
const page = { size: 20, nextCursor: null };
const request = (command, input, roleCode = "CENTRAL_MASTER", sessionType = "NORMAL") =>
  requestFor(ruleCommands[command], { roleCode, sessionType, tenantId: null }, input);
const read = query => request("mileageRules", { query });
const write = fields => request("mileageRulesSave", { body: { ...body, ...fields } });

test("MIL-01 중앙 두 역할만 조회하고 MIL-02 중앙 대표만 변경하며 제한 세션은 차단", () => {
  for (const role of Object.keys(roles)) {
    for (const session of ["NORMAL", "FIRST_CHANGE_RESTRICTED", "READY_CHECK_PENDING"]) {
      const get = () => request("mileageRules", {}, role, session);
      const put = () => request("mileageRulesSave", { body }, role, session);
      if (session === "NORMAL" && ["CENTRAL_MASTER", "CENTRAL_GENERAL"].includes(role)) {
        assert.equal(get().method, "GET");
        assert.equal(get().path, "/central/mileage/rules");
      } else assert.throws(get, { status: 403 });
      if (session === "NORMAL" && role === "CENTRAL_MASTER") {
        assert.equal(put().method, "PUT");
        assert.equal(put().path, "/central/mileage/rules");
        assert.equal(put().key, undefined);
      } else assert.throws(put, { status: 403 });
    }
  }
});

test("MIL-01 이력은 현재 기준을 첫 줄에 포함하고 size 생략 시 20건, 최대 50건", () => {
  const data = { current: saved, history: [saved, base] };
  assert.ok(validRules(data, page));
  for (const size of [20, 50]) {
    assert.equal(read({ size }).path, "/central/mileage/rules?size=" + size);
    assert.ok(validRules(data, { size, nextCursor: null }, { size }));
  }
  for (const size of [0, 51, -1, 1.1, "20", null, false])
    assert.throws(() => read({ size }), { status: 400 });
  assert.equal(validRules(data, { ...page, size: 10 }), false);
  assert.equal(validRules(data, { ...page, size: 1 }, { size: 1 }), false);
});

test("MIL-01 커서는 불투명 문자열로 유지하고 다음 페이지에는 현재 기준을 다시 넣지 않음", () => {
  const nextCursor = "opaque+/=";
  const query = { size: 1, cursor: nextCursor };
  const first = { current: saved, history: [saved] };
  const second = { current: saved, history: [base] };
  assert.ok(validRules(first, { size: 1, nextCursor }, { size: 1 }));
  assert.equal(read(query).path, "/central/mileage/rules?size=1&cursor=opaque%2B%2F%3D");
  assert.ok(validRules(second, { size: 1, nextCursor: null }, query));
  assert.equal(validRules(second, { size: 1, nextCursor }, query), false);
  assert.equal(validRules(first, { size: 1, nextCursor: null }, query), false);
  assert.ok(validRules({ ...first, history: [] }, page));
  for (const cursor of ["", "  ", true, 1]) assert.throws(() => read({ cursor }), { status: 400 });
});

test("MIL-01 현재 기준 누락, 중복·불일치 이력, 잘못된 적용 시각 및 페이지 응답을 거절", () => {
  const data = { current: saved, history: [saved] };
  for (const history of [null, [saved, saved], [base], [{ ...saved, minPayout: 1 }],
    [{ ...saved, changeReason: "다른 사유" }], [saved, { ...base, effectiveAt: "2027-02-29T01:00:00Z" }],
    [saved, { ...base, monthlyLimit: "6000" }]]) {
    assert.equal(validRules({ ...data, history }, page), false);
  }
  assert.equal(validRules({ history: [saved] }, page), false);
  for (const broken of [undefined, {}, { ...page, nextCursor: 123 }, { ...page, nextCursor: " " }])
    assert.equal(validRules(data, broken), false);
});

test("MIL-02 입력 중 1P부터 Java int 최댓값까지 동일 금액 경계 허용", () => {
  for (const value of [1, 2147483647]) {
    const fields = Object.fromEntries(limits.map(name => [name, String(value)]));
    const { body } = reviewRule({ ...initial, ...fields }, base);
    assert.equal(write(body).body.minPayout, value);
    assert.ok(limits.every(name => body[name] === value));
  }
});

test("MIL-02 누락·공백·소수·음수·범위 초과 및 숫자 아닌 전송값을 거절", () => {
  for (const name of limits) {
    for (const value of ["", " 10", "10 ", "-5", "1.0", "1e1", "0", "2147483648", 11, null, undefined]) {
      const review = reviewRule({ ...draft, [name]: value }, base);
      assert.ok(review.errors[name]);
      assert.equal(review.body, undefined);
    }
    for (const value of ["10", 1.5, -1, 0, 2147483648, true, null, undefined])
      assert.throws(() => write({ [name]: value }), { status: 400 });
  }
});

test("MIL-02 최소·최대·1회·하루·한 달 한도의 역전 네 가지를 입력과 전송 모두 차단", () => {
  for (const [key, value] of [["maxPayout", 9], ["rideLimit", 199], ["dailyLimit", 299], ["monthlyLimit", 599]]) {
    const review = reviewRule({ ...draft, [key]: String(value) }, base);
    assert.ok(review.errors[key]);
    assert.equal(review.body, undefined);
    assert.throws(() => write({ [key]: value }), { status: 400 });
  }
});

test("MIL-02 사유 선택, 300자와 UTF-16 경계, 공백 제거 후 저장 결과 대조", () => {
  assert.equal(body.changeReason, "기준 조정");
  for (const changeReason of [null, undefined, "", "  "]) {
    const input = write({ changeReason }).body;
    assert.ok(validRuleSave({ ...saved, changeReason: null }, input));
  }
  for (const value of ["가".repeat(300), "🚲".repeat(150)]) {
    assert.equal(reviewRule({ ...draft, changeReason: value }, base).body.changeReason, value);
    assert.ok(write({ changeReason: value }));
    assert.equal(reviewRule({ ...draft, changeReason: value + "가" }, base).body, undefined);
    assert.throws(() => write({ changeReason: value + "가" }), { status: 400 });
  }
  for (const changeReason of [7, {}, "이유\0"]) assert.throws(() => write({ changeReason }), { status: 400 });
});

test("MIL-02 사유만 바뀌거나 수치가 같은 경우 새 이력 생성 방지", () => {
  for (const fields of [{}, { minPayout: "0010" }, { changeReason: "메모" }]) {
    const review = reviewRule({ ...initial, ...fields }, base);
    assert.ok(review.unchanged);
    assert.equal(review.body, undefined);
  }
});

test("MIL-02 최초 비교 기준 번호를 전달하고 신규 기준 번호와 수치·사유가 일치할 때만 인정", () => {
  assert.deepEqual(write({}).body, { minPayout: 10, maxPayout: 200, rideLimit: 300, dailyLimit: 600,
    monthlyLimit: 6000, changeReason: "기준 조정", expectedRuleId: base.ruleId });
  assert.ok(validRuleSave(saved, body));
  for (const field of [{ ruleId: base.ruleId }, { ruleId: "wrong" }, { changeReason: null }, { effectiveAt: "today" },
    ...limits.map(key => ({ [key]: saved[key] + 1 }))]) assert.equal(validRuleSave({ ...saved, ...field }, body), false);
  for (const expectedRuleId of [null, "", 1, "wrong"]) assert.throws(() => write({ expectedRuleId }), { status: 400 });
  assert.throws(() => write({ effectiveAt: base.effectiveAt }), { status: 400 });
});

test("MIL_RULE_CHANGED 재조회 전에는 제출 차단, 재검토 시에만 최신 번호로 새 본문 생성", () => {
  assert.equal(reviewRule(draft).body, undefined);
  const latest = { ...saved, maxPayout: 250 };
  const next = reviewRule(draft, latest).body;
  assert.equal(body.expectedRuleId, base.ruleId);
  assert.equal(next.expectedRuleId, latest.ruleId);
  assert.equal(next.maxPayout, body.maxPayout);
  assert.equal(next.changeReason, body.changeReason);
  assert.equal(reviewRule(draft, saved).body, undefined);
});

test("MIL-02 미확인 기록에는 제출 전 기준 번호와 다섯 금액만 남겨 재진입 시 대조", () => {
  const check = ruleCheck(body);
  assert.deepEqual(Object.keys(check).sort(), [...limits, "expectedRuleId"].sort());
  assert.deepEqual(ruleCheck(JSON.parse(JSON.stringify(check))), check);
  assert.equal(ruleCheck({ ...check, expectedRuleId: "" }), undefined);
  assert.equal(ruleCheck({ ...check, maxPayout: 999 }), undefined);
});
