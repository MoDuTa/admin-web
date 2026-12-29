/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  simulatorCommands, searchError, isReadiness, isTransactions, isAction,
  matchesTransactions, matchesFilters, resetLookup,
} = require("../../src/lib/admin/simulator.ts");
const { requestFor } = require("../../src/lib/admin/commands.ts");
const root = { roleCode: "ROOT", sessionType: "NORMAL", tenantId: null };

test("P-18 시뮬레이터는 ROOT 일반 세션의 조회 요청만 허용", () => {
  assert.equal(Object.keys(simulatorCommands).length, 5);
  for (const command of Object.values(simulatorCommands)) {
    assert.equal(command.method, "GET");
    for (const roleCode of ["TENANT_MASTER", "CENTRAL_MASTER", "ACCOUNT_OPERATOR", "BILLING_OPERATOR"])
      assert.throws(() => requestFor(command, { ...root, roleCode }, {}), { status: 403 });
    assert.throws(() => requestFor(command, { ...root, sessionType: "FIRST_CHANGE_RESTRICTED" }, {}), { status: 403 });
    assert.throws(() => requestFor(command, root, { body: {} }), { status: 400 });
  }
});

test("SIM-07·08 단말과 비콘은 조건이 필요하며 중앙 서비스에 지자체를 쿼리로 전달", () => {
  const query = { tenantId: "007", bikeNo: "007-000012", size: 10, cursor: "x&y" };
  const spec = requestFor(simulatorCommands.simulatorDevices, root, { query });
  assert.equal(spec.tenantId, undefined);
  assert.equal(spec.path, "/ops/simulator/devices?tenantId=007&bikeNo=007-000012&size=10&cursor=x%26y");
  assert.equal(searchError("simulatorDevices", query), "");
  assert.ok(searchError("simulatorDevices", { ...query, tenantId: "018" }));
  assert.ok(searchError("simulatorDevices", {}));
  assert.ok(searchError("simulatorBeacons", {}));
  assert.equal(searchError("simulatorBeacons", { stationId: "ST01" }), "");
  assert.throws(() => requestFor(simulatorCommands.simulatorBeacons, root, { query }), { status: 400 });
});

test("SIM-09 준비 상태 누락을 0건으로 표시하지 않음", () => {
  const data = { waitingDeviceCount: 0, waitingPendingEventCount: 0, linkedDeviceCount: 0,
    serverKeys: [], pgAnomalies: [], copySyncs: [] };
  assert.ok(isReadiness(data));
  assert.equal(isReadiness({ ...data, waitingDeviceCount: null }), false);
  assert.equal(isReadiness({ ...data, serverKeys: [{}] }), false);
});

test("SIM-10 모의 거래는 결제·환불 번호 중 하나만, 빈 결과와 응답 누락 구분", () => {
  assert.ok(searchError("simulatorTransactions", {}));
  assert.ok(searchError("simulatorTransactions", { paymentId: "A", refundId: "B" }));
  assert.equal(searchError("simulatorTransactions", { refundId: "B" }), "");
  assert.ok(isTransactions({ payment: null, cancels: [] }));
  assert.equal(isTransactions({ cancels: [] }), false);
  assert.equal(isTransactions({ payment: {}, cancels: [] }), false);
});

test("SIM-11 전체 조작 조회는 허용하되 대상 번호를 지정하면 종류 필수", () => {
  assert.equal(searchError("simulatorActions", {}), "");
  assert.ok(searchError("simulatorActions", { targetId: "1" }));
  const query = { targetType: "BEACON", targetId: "001-B017" };
  assert.equal(searchError("simulatorActions", query), "");
  assert.equal(requestFor(simulatorCommands.simulatorActions, root, { query }).path,
    "/ops/simulator/console-actions?targetType=BEACON&targetId=001-B017");
});

test("SIM-07·08·11 상세 항목이 불완전한 행은 정상 조회에서 제외", () => {
  const { isDevice, isBeacon } = require("../../src/lib/admin/simulator.ts");
  const device = { deviceId: "D1", tenantId: "001", bikeNo: "001-000001", locationType: "WAREHOUSE",
    lockState: "LOCKED", hasSession: false, pendingEventCount: 0, ackedSeq: 0, anomalies: [], keyFingerprint: "abc" };
  assert.ok(isDevice(device));
  assert.equal(isDevice({ ...device, pendingEventCount: null }), false);
  assert.equal(isBeacon({ beaconId: "1", tenantId: "001", stationId: "ST1", status: "INSTALLED", anomalies: [null] }), false);
  assert.ok(isAction({ operatorId: "A", actionType: "KEY_LOAD", targetType: "NONE", actedAt: "2026-12-27T12:00:00+09:00", detail: null }));
});

