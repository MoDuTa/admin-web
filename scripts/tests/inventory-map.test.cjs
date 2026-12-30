/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { inventoryMap, stockMatches } = require("../../src/lib/admin/inventory-map.ts");
const { collectStations, validInventoryRow, validStation, hasCoordinates } = require("../../src/lib/admin/stations.ts");

const time = "2026-12-28T00:30:00Z";
function site(id, status, availableCount = null, operation = "OPERATING") {
  return {
    stationId: "007-019b4a42-4000-7000-8000-" + String(id).padStart(12, "0"),
    stationName: "테스트 대여소 " + id, latitude: 37.5, longitude: 127, status: operation,
    inventory: { status, availableCount, stockChangedAt: status === "CURRENT" ? time : null,
      appliedAt: status === "CLOSED" || status === "READ_FAILED" ? null : time },
  };
}
const stock = site(1, "CURRENT", 21);
const empty = site(2, "CURRENT", 0);
const initial = site(3, "INITIAL", 0, "WAIT_INSTALL");
const paused = site(4, "CURRENT", 4, "PAUSED");
const delayed = site(5, "DELAYED");
const failed = site(6, "READ_FAILED");
const closed = site(7, "CLOSED", null, "CLOSED");
const rows = [stock, empty, initial, paused, delayed, failed, closed];

test("등록 시점과 현재 재고는 합산하고 설치 대기·중지·폐쇄 마커는 비운영으로 구분", () => {
  for (const row of rows) {
    assert.ok(validInventoryRow(row, "007"));
    assert.ok(validStation(row, "007"));
  }
  const { points, ...counts } = inventoryMap(rows);
  assert.deepEqual(counts, { known: 4, empty: 2, unknown: 3, total: 25 });
  assert.deepEqual(points.map(p => [p.tone, p.count]), [
    ["stock", 21], ["empty", 0], ["inactive", 0], ["inactive", 4],
    ["unknown", null], ["unknown", null], ["inactive", null],
  ]);
  assert.equal(inventoryMap([empty, initial]).total, 0);
  assert.equal(inventoryMap([failed, delayed, closed]).total, null);
  assert.deepEqual(inventoryMap([]), { points: [], known: 0, empty: 0, unknown: 0, total: null });
});

test("재고 필터가 지연·실패·집계 제외를 0대로 분류하지 않고 상세 상태도 구분", () => {
  const filter = value => rows.filter(row => stockMatches(row, value));
  assert.deepEqual(filter(""), rows);
  assert.deepEqual(filter("stock"), [stock, paused]);
  assert.deepEqual(filter("empty"), [empty, initial]);
  assert.deepEqual(filter("unknown"), [delayed, failed, closed]);
  assert.deepEqual(filter("CURRENT"), [stock, empty, paused]);
  for (const row of [initial, delayed, failed, closed]) assert.deepEqual(filter(row.inventory.status), [row]);
});

test("지도에는 표시용 필드만 전달하며 재고가 거치대 수를 초과해도 실제 수량을 유지", () => {
  const row = { ...stock, address: "테스트 주소", rackCount: 10, metadata: { internal: true } };
  const { points } = inventoryMap([row]);
  assert.deepEqual(points, [{ id: row.stationId, latitude: row.latitude, longitude: row.longitude, tone: "stock", count: 21 }]);
});

test("유효하지 않은 좌표만 지도에서 제외하고 같은 관할의 유효 재고는 표와 합계에 유지", () => {
  for (const bad of [{ latitude: null }, { latitude: "37.5" }, { latitude: -91 }, { latitude: NaN },
    { longitude: undefined }, { longitude: 181 }, { longitude: Infinity }, { longitude: [127] }]) {
    const row = { ...stock, ...bad };
    assert.equal(hasCoordinates(row), false);
    assert.equal(validStation(row, "007"), false);
    assert.equal(validInventoryRow(row, "007"), true);
    const result = inventoryMap([row, empty]);
    assert.equal(result.known, 2);
    assert.equal(result.total, 21);
    assert.deepEqual(result.points.map(p => p.id), [empty.stationId]);
  }
});

test("좌표 오류와 관계없이 다른 관할·잘못된 식별자·운영 상태·재고 응답은 수신 단계에서 거절", () => {
  for (const latitude of [null, 37.5]) {
    assert.equal(validInventoryRow({ ...stock, latitude }, "008"), false);
    assert.equal(validInventoryRow({ ...stock, latitude }, null), false);
    for (const invalid of [{ stationId: "007-1" }, { stationName: [] }, { status: ["OPERATING"] },
      { status: "CLOSED" }, { inventory: null }, { inventory: closed.inventory },
      site(1, "CURRENT", "0"), site(1, "CURRENT", -1), site(1, "CURRENT", 0.1), site(1, "INITIAL", 1),
      site(1, "DELAYED", 0), site(1, "READ_FAILED", 0), site(1, "CLOSED", 0, "CLOSED")]) {
      const row = { ...stock, ...invalid, latitude };
      assert.equal(validInventoryRow(row, "007"), false);
      assert.equal(validStation(row, "007"), false);
    }
  }
});

test("지도 설정은 요청마다 공개 식별자만 읽고 미설정·공백을 null로 반환하며 캐시하지 않음", async () => {
  const previous = process.env;
  try {
    process.env = { OTHER_SETTING: "unrelated" };
    const { GET, dynamic } = require("../../src/app/internal/map-config/route.ts");
    assert.equal(dynamic, "force-dynamic");
    for (const value of [undefined, "  ", " public-test ", "changed-test"]) {
      if (value !== undefined) process.env.NEXT_PUBLIC_NAVER_MAP_CLIENT_ID = value;
      const response = await GET();
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual(await response.json(), { clientId: value?.trim() || null });
    }
  } finally {
    process.env = previous;
  }
});

test("후속 커서 실패 시 화면 갱신을 기다리던 마지막 정상 페이지와 최신 중복 지점도 유지", async () => {
  const updated = { ...stock, stationName: "수정한 지점" };
  const shown = [];
  await assert.rejects(collectStations(async cursor => {
    if (cursor === "third") throw new Error("조회 중단");
    return { httpStatus: 200, data: cursor ? [updated, empty] : [stock],
      page: { size: 100, nextCursor: cursor ? "third" : "second" } };
  }, row => validInventoryRow(row, "007"), new AbortController().signal, rows => shown.push(rows)), /조회 중단/);
  assert.deepEqual(shown.at(-1), [updated, empty]);
});

test("지도 선택 지점의 목록 정보만 비교하고 중복 응답·상세 전용 필드로 재조회하지 않음", () => {
  const { stationSnapshot } = require("../../src/lib/admin/inventory-map.ts");
  const baseline = stationSnapshot(stock);
  const { availableCount, ...rest } = stock.inventory;
  assert.equal(stationSnapshot({ ...stock, inventory: { ...rest, availableCount }, rackCount: 33 }), baseline);
  for (const change of [{ stationName: "이름 변경" }, { status: "PAUSED" }, { latitude: null },
    { longitude: stock.longitude + 0.1 }, { inventory: empty.inventory }, { inventory: delayed.inventory },
    { inventory: { ...stock.inventory, appliedAt: "2026-12-29T11:00:00Z" } }])
    assert.notEqual(stationSnapshot({ ...stock, ...change }), baseline);
});
