/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { roles } = require("../../src/lib/admin/access.ts");
const { requestFor } = require("../../src/lib/admin/commands.ts");
const { registry } = require("../../src/lib/admin/registry.ts");
const { gateway } = require("../../src/lib/admin/gateway.ts");
const { reservationCheckpoint, readCheckpoint, reservationOrigin, matchesReservationRead, reservationActions, reservationRequest, reservationResult,
  validReservationTime, validReservationState } = require("../../src/lib/admin/tenant-reservations.ts");

const actor = roleCode => ({ roleCode, sessionType: "NORMAL", tenantId: roleCode.startsWith("TENANT_") ? "007" : null });
const local = actor("TENANT_MASTER");
const central = actor("CENTRAL_MASTER");
const clock = Date.parse("2027-01-01T00:00:00+09:00");
const flags = { isSelectable: false, isMapVisible: true, isRentalAllowed: false, isPurchaseAllowed: false,
  isAssetRegistrationAllowed: true, isAccountManageAllowed: true, isPolicySaveAllowed: true };
const pending = { reservationNo: 6, previousReservationNo: 4, status: "RESERVED", closedChangeNo: null,
  targetStatus: "PAUSED", reason: "종전 점검", requestedBy: "original", flags, effectiveAt: "2027-01-02T00:00:00+09:00" };
const ending = { ...pending, targetStatus: "ENDED", flags: { ...flags, isAssetRegistrationAllowed: false,
  isAccountManageAllowed: false, isPolicySaveAllowed: false } };
const actions = ["SCHEDULE_PAUSE", "REPLACE_PAUSE", "CANCEL_PAUSE", "SCHEDULE_END", "REPLACE_END", "CANCEL_END"];
const tenant = { tenantId: "007", tenantName: "예시시", version: 8, appliedNo: 3, latestChangeNo: 6,
  reservation: null, operationStatus: "ACTIVE", availableActions: actions };
const fields = { reason: "시설 확인", documentNo: "관리-001", receivedOn: "2026-12-31", confirmText: "007" };
const input = (who, row, action, form = fields) => reservationRequest(who, row, action, form, clock);
const send = (who, args) => requestFor(registry[args.command], who, args);

const routes = [
  ["09", local, "SCHEDULE_PAUSE", "ownSchedulePause", "pause-reservations"],
  ["10", local, "REPLACE_PAUSE", "ownReplacePause", "pause-reservations/6/replacements"],
  ["11", local, "CANCEL_PAUSE", "ownCancelPause", "pause-reservations/6/cancellations"],
  ["23", central, "SCHEDULE_PAUSE", "tenantSchedulePause", "pause-reservations"],
  ["24", central, "REPLACE_PAUSE", "tenantReplacePause", "pause-reservations/6/replacements"],
  ["25", central, "CANCEL_PAUSE", "tenantCancelPause", "pause-reservations/6/cancellations"],
  ["26", central, "SCHEDULE_END", "tenantScheduleEnd", "end-reservations"],
  ["27", central, "REPLACE_END", "tenantReplaceEnd", "end-reservations/6/replacements"],
  ["28", central, "CANCEL_END", "tenantCancelEnd", "end-reservations/6/cancellations"],
];

