/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { mapIndex } = require("../../src/lib/map-grid.ts");

const point = (id, latitude, longitude) => ({ id: String(id), latitude, longitude, tone: "stock", count: 2 });
const project = (scale, dx = 0, dy = 0) => p => ({ x: p.longitude * scale + dx, y: -p.latitude * scale + dy });

test("조회된 좌표로만 초기 범위를 정하고 화면 경계를 포함한 지점만 투영", () => {
  const rows = [point(1, 36.5, 127.2), point(2, 36.3, 127.3), point(3, 36.2, 127.4),
    point(4, 36.4, 127.5), point(5, 36.4, 127.1), point(6, 36.6, 127.2)];
  const index = mapIndex(rows);
  assert.deepEqual(index.extent, { south: 36.2, north: 36.6, west: 127.1, east: 127.5 });
  assert.deepEqual(rows.map(p => p.id), ["1", "2", "3", "4", "5", "6"]);
  const projected = [];
  const groups = index.visible({ south: 36.3, north: 36.5, west: 127.2, east: 127.3 }, p => {
    projected.push(p.id);
    return project(1000)(p);
  });
  assert.deepEqual(projected, ["2", "1"]);
  assert.deepEqual(groups, [[rows[1]], [rows[0]]]);
  assert.deepEqual(index.visible({ south: 37, north: 38, west: 127, east: 128 }, () => assert.fail()), []);
});

test("확대하면 인접 지점이 분리되고 동일 좌표는 개별 선택 순서를 유지하며 축소하면 다시 병합", () => {
  const a = point("a", 37, 127), b = point("b", 37, 127.01), c = point("c", 37, 127);
  const { extent, visible } = mapIndex([a, b, c]);
  assert.deepEqual(visible(extent, project(1000)), [[a, b, c]]);
  assert.deepEqual(visible(extent, project(10000)), [[a, c], [b]]);
  assert.deepEqual(visible(extent, project(1000)), [[a, b, c]]);
});

test("격자 경계에서 겹침을 막고 이동 전후 여러 후보에 걸친 지점은 같은 대표에 배정", () => {
  const a = point("a", 0, 80), b = point("b", 0, 0), c = point("c", 0, 40), d = point("d", 1, 81);
  const { extent, visible } = mapIndex([a, b, c, d]);
  for (const offset of [-81, -53, -29, 0, 24, 51]) {
    assert.deepEqual(visible(extent, project(1, offset, offset)), [[a, c, d], [b]]);
  }
});

test("25,000개 지점의 마커 수는 화면 면적에 따라 제한되고 확대하면 보이는 지점만 투영", () => {
  const rows = Array.from({ length: 25000 }, (_, i) => point(i, 37 + Math.floor(i / 250) / 1000, 127 + i % 250 / 1000));
  const { extent, visible } = mapIndex(rows);
  const groups = visible(extent, project(4000));
  assert.ok(groups.length <= Math.ceil(1000 / 52) * Math.ceil(400 / 52));
  assert.equal(groups.flat().length, rows.length);
  assert.equal(new Set(groups.flat()).size, rows.length);
  let projected = 0;
  const zoomed = visible({ south: 37, north: 37.004, west: 127, east: 127.009 }, p => {
    projected++;
    return project(100000)(p);
  });
  assert.equal(projected, 50);
  assert.equal(zoomed.length, 50);
});

test("묶음의 실제 동작과 접근성 이름이 동일 좌표·최대 확대에서는 다음 지점 선택으로 전환", () => {
  const { canExpand } = require("../../src/lib/naver-map.ts");
  const a = point("a", 37, 127), b = point("b", 37, 127), c = point("c", 37, 127.0001);
  assert.equal(canExpand([a], 14), false);
  assert.equal(canExpand([a, b], 14), false);
  assert.equal(canExpand([a, b, c], 20), true);
  assert.equal(canExpand([a, b, c], 21), false);
});
