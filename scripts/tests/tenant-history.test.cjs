/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { tenantHistoryRow } = require("../../src/lib/admin/tenant-history.ts");

const first = "2027-01-01T00:01:32.123456+09:00";
const next = "2027-01-02T11:02:35+09:00";
const createdAt = "2026-12-31T14:58:00+00:00";
const row = {
  historyId: 31, createdAt, actorRole: "CENTRAL_MASTER", changeNo: 7, reservationNo: 7,
  documentNo: "교통과-27", receivedOn: "2026-12-31", reason: "시설 점검",
};
const parse = data => tenantHistoryRow({ ...row, ...data }, "007");

for (const [targetStatus, name] of [["PAUSED", "운영 중지"], ["ENDED", "운영 종료"]]) {
  const old = { targetStatus, effectiveAt: first };
  const updated = { targetStatus, effectiveAt: next };

  test(name + " 예정 등록은 처리 시각과 적용 예정 시각을 구분한다", () => {
    const item = parse({ operationType: "SCHEDULE", beforeValue: null, afterValue: old });
    assert.equal(item.title, name + " 예정 등록");
    assert.equal(item.before, undefined);
    assert.equal(item.after.targetStatus, targetStatus);
    assert.equal(item.after.effectiveAt, first);
    for (const [field, value] of Object.entries(row)) assert.equal(item[field], value);
  });

  test(name + " 예정 교체는 전후 적용 시각과 새 예약 번호를 표시하고 이전 번호를 만들지 않는다", () => {
    const item = parse({ operationType: "REPLACE", beforeValue: old, afterValue: updated,
      historyId: 36, reservationNo: 10, changeNo: 10 });
    assert.equal(item.title, name + " 예정 교체");
    assert.equal(item.before.effectiveAt, first);
    assert.equal(item.after.effectiveAt, next);
    assert.equal(item.before.reservationNo, undefined);
    assert.equal(item.reservationNo, 10);
    assert.equal(item.changeNo, 10);
  });

  test(name + " 예정 취소 이력은 취소된 예약의 종류와 원래 적용 시각을 유지한다", () => {
    const item = parse({ operationType: "CANCEL", beforeValue: old, afterValue: null, changeNo: 12 });
    assert.equal(item.title, name + " 예정 취소");
    assert.equal(item.before.effectiveAt, first);
    assert.equal(item.after, undefined);
    assert.equal(item.reservationNo, 7);
    assert.equal(item.changeNo, 12);
  });

  test(name + " 적용은 서버 상태 전환과 시스템 처리 시각을 표시하고 적용 시각을 추정하지 않는다", () => {
    const item = parse({ operationType: "APPLY", actorRole: "SYSTEM", changeNo: 8,
      beforeValue: { operationStatus: "ACTIVE" }, afterValue: { operationStatus: targetStatus, statusActorRole: "CENTRAL_MASTER" } });
    assert.equal(item.title, name + " 적용");
    assert.equal(item.before.operationStatus, "ACTIVE");
    assert.equal(item.after.operationStatus, targetStatus);
    assert.equal(item.after.effectiveAt, undefined);
    assert.equal(item.actorRole, "SYSTEM");
    assert.equal(item.createdAt, createdAt);
  });
}

test("등록 응답 유실 후 다른 관리자의 교체·취소 이력은 최신 상세 없이 원래 예약과 비교한다", () => {
  const old = { targetStatus: "PAUSED", effectiveAt: first };
  const updated = { targetStatus: "PAUSED", effectiveAt: next };
  const request = parse({ operationType: "SCHEDULE", actorRole: "TENANT_MASTER", afterValue: old });
  const replacement = parse({ operationType: "REPLACE", historyId: 32, reservationNo: 8, changeNo: 8,
    beforeValue: old, afterValue: updated });
  const cancellation = parse({ operationType: "CANCEL", historyId: 33, reservationNo: 8, changeNo: 9, beforeValue: updated });
  assert.equal(request.actorRole, "TENANT_MASTER");
  assert.equal(replacement.actorRole, "CENTRAL_MASTER");
  assert.equal(request.after.effectiveAt, replacement.before.effectiveAt);
  assert.notEqual(request.reservationNo, replacement.reservationNo);
  assert.equal(replacement.reservationNo, cancellation.reservationNo);
  assert.equal(replacement.after.effectiveAt, cancellation.before.effectiveAt);
  assert.equal(request.after.effectiveAt, first);
});

test("이전·이후 요약 일부가 없거나 잘못돼도 유효한 항목을 독립적으로 보존한다", () => {
  const old = { targetStatus: "ENDED", effectiveAt: first };
  const incomplete = parse({ operationType: "REPLACE", beforeValue: old, afterValue: { effectiveAt: next } });
  assert.equal(incomplete.before.targetStatus, "ENDED");
  assert.equal(incomplete.after.effectiveAt, next);
  assert.equal(incomplete.after.targetStatus, undefined);
  for (const missing of [undefined, null, [], 42, "문자열"]) {
    assert.equal(parse({ operationType: "REPLACE", beforeValue: missing, afterValue: old }).after.effectiveAt, first);
    assert.equal(parse({ operationType: "REPLACE", beforeValue: old, afterValue: missing }).before.effectiveAt, first);
  }
  const malformed = parse({ operationType: "SCHEDULE", afterValue: { targetStatus: "PAUSED", effectiveAt: "2027-02-29T18:00:00Z" },
    changeNo: -1, reservationNo: "7", receivedOn: "2026-11-31", documentNo: {}, createdAt: "잘못된 시각" });
  assert.equal(malformed.title, "운영 중지 예정 등록");
  assert.equal(malformed.after.effectiveAt, undefined);
  for (const field of ["changeNo", "reservationNo", "receivedOn", "documentNo", "createdAt"]) assert.equal(malformed[field], undefined);
  assert.equal(parse({ operationType: "APPLY", afterValue: old }).title, "상태 적용");
});

test("지자체를 벗어난 행과 비정상 행만 제외하고 기존 등록·요청·대표 발급 이력을 유지한다", () => {
  const items = [null, [], {}, { ...row, operationType: "SCHEDULE", tenantId: "008" },
    { ...row, operationType: "REGISTER", tenantId: "007" },
    { ...row, operationType: "ACCEPT", historyId: 32 },
    { ...row, operationType: "ISSUE", historyId: 33, afterValue: { result: "REJECTED" } }]
    .map(item => tenantHistoryRow(item, "007")).filter(Boolean);
  assert.deepEqual(items.map(item => item.title), ["지자체 등록", "요청 수락", "계정 발급"]);
  assert.equal(items[2].result, "REJECTED");
  assert.equal(parse({ operationType: "__proto__" }).title, "기타 변경");
});