for (const [code, who, action, name, path] of routes) {
  test("API-TNT-" + code + " " + name + " 권한·경로·본문·처리 결과", () => {
    const old = action.endsWith("_END") ? ending : pending;
    const reservation = action.startsWith("SCHEDULE") ? null : old;
    const cancel = action.startsWith("CANCEL");
    const row = { ...tenant, reservation, availableActions: [action] };
    const args = input(who, row, action);
    assert.equal(args.command, name);
    const spec = send(who, args);
    assert.equal(spec.path, (who === local ? "/admin" : "/central") + "/tenant/tenants/007/" + path);
    assert.equal(spec.method, "POST");
    assert.equal(spec.tenantId, undefined);
    assert.equal(spec.filterTenant, "007");
    assert.equal(spec.key, undefined);
    assert.deepEqual(spec.body, { expectedVersion: 8, reason: fields.reason,
      ...(who === central && { documentNo: fields.documentNo, receivedOn: fields.receivedOn }),
      ...(old === ending && { confirmText: "007" }) });
    for (const role of Object.keys(roles).filter(r => r !== who.roleCode)) {
      assert.throws(() => send(actor(role), args), { status: 403 });
    }
    for (const sessionType of ["FIRST_CHANGE_RESTRICTED", "READY_CHECK_PENDING"]) {
      assert.throws(() => send({ ...who, sessionType }, args), { status: 403 });
    }
    assert.throws(() => send(who, { ...args, key: "019bd36b-e800-7000-8000-000000000001" }), { status: 400 });
    const result = { tenantId: "007", version: 9, operationStatus: "ACTIVE", appliedNo: 3, latestChangeNo: 7,
      closedReservationNo: reservation ? 6 : null, reservation: cancel ?
        { ...old, status: "CANCELLED", closedChangeNo: 7 } :
        { ...old, reservationNo: 7, previousReservationNo: reservation ? 6 : null, reason: fields.reason, requestedBy: "new" } };
    assert.deepEqual(reservationResult(row, action, args.body, result, cancel ? 200 : 201), result);
    assert.throws(() => reservationResult(row, action, args.body, result, cancel ? 201 : 200));
  });
}

test("유효한 현재 운영 상태와 서버 허용 동작을 함께 적용하고 다른 종류의 예약을 자동 취소하지 않음", () => {
  const allow = (who, patch) => reservationActions(who, { ...tenant, ...patch }, clock);
  for (const operationStatus of ["REGISTERED", "READY", "PAUSED"]) {
    assert.deepEqual(allow(local, { operationStatus }), []);
    assert.deepEqual(allow(central, { operationStatus }), ["SCHEDULE_END"]);
  }
  assert.deepEqual(allow(local, {}), ["SCHEDULE_PAUSE"]);
  assert.deepEqual(allow(central, {}), ["SCHEDULE_PAUSE", "SCHEDULE_END"]);
  assert.deepEqual(allow(central, { reservation: pending }), ["REPLACE_PAUSE", "CANCEL_PAUSE"]);
  assert.deepEqual(allow(central, { reservation: ending }), ["REPLACE_END", "CANCEL_END"]);
  assert.deepEqual(allow(local, { reservation: ending }), []);
  for (const who of [local, central]) {
    assert.deepEqual(allow(who, { operationStatus: "ENDED" }), []);
    for (const availableActions of [[], null, "SCHEDULE_PAUSE", ["REPLACE_PAUSE"], ["SCHEDULE_PAUSE", null]]) {
      assert.deepEqual(allow(who, { availableActions }), []);
    }
    assert.throws(() => input(who, { ...tenant, reservation: pending }, "SCHEDULE_END"));
  }
});

test("지자체는 등록 주체를 계정 번호로 추측하지 않고 자기 관할의 허용 동작만 실행", () => {
  const row = { ...tenant, reservation: pending, availableActions: ["EDIT_INFO"] };
  assert.deepEqual(reservationActions(local, row, clock), []);
  assert.throws(() => input(local, row, "CANCEL_PAUSE"));
  assert.deepEqual(reservationActions(local, { ...row, availableActions: ["CANCEL_PAUSE"] }, clock), ["CANCEL_PAUSE"]);
  assert.throws(() => input(local, { ...tenant, tenantId: "008" }, "SCHEDULE_PAUSE"));
  const args = input(local, tenant, "SCHEDULE_PAUSE");
  assert.throws(() => send(local, { ...args, params: { tenantId: "008" } }), { status: 403 });
  for (const role of ["CENTRAL_GENERAL", "TENANT_GENERAL", "ACCOUNT_OPERATOR", "BILLING_OPERATOR", "ROOT"]) {
    assert.deepEqual(reservationActions(actor(role), tenant, clock), []);
  }
});