test("SIM-07·08 단말·비콘의 지자체, 대여소, 자전거 번호는 지정한 조건 모두와 일치해야 함", () => {
  const device = { tenantId: "007", stationId: "ST01", bikeNo: "007-000012" };
  assert.ok(matchesFilters(device, { ...device }));
  assert.ok(matchesFilters({ ...device, stationId: null }, { tenantId: "007", stationId: "" }));
  for (const mismatch of [{ tenantId: "008" }, { bikeNo: "007-000021" }, { stationId: null }, { stationId: "ST02" }])
    assert.equal(matchesFilters({ ...device, ...mismatch }, device), false);
  const beacon = { tenantId: "007", stationId: "ST01", beaconId: "B1" };
  assert.ok(matchesFilters(beacon, { stationId: "ST01" }));
  assert.equal(matchesFilters(beacon, { tenantId: "007", stationId: "ST02" }), false);
});

const at = "2026-12-27T12:00:00+09:00";
const payment = { paymentId: "P1", amount: 1000, mockCard: "APPROVE", result: "APPROVED",
  requestedAt: at, visibleAt: at, canceledTotal: 500 };
const cancel = { paymentId: "P1", refundId: "R1", cancelAmount: 250, result: "CANCELED",
  declineReason: null, processedAt: at };
const second = { ...cancel, refundId: "R2" };

test("SIM-10 결제 조회는 해당 결제의 모든 취소와 원결제 없는 취소도 허용", () => {
  const query = { paymentId: "P1", refundId: "" };
  assert.ok(matchesTransactions({ payment, cancels: [cancel, second] }, query));
  assert.ok(matchesTransactions({ payment, cancels: [] }, query));
  assert.ok(matchesTransactions({ payment: null, cancels: [] }, query));
  assert.ok(matchesTransactions({ payment: null, cancels: [cancel] }, query));
  assert.equal(matchesTransactions({ payment, cancels: [cancel, { ...second, paymentId: "P2" }] }, query), false);
  assert.equal(matchesTransactions({ payment, cancels: [] }, { paymentId: "P2" }), false);
});

test("SIM-10 환불 조회는 일치하는 한 건의 취소와 연결된 원결제 또는 빈 결과만 허용", () => {
  const query = { refundId: "R1", paymentId: "" };
  assert.ok(matchesTransactions({ payment, cancels: [cancel] }, query));
  assert.ok(matchesTransactions({ payment: null, cancels: [cancel] }, query));
  assert.ok(matchesTransactions({ payment: null, cancels: [] }, query));
  for (const result of [
    { payment, cancels: [] }, { payment, cancels: [second] }, { payment, cancels: [cancel, second] },
    { payment, cancels: [cancel, cancel] }, { payment: { ...payment, paymentId: "P2" }, cancels: [cancel] },
    { payment: null, cancels: [second] }, { payment, cancels: [null] },
  ]) assert.equal(matchesTransactions(result, query), false);
});

test("SIM-11 조작 조건과 대상이 모두 일치해야 하며 초기화하면 첫 페이지 전체 조회", () => {
  const query = { targetType: "DEVICE", targetId: "D1", bikeNo: "007-000012" };
  const action = { ...query, operatorId: "A", actionType: "MOVE", actedAt: at, detail: null };
  assert.ok(isAction(action) && matchesFilters(action, query));
  assert.equal(isAction({ ...action, targetType: "INVALID" }), false);
  for (const mismatch of [{ targetType: "BEACON" }, { targetId: "D2" }, { targetId: null }, { bikeNo: null }])
    assert.equal(matchesFilters({ ...action, ...mismatch }, query), false);
  const reset = resetLookup("simulatorActions", 3);
  assert.deepEqual(reset, { query: {}, revision: 3 });
  const noTarget = { ...action, targetType: "NONE", targetId: null, bikeNo: null };
  assert.ok(isAction(noTarget) && matchesFilters(noTarget, reset.query));
  for (const lookup of ["simulatorDevices", "simulatorBeacons", "simulatorTransactions"])
    assert.equal(resetLookup(lookup, 3), null);
});

test("SIM-07~11 직접 호출에도 검색 조건, 지역 혼합, 허용된 크기를 검사",()=>{
  for (const [name,query] of [["simulatorDevices",{}],["simulatorDevices",{tenantId:"007",bikeNo:"008-000001"}],
    ["simulatorBeacons",{stationId:"A",size:201}],["simulatorActions",{targetType:"UNKNOWN"}],
    ["simulatorTransactions",{paymentId:"P",refundId:"R"}],["simulatorActions",{targetId:"dev"}]])
    assert.throws(()=>requestFor(simulatorCommands[name],root,{query}));
});