test("종료 예약 후 준비·개통된 지자체에는 현재 적용 번호보다 앞선 유효 종료 예약이 남을 수 있음", () => {
  for (const operationStatus of ["READY", "ACTIVE"]) {
    const row = { ...tenant, operationStatus, reservation: ending, appliedNo: 7, latestChangeNo: 7 };
    assert.ok(validReservationState(row));
    assert.equal(input(central, row, "CANCEL_END").params.reservationNo, "6");
    assert.equal(validReservationState({ ...row, reservation: pending }), false);
  }
});

test("예약 상태·번호·판정값이 잘못된 최신 상세에서는 예약 작업을 차단", () => {
  for (const patch of [{ reservation: undefined }, { appliedNo: 0 }, { version: "8" }, { latestChangeNo: 2 },
    { operationStatus: "UNKNOWN" }, { tenantId: "000" }, { appliedNo: 6 }, { version: Number.MAX_SAFE_INTEGER + 1 },
    ...[{ reservationNo: 7 }, { reservationNo: 0 }, { previousReservationNo: 6 }, { previousReservationNo: undefined },
      { status: "REPLACED" }, { status: "APPLIED" }, { status: "CANCELLED", closedChangeNo: 7 }, { closedChangeNo: 8 },
      { targetStatus: "ACTIVE" }, { reason: " " }, { requestedBy: false }, { effectiveAt: "2027-02-29T12:00:00+09:00" },
      { flags: {} }, { flags: { ...flags, isMapVisible: 1 } }].map(p => ({ reservation: { ...pending, ...p } }))]) {
    const row = { ...tenant, reservation: pending, ...patch };
    assert.equal(validReservationState(row), false);
    assert.deepEqual(reservationActions(central, row, clock), []);
  }
});

test("중지·종료 교체와 취소는 기존 적용 시각 직전까지만 허용하며 경계와 이후에는 차단", () => {
  for (const reservation of [pending, ending]) {
    const due = Date.parse(reservation.effectiveAt);
    const row = { ...tenant, reservation };
    assert.equal(reservationActions(central, row, due - 1).length, 2);
    assert.deepEqual(reservationActions(central, row, due), []);
    assert.deepEqual(reservationActions(central, row, due + 1), []);
  }
});

test("기본 시각은 생략하고 직접 입력 시 한국 시간과 초를 보존하며 적용 가능 여부는 서버에 맡김", () => {
  const args = at => reservationRequest(central, tenant, "SCHEDULE_END", { ...fields, effectiveAt: at },
    Date.parse("2031-01-01T00:00:00Z"));
  assert.ok(!("effectiveAt" in args("").body));
  for (const second of [29, 30, 31]) {
    const at = "2027-01-01T00:00:" + second;
    const body = send(central, args(at)).body;
    assert.equal(body.effectiveAt, at + "+09:00");
    assert.equal(Date.parse(body.effectiveAt), clock + second * 1000);
  }
  assert.equal(args("2027-01-01T00:00").body.effectiveAt, "2027-01-01T00:00:00+09:00");
  assert.equal(args("2028-02-29T23:59:59").body.effectiveAt, "2028-02-29T23:59:59+09:00");
  for (const at of ["0000-01-01T00:00", "2027-02-29T00:00", "2027-01-00T03:03", "2027-04-31T03:59",
    "2027-01-01T24:00", "2027-01-01T12:01:60", "2027-01-01T00:00:01.1", "2027-01-01T00:00Z"]) {
    assert.throws(() => args(at));
  }
});

test("공문과 종료 확인 문구는 중앙 등록·교체·취소 모두 필수이며 앞자리 0과 정확한 일치를 요구", () => {
  for (const [ , who, action ] of routes.filter(([, who]) => who === central)) {
    const reservation = action.startsWith("SCHEDULE") ? null : action.endsWith("_END") ? ending : pending;
    const row = { ...tenant, reservation };
    const args = input(who, row, action);
    const bad = [{ documentNo: "  " }, { documentNo: undefined }, { receivedOn: "" }, { receivedOn: "0000-01-01" },
      { receivedOn: "2027-02-29" }, { receivedOn: "2026-01-01T00:00" }];
    if (action.endsWith("_END")) {
      for (const confirmText of [undefined, "", "7", "007 ", " 007", "008", 7]) bad.push({ confirmText });
    }
    for (const patch of bad) {
      assert.throws(() => input(who, row, action, { ...fields, ...patch }));
      assert.throws(() => send(who, { ...args, body: { ...args.body, ...patch } }), { status: 400 });
    }
  }
});

test("예약 BFF는 빈 사유·잘못된 버전·번호·시각·문서·범위 밖 필드와 취소 시각을 거부", () => {
  const args = input(local, { ...tenant, reservation: pending }, "REPLACE_PAUSE");
  for (const reason of ["  ", "\n\t", null, 1]) assert.throws(() => input(local, tenant, "SCHEDULE_PAUSE", { reason }));
  for (const patch of [{ reason: 7 }, { reason: " " }, { reason: null }, { expectedVersion: 0 }, { expectedVersion: 1.2 },
    { expectedVersion: "8" }, { documentNo: "공문" }, { receivedOn: "2027-01-01" }, { confirmText: "007" },
    { effectiveAt: "2026-12-01T10:00" }, { effectiveAt: "2027-02-29T12:00:00+09:00" }, { effectiveAt: null },
    { effectiveAt: "2027-01-01T00:00:00+18:01" }, { reservationNo: 6 }]) {
    assert.throws(() => send(local, { ...args, body: { ...args.body, ...patch } }), { status: 400 });
  }
  for (const reservationNo of ["0", "06", 6, "-1", "1e2", "6.1", "9007199254740992", undefined]) {
    assert.throws(() => send(local, { ...args, params: { tenantId: "007", reservationNo } }), { status: 400 });
  }
  const cancel = input(local, { ...tenant, reservation: pending }, "CANCEL_PAUSE", { ...fields, effectiveAt: "2028-02-29T11:00" });
  assert.deepEqual(cancel.body, { expectedVersion: tenant.version, reason: fields.reason });
  assert.throws(() => send(local, { ...cancel, body: { ...cancel.body, effectiveAt: pending.effectiveAt } }), { status: 400 });
});

test("예약 성공 판정은 현재 관할·운영 상태·적용 번호 유지와 새 버전·변경 번호를 모두 요구", () => {
  const { body } = input(local, tenant, "SCHEDULE_PAUSE");
  const result = { tenantId: "007", operationStatus: "ACTIVE", version: 9, appliedNo: 3, latestChangeNo: 7,
    closedReservationNo: null, reservation: { ...pending, reason: fields.reason, reservationNo: 7, previousReservationNo: null } };
  for (const data of [null, {}, [], ...[{ tenantId: "008" }, { version: 8 }, { version: 10 }, { appliedNo: 4 },
    { operationStatus: "PAUSED" }, { latestChangeNo: 6 }, { latestChangeNo: 8 }, { closedReservationNo: undefined },
    { closedReservationNo: 6 }, { reservation: null }].map(p => ({ ...result, ...p }))]) {
    assert.throws(() => reservationResult(tenant, "SCHEDULE_PAUSE", body, data, 201));
  }
  for (const patch of [{ reason: "다른 변경" }, { status: "APPLIED" }, { reservationNo: 6 }, { targetStatus: "ENDED" },
    { previousReservationNo: 6 }, { closedChangeNo: 8 }, { effectiveAt: "어제" }, { flags: {} }]) {
    const data = { ...result, reservation: { ...result.reservation, ...patch } };
    assert.throws(() => reservationResult(tenant, "SCHEDULE_PAUSE", body, data, 201));
  }
  assert.throws(() => reservationResult(tenant, "SCHEDULE_PAUSE", { ...body, expectedVersion: 7 }, result, 201));
  for (const action of ["SCHEDULE_OTHER", "SCHEDULE_END", "REPLACE_PAUSE", "CANCEL_PAUSE", null]) {
    assert.throws(() => reservationResult(tenant, action, body, result, 201), /예약 처리 결과/);
  }
  for (const patch of [{ reservation: pending }, { operationStatus: "PAUSED" }, { availableActions: ["SCHEDULE_END"] }]) {
    assert.throws(() => reservationResult({ ...tenant, ...patch }, "SCHEDULE_PAUSE", body, result, 201));
  }
});

test("교체는 전후 예약 번호 및 요청한 초를 확인하고 KST와 같은 UTC 응답만 인정", () => {
  const row = { ...tenant, reservation: pending };
  const { body } = input(central, row, "REPLACE_PAUSE", { ...fields, effectiveAt: "2027-01-01T00:00" });
  const result = { tenantId: "007", operationStatus: "ACTIVE", version: 9, appliedNo: 3, latestChangeNo: 7,
    closedReservationNo: 6, reservation: { ...pending, reason: body.reason, reservationNo: 7, previousReservationNo: 6,
      effectiveAt: "2026-12-31T15:00Z", requestedBy: "other" } };
  const verify = data => reservationResult(row, "REPLACE_PAUSE", body, data, 201);
  assert.deepEqual(verify(result), result);
  assert.throws(() => verify({ ...result, closedReservationNo: 5 }));
  for (const patch of [{ previousReservationNo: null }, { previousReservationNo: 4 }, { reservationNo: 6 },
    { effectiveAt: "2026-12-31T15:00:00.000001Z" }, { effectiveAt: "2027-01-01T00:00:01+09:00" }]) {
    assert.throws(() => verify({ ...result, reservation: { ...result.reservation, ...patch } }));
  }
});

test("취소는 기존 예약 사유·요청자·시각·교체 전 번호를 유지하고 종료 번호는 신규 변경 번호와 일치", () => {
  const row = { ...tenant, reservation: { ...ending, effectiveAt: "2027-01-01T15:00:00.654321+00:00" } };
  const { body } = input(central, row, "CANCEL_END");
  const result = { tenantId: "007", operationStatus: "ACTIVE", version: 9, appliedNo: 3, latestChangeNo: 7,
    closedReservationNo: 6, reservation: { ...ending, status: "CANCELLED", closedChangeNo: 7, effectiveAt: "2027-01-02T00:00:00.654321+09:00" } };
  const verify = data => reservationResult(row, "CANCEL_END", body, data, 200);
  assert.deepEqual(verify(result), result);
  for (const patch of [{ previousReservationNo: 3 }, { closedChangeNo: 8 }, { reason: fields.reason },
    { requestedBy: "different" }, { effectiveAt: "2027-01-02T00:00:00.654320+09:00" }]) {
    assert.throws(() => verify({ ...result, reservation: { ...result.reservation, ...patch } }));
  }
  assert.equal(validReservationTime(row.reservation.effectiveAt), true);
});

test("9개 예약 명령은 Gateway 외부 /api를 한 번만 사용하고 멱등키·지역 라우팅 헤더를 보내지 않음", async t => {
  const env = { MODUTA_GATEWAY_URL: "http://localhost:8011", ADMIN_WEB_ORIGIN: "http://localhost:3011", ADMIN_WEB_LOCAL_MODE: "true" };
  for (const [name, value] of Object.entries(env)) {
    const original = process.env[name];
    t.after(() => { if (original === undefined) delete process.env[name]; else process.env[name] = original; });
    process.env[name] = value;
  }
  const fetch = t.mock.method(global, "fetch", async () => Response.json({ data: {} }));
  for (const [, who, action] of routes) {
    const reservation = action.startsWith("SCHEDULE") ? null : action.endsWith("_END") ? ending : pending;
    const spec = send(who, input(who, { ...tenant, reservation }, action));
    await gateway(spec);
    const [url, init] = fetch.mock.calls.at(-1).arguments;
    assert.equal(url, env.MODUTA_GATEWAY_URL + "/api" + spec.path);
    assert.equal(init.headers.has("X-Tenant-ID"), false);
    assert.equal(init.headers.has("Idempotency-Key"), false);
    assert.equal(init.cache, "no-store");
  }
});

test("접수 후 같은 변경 번호의 상세는 사유·주체·시각까지 일치해야 하며 실제 적용된 최신 버전은 허용", () => {
  const result = { ...tenant, reservation:pending, closedReservationNo:4 };
  const row = { ...tenant, reservation:{ ...pending, effectiveAt:"2027-01-01T15:00:00Z" } };
  assert.ok(matchesReservationRead(row,result));
  for (const values of [{reservationNo:5},{requestedBy:"another"},{reason:"다른 사유"},{targetStatus:"ENDED"},
    {previousReservationNo:3},{effectiveAt:"2027-01-01T15:00:01Z"}]) {
    assert.ok(!matchesReservationRead({ ...row,reservation:{...pending,...values} },result));
  }
  assert.ok(!matchesReservationRead(tenant,result));
  assert.ok(!matchesReservationRead({...tenant,version:9},result));
  assert.ok(!matchesReservationRead({...row,tenantId:"008"},result));
  assert.ok(matchesReservationRead({...tenant,version:9,latestChangeNo:7,appliedNo:7,operationStatus:"PAUSED"},result));
  const cancelled = { ...result, version:9, latestChangeNo:7, closedReservationNo:6,
    reservation:{...pending,status:"CANCELLED",closedChangeNo:7} };
  assert.ok(matchesReservationRead({...tenant,version:9,latestChangeNo:7},cancelled));
  assert.ok(!matchesReservationRead({...row,version:9,latestChangeNo:7},cancelled));
});

test("미확인 요청의 버전·변경 번호·예약 번호는 각각 제출 직전 값으로 고정한다", () => {
  const row = { ...tenant, version: 10, latestChangeNo: 7, reservation: pending };
  const original = reservationCheckpoint(row);
  assert.deepEqual(original, { kind: "unknown", version: 10, latestChangeNo: 7, number: 6 });
  for (const change of [7, 8, 9]) {
    row.latestChangeNo = change;
    row.version += 1;
    row.reservation = null;
    assert.deepEqual(readCheckpoint(JSON.parse(JSON.stringify(original))),
      { kind: "unknown", version: 10, latestChangeNo: 7, number: 6 });
  }
  assert.deepEqual(JSON.parse(JSON.stringify(reservationCheckpoint(tenant))),
    { kind: "unknown", version: 8, latestChangeNo: 6 });
});

test("이전 탭에 변경 번호가 없으면 버전으로 추정하지 않고 원문과 불필요한 값은 복구하지 않는다", () => {
  const old = { kind: "unknown", version: 10, number: 6 };
  const restored = readCheckpoint({ ...old, ...fields });
  assert.deepEqual(JSON.parse(JSON.stringify(restored)), old);
  for (const latestChangeNo of [0, -1, 1.5, "8", null]) {
    assert.equal(readCheckpoint({ ...old, latestChangeNo }).latestChangeNo, undefined);
  }
  for (const value of [null, [], { ...old, kind: "success" }, { ...old, version: 0 }, { ...old, number: -1 }]) {
    assert.equal(readCheckpoint(value), undefined);
  }
});

test("현재 예약 등록·교체 이력만 화면에 쓰고 공문·요청 역할 외 원문은 보관하지 않는다", () => {
  const row = { operationType: "REPLACE", reservationNo: 6, changeNo: 6, actorRole: "CENTRAL_MASTER",
    ...fields, after: { targetStatus: "PAUSED", effectiveAt: "2027-01-01T15:00:00Z" } };
  const result = { actorRole: row.actorRole, documentNo: row.documentNo, receivedOn: row.receivedOn };
  assert.deepEqual(reservationOrigin(pending, [row]), result);
  assert.deepEqual(reservationOrigin(pending, [{ ...row, operationType: "SCHEDULE" }]), result);
  assert.equal(reservationOrigin(pending, []), undefined);
  for (const patch of [{ changeNo: 5 }, { reservationNo: 5 }, { operationType: "CANCEL" }, { operationType: "APPLY" },
    { actorRole: "SYSTEM" }, { after: { targetStatus: "ENDED" } }, { after: { effectiveAt: "2027-01-01T15:01:00Z" } }]) {
    assert.equal(reservationOrigin(pending, [{ ...row, ...patch }]), undefined);
  }
});
