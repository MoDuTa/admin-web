/* eslint-disable @typescript-eslint/no-require-imports */
// Run: node scripts/review-workspace-regression.cjs
// Real storage functions with isolated browser-storage/lock doubles. Not a browser test.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  return resolve.call(this, name.startsWith("@/") ? path.join(root, "src", name.slice(2)) : name, ...args);
};
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, filename);

class Storage {
  values = new Map();
  blockReads = false;
  blockWriteKey = "";
  getItem(key) { if (this.blockReads) throw new Error("blocked read"); return this.values.get(key) ?? null; }
  setItem(key, value) { if (key === this.blockWriteKey) throw new Error("blocked write"); this.values.set(key, String(value)); }
  removeItem(key) { this.values.delete(key); }
}
const key = "moduta.workspace.v2";
function reset() {
  global.localStorage = new Storage();
  global.sessionStorage = new Storage();
  global.window = new EventTarget();
  let tail = Promise.resolve();
  Object.defineProperty(global, "navigator", { configurable: true, value: { locks: { request(_name, callback) {
    const next = tail.then(callback);
    tail = next.catch(() => {});
    return next;
  } } } });
}
reset();
const { screens, dialogs } = require("../src/lib/admin-design.ts");
const { saveWorkspace, recordAssignedTask, requiresSelectedRow } = require("../src/lib/workspace-store.ts");
const { normalizeDialogValues } = require("../src/lib/dialog-validation.ts");
const { exceptionDialog } = require("../src/lib/exception-evidence.ts");
const { readFleet, findVehicle, resolveLegacyVehicle } = require("../src/lib/fleet.ts");
const { inventorySeries } = require("../src/lib/inventory-series.ts");
const { proposals } = require("../src/app/(operations)/seoul/redistribution/proposals.ts");
const redistribution = require("../src/lib/redistribution-store.ts");
const model = title => { const result = dialogs.find(item => item.title === title); assert.ok(result, title); return result; };
const panel = name => { const result = screens.find(item => item.name === name)?.panels.find(item => item.kind === "table"); assert.ok(result, name); return result; };
const saved = () => JSON.parse(localStorage.getItem(key));
const accountPanel = panel("담당자 계정 관리");
const taskPanel = panel("작업 관리");
const reviewed = id => redistribution.readProposals().find(item => item.id === id);
const assignment = { driver: "서준호", vehicle: "성동 02호", vehicleId: "VEH-SD02" };
const tests = [];
const test = (name, check) => tests.push([name, check]);

test("선택 없음/사라진 계정은 거절하고 첫 행을 보존", async () => {
  const change = model("담당자 계정 상태 변경");
  assert.equal(requiresSelectedRow(change, accountPanel), true);
  const values = { "선택 계정": "sj.park", "변경할 상태": "사용 중지", "변경 사유": "검증" };
  await assert.rejects(saveWorkspace(change, values, accountPanel), /선택/);
  await assert.rejects(saveWorkspace(change, values, accountPanel, { id: "missing", cells: [] }), /선택/);
  assert.equal(localStorage.getItem(key), null);
});
test("선택한 계정만 변경하고 입력으로 다른 계정 ID를 덮어쓰지 않음", async () => {
  const chosen = accountPanel.rows[1];
  await saveWorkspace(model("담당자 계정 상태 변경"), { "선택 계정": "forged", "변경할 상태": "사용 중지", "변경 사유": "검증" }, accountPanel, chosen);
  assert.deepEqual(saved().rows[accountPanel.id][0], accountPanel.rows[0]);
  assert.equal(saved().rows[accountPanel.id][1].cells[1].text, chosen.cells[1].text);
  assert.ok(saved().rows[accountPanel.id][1].cells.some(cell => cell.text === "사용 중지"));
});
test("선택 없는 신규 계정 발급은 유지", async () => {
  const create = model("담당자 계정 발급");
  assert.equal(requiresSelectedRow(create, accountPanel), false);
  await saveWorkspace(create, { "담당자 이름": "테스트", "계정 ID": "test.operator", "부여 권한": "지자체 담당자" }, accountPanel);
  assert.equal(saved().rows[accountPanel.id].length, accountPanel.rows.length + 1);
});
test("해제 실패에는 해당 신고 시각만 사용", async () => {
  const exceptions = panel("대여·반납 예외");
  const row = exceptions.rows[1];
  const dialog = exceptionDialog(model("예외 보정 검토"), row);
  assert.equal(dialog.facts.find(fact => fact.label === "신고 시각").value, "12.03 08:14:26");
  assert.equal(dialog.facts.some(fact => fact.label === "실제 잠금 시각"), false);
  await saveWorkspace(dialog, { "종료 사유": "검증", "실제 잠금 시각": "wrong-case" }, exceptions, row);
  assert.equal(saved().details[row.id].some(fact => fact.label === "실제 잠금 시각"), false);
});
test("반납 실패 실제 잠금 시각 유지; 증빙 없는 건은 UI와 저장 모두 차단", async () => {
  const exceptions = panel("대여·반납 예외");
  const dialog = model("예외 보정 검토");
  assert.equal(exceptionDialog(dialog, exceptions.rows[0]).facts.find(fact => fact.label === "실제 잠금 시각").value, "12.03 08:19:12");
  assert.ok(exceptionDialog(dialog, exceptions.rows[2]).blockedReason);
  await assert.rejects(saveWorkspace(dialog, { "종료 사유": "검증" }, exceptions, exceptions.rows[2]), /증빙/);
  assert.equal(localStorage.getItem(key), null);
});
test("모든 수치 필드를 검사하고 단위/쉼표를 정규화", () => {
  assert.throws(() => normalizeDialogValues({ "이용 기간": "1", "판매가": "-1500" }), /판매가/);
  for (const label of ["이동 수량", "작업 수량", "거치 용량", "적재 용량", "최대 적재 용량", "판매가", "배정 예산", "이용 기간", "개인별 일일 한도"]) {
    for (const value of ["0", "-1", "1.5", "1e3", "10oops"]) assert.throws(() => normalizeDialogValues({ [label]: value }), /정수/);
  }
  assert.deepEqual(normalizeDialogValues({ "작업 수량": "1,000대", "판매가": "1,500원" }), { "작업 수량": "1000", "판매가": "1500" });
  assert.throws(() => normalizeDialogValues({ "단계별 지급량": "100P / -200P / 300P" }), /정수/);
});
test("검증된 실제 수량/판매가를 동일하게 저장", async () => {
  const passes = panel("이용권 관리");
  await assert.rejects(saveWorkspace(model("이용권 등록"), { "상품명": "시험", "이용 기간": "1", "판매가": "-1" }, passes), /판매가/);
  await saveWorkspace(model("이용권 등록"), { "상품명": "시험", "이용 기간": "1일", "판매가": "1,500원" }, passes);
  assert.equal(saved().details[model("이용권 등록").id].find(fact => fact.label === "판매가").value, "1500");
});
test("약관 이름/버전은 서로 다른 열에 저장", async () => {
  const terms = panel("플랫폼 약관 관리");
  await saveWorkspace(model("새 약관 버전"), { "약관명 / 버전": "시험 약관 · v9.1", "시행일": "2026-12-10", "약관 본문": "시험" }, terms);
  const cells = saved().rows[terms.id][0].cells;
  assert.equal(cells[terms.columns.findIndex(column => column.text === "약관명")].text, "시험 약관");
  assert.equal(cells[terms.columns.findIndex(column => column.text === "버전")].text, "v9.1");
});
test("정책 이름/버전도 별도 열에 저장", async () => {
  const policies = panel("운영 정책");
  await saveWorkspace(model("새 정책 버전"), { "버전 / 정책명": "v9.2 · 시험 정책", "대여 시간 / 초과 단위": "60분 / 10분", "시행일": "2026-12-10" }, policies);
  const cells = saved().rows[policies.id][0].cells;
  assert.equal(cells[policies.columns.findIndex(column => column.text === "정책명")].text, "시험 정책");
  assert.equal(cells[policies.columns.findIndex(column => column.text === "버전")].text, "v9.2");
});
test("마일리지 낮음/보통/높음 지급량과 모든 상세 일일 한도 갱신", async () => {
  const mileage = panel("마일리지 지급 기준");
  await saveWorkspace(model("지급 기준 수정"), { "단계별 지급량": "110P / 220P / 330P", "개인별 일일 한도": "660P", "시행일": "2026-12-10" }, mileage);
  assert.deepEqual(saved().rows[mileage.id].map(row => row.cells[2].text), ["330P", "220P", "110P"]);
  for (const row of mileage.rows) assert.equal(saved().details[row.id].find(fact => fact.label === "일일 한도").value, "660P");
});
test("PG 저장은 대표 관리자만; 인증 키 원문 제외 및 과거 저장값 제거", async () => {
  const pg = model("PG 설정 변경");
  sessionStorage.setItem("moduta.mock.active", "sd.operator");
  await assert.rejects(saveWorkspace(pg, { "가맹점 ID": "test" }), /대표 관리자/);
  localStorage.setItem(key, JSON.stringify({ rows: {}, details: { [pg.id]: [{ label: "인증 키", value: "old-secret" }] }, outcomes: {} }));
  localStorage.setItem("moduta.workspace.v1", localStorage.getItem(key));
  sessionStorage.setItem("moduta.mock.active", "sd.admin");
  await saveWorkspace(pg, { "가맹점 ID": "test", "인증 키": "new-secret" });
  assert.equal(localStorage.getItem(key).includes("secret"), false);
  assert.equal(localStorage.getItem("moduta.workspace.v1").includes("secret"), false);
});
test("저장소 읽기 차단 시 빈 상태로 덮어쓰지 않음", async () => {
  localStorage.blockReads = true;
  await assert.rejects(saveWorkspace(model("담당자 계정 발급"), { "담당자 이름": "test" }, accountPanel), /저장소/);
  assert.throws(() => redistribution.readRedistributionState(), /저장소/);
  assert.equal(localStorage.values.size, 0);
});
test("차량02의 동일 ID/10대 용량으로 9대 배정 허용", async () => {
  const created = await redistribution.createProposal({ origin: "시험 출발", destination: "시험 도착", quantity: "9", taskType: "재배치" });
  assert.equal(findVehicle("VEH-SD02").capacity, 10);
  await redistribution.assignProposal(created.id, assignment, recordAssignedTask, reviewed(created.id));
  assert.equal(redistribution.readRedistributionState().assignments[created.id].vehicleId, "VEH-SD02");
});
test("차량 관리 용량 수정은 배정 검증에도 적용", async () => {
  const vehicles = panel("정비센터·차량 관리");
  await saveWorkspace(model("센터·차량 정보 수정"), { "소속 센터": "성수 정비센터", "차량 번호": "성동 02호", "최대 적재 용량": "5대" }, vehicles, vehicles.rows[1]);
  assert.equal(readFleet().find(vehicle => vehicle.id === "VEH-SD02").capacity, 5);
  await assert.rejects(redistribution.assignProposal("seongsu", assignment, recordAssignedTask, reviewed("seongsu")), /최대 5대/);
});
test("동시 생성 둘 다 보존; 복원 목록으로 seongsu 실제 페이지 계산", async () => {
  const create = suffix => redistribution.createProposal({ origin: "출발" + suffix, destination: "도착" + suffix, quantity: "2", taskType: "회수" });
  const created = await Promise.all(Array.from({ length: 6 }, (_, index) => create(index)));
  const items = redistribution.readProposals();
  assert.equal(items.length, proposals.length + 6);
  for (const item of created) assert.ok(items.some(saved => saved.id === item.id));
  assert.equal(redistribution.proposalPage(items, "seongsu", 5), 1);
});
test("서로 다른 제안 동시 수정 보존, 같은 제안의 오래된 수정은 거절", async () => {
  const originals = redistribution.readProposals();
  const majang = originals.find(proposal => proposal.id === "majang");
  const wangsimni = originals.find(proposal => proposal.id === "wangsimni");
  await Promise.all([majang, wangsimni].map(item => redistribution.editProposal(item.id, { origin: item.origin, destination: item.stops[0].station, quantity: "7" }, item)));
  const current = redistribution.readProposals();
  assert.equal(current.find(item => item.id === "majang").quantity, 7);
  assert.equal(current.find(item => item.id === "wangsimni").quantity, 7);
  assert.equal(current.find(item => item.id === "majang").origin, "마장역 2번 출구");
  assert.equal(current.find(item => item.id === "majang").stops[0].station, "용답체육공원");
  await assert.rejects(redistribution.editProposal("majang", { origin: majang.origin, destination: majang.stops[0].station, quantity: "6" }, majang), /다른 탭/);
});
test("다른 탭이 배정한 후 열려 있던 수정 창 저장 거절", async () => {
  const expected = redistribution.readProposals().find(item => item.id === "seongsu");
  await redistribution.assignProposal("seongsu", assignment, recordAssignedTask, reviewed("seongsu"));
  await assert.rejects(redistribution.editProposal("seongsu", { origin: expected.origin, destination: expected.stops[0].station, quantity: "8" }, expected), /배정이 완료/);
  assert.equal(redistribution.readProposals().find(item => item.id === "seongsu").quantity, 6);
});
test("성수6→뚝섬4/서울숲2, 작업 저장 실패 후 재시도/복구해도 한 건", async () => {
  localStorage.blockWriteKey = key;
  await assert.rejects(redistribution.assignProposal("seongsu", assignment, recordAssignedTask, reviewed("seongsu")), /배정은 저장되었지만/);
  assert.ok(localStorage.getItem(redistribution.assignmentStoragePrefix + "seongsu"));
  localStorage.blockWriteKey = "";
  await redistribution.recoverAssignedTasks(recordAssignedTask);
  await redistribution.assignProposal("seongsu", assignment, recordAssignedTask, reviewed("seongsu"));
  await redistribution.recoverAssignedTasks(recordAssignedTask);
  const rows = saved().rows[taskPanel.id].filter(row => row.id === "assignment-seongsu");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].cells[2].text, "서준호");
  assert.equal(rows[0].cells[3].text, "배정 완료");
  assert.equal(saved().details[rows[0].id].find(fact => fact.label === "이동 경로").value, "성수역 2번 출구 6대 → 뚝섬역 5번 출구 4대 · 서울숲 동문 2대");
});
test("직접 생성한 회수 유형 유지; 재배정 후 목록/상세 한 쌍으로 복구", async () => {
  const proposal = await redistribution.createProposal({ origin: "센터", destination: "대여소", quantity: "3", taskType: "회수" });
  await redistribution.assignProposal(proposal.id, assignment, recordAssignedTask, reviewed(proposal.id));
  const row = saved().rows[taskPanel.id].find(row => row.id === "assignment-" + proposal.id);
  assert.equal(row.cells[1].text, "회수");
  assert.equal(row.cells[0].text.startsWith("WK-WK"), false);
  localStorage.blockWriteKey = key;
  await assert.rejects(saveWorkspace(model("작업 재배정"), { "새 기사 / 차량": "홍도윤 · 성동 03호", "변경 사유": "검증" }, taskPanel, row), /저장소/);
  localStorage.blockWriteKey = "";
  await redistribution.recoverAssignedTasks(recordAssignedTask);
  await redistribution.recoverAssignedTasks(recordAssignedTask);
  const fresh = saved().rows[taskPanel.id].find(item => item.id === row.id);
  assert.equal(fresh.cells[1].text, "회수");
  assert.equal(fresh.cells[2].text, "홍도윤");
  assert.deepEqual(saved().details[row.id].filter(fact => /기사|차량/.test(fact.label)), [{ label: "기사 / 차량", value: "홍도윤 · 성동 03호" }]);
  assert.equal(redistribution.readRedistributionState().assignments[proposal.id].vehicleId, "VEH-SD03");
});
test("수량의 소수/음수 거절 및 1,000대의 실제 저장값 일치", async () => {
  for (const quantity of ["1.5", "-1", "0", "1e2"]) await assert.rejects(redistribution.createProposal({ origin: "A", destination: "B", quantity, taskType: "재배치" }), /정수/);
  const proposal = await redistribution.createProposal({ origin: "A", destination: "B", quantity: "1,000대", taskType: "재배치" });
  assert.equal(proposal.quantity, 1000);
  assert.equal(redistribution.readProposals()[0].quantity, 1000);
});
test("재고 선택 변경은 표본/설명 함께 변경, 오류 배지 구분", () => {
  assert.notDeepEqual(inventorySeries("성수역 2번 출구").samples, inventorySeries("뚝섬역 5번 출구").samples);
  assert.notEqual(inventorySeries("성수역 2번 출구").description, inventorySeries("뚝섬역 5번 출구").description);
  const row = screens.flatMap(screen => screen.panels).flatMap(panel => panel.rows ?? []).find(row => row.id === "290:9935");
  assert.equal(row.cells.find(cell => cell.text === "오류").tone, "red");
});

test("latest: 배정 창 후 다른 탭의 수량 변경은 배정/작업 모두 저장하지 않음", async () => {
  const expected = reviewed("seongsu");
  await redistribution.editProposal(expected.id, { origin: expected.origin, destination: expected.stops[0].station, quantity: "10" }, expected);
  await assert.rejects(redistribution.assignProposal(expected.id, assignment, recordAssignedTask, expected), /최신 제안을 확인/);
  assert.equal(localStorage.getItem(redistribution.assignmentStoragePrefix + expected.id), null);
  assert.equal(localStorage.getItem(key), null);
  await redistribution.assignProposal(expected.id, assignment, recordAssignedTask, reviewed(expected.id));
  assert.match(saved().details["assignment-seongsu"].find(fact => fact.label === "이동 경로").value, /10대 → .*8대.*2대/);
});
test("latest: 총수량이 같아도 출발지/하차지/순서/분할 수량 변경은 각각 거절", async () => {
  const expected = reviewed("seongsu");
  const changes = [
    item => { item.origin = "마장역 2번 출구"; },
    item => { item.stops[0].station = "금호역 1번 출구"; },
    item => { item.stops.reverse(); },
    item => { item.stops[0].quantity = 3; item.stops[1].quantity = 3; },
  ];
  for (const change of changes) {
    const items = structuredClone(proposals);
    change(items.find(item => item.id === expected.id));
    localStorage.setItem(redistribution.proposalsStorageKey, JSON.stringify(items));
    await assert.rejects(redistribution.assignProposal(expected.id, assignment, recordAssignedTask, expected), /최신 제안을 확인/);
    assert.equal(localStorage.getItem(redistribution.assignmentStoragePrefix + expected.id), null);
    assert.equal(localStorage.getItem(key), null);
  }
});
test("latest: 배정 스냅숏 비교도 동일 작업 잠금 안에서 최신 값을 읽음", async () => {
  const expected = reviewed("seongsu");
  let checks = 0;
  navigator.locks.request = async (_name, action) => {
    checks++;
    const items = structuredClone(proposals);
    items.find(item => item.id === expected.id).origin = "잠금 대기 중 변경";
    localStorage.setItem(redistribution.proposalsStorageKey, JSON.stringify(items));
    return action();
  };
  await assert.rejects(redistribution.assignProposal(expected.id, assignment, recordAssignedTask, expected), /최신 제안을 확인/);
  assert.equal(checks, 1);
  assert.equal(localStorage.getItem(redistribution.assignmentStoragePrefix + expected.id), null);
});
test("latest: 구분자가 있는 신규 차량은 ID/이름/용량으로 배정과 복구 유지", async () => {
  const vehicles = panel("정비센터·차량 관리");
  await saveWorkspace(model("센터·차량 등록"), { "차량 식별 번호": "성동 · 예비 06호", "소속 센터": "성수 정비센터", "적재 용량": "12대" }, vehicles);
  const vehicle = readFleet().find(item => item.name === "성동 · 예비 06호");
  assert.ok(vehicle);
  assert.equal(vehicle.capacity, 12);
  assert.equal(findVehicle(vehicle.id, readFleet()).name, vehicle.name);
  await redistribution.assignProposal("seongsu", { driver: "서준호", vehicle: vehicle.name, vehicleId: vehicle.id }, recordAssignedTask, reviewed("seongsu"));
  await redistribution.recoverAssignedTasks(recordAssignedTask);
  assert.equal(redistribution.readRedistributionState().assignments.seongsu.vehicleId, vehicle.id);
  assert.equal(saved().rows[taskPanel.id].filter(item => item.id === "assignment-seongsu").length, 1);
  assert.ok(saved().details["assignment-seongsu"].some(fact => fact.value === "서준호 · 성동 · 예비 06호"));
  const task = saved().rows[taskPanel.id].find(item => item.id === "assignment-seongsu");
  await saveWorkspace(model("작업 재배정"), { "새 기사 / 차량": JSON.stringify(["홍도윤", vehicle.id]), "변경 사유": "ID 선택 유지" }, taskPanel, task);
  await redistribution.recoverAssignedTasks(recordAssignedTask);
  assert.equal(redistribution.readRedistributionState().assignments.seongsu.vehicleId, vehicle.id);
  assert.deepEqual(saved().details[task.id].filter(fact => fact.label === "기사 / 차량"), [{ label: "기사 / 차량", value: "홍도윤 · 성동 · 예비 06호" }]);
  const oversized = await redistribution.createProposal({ origin: "A", destination: "B", quantity: "13", taskType: "회수" });
  await assert.rejects(redistribution.assignProposal(oversized.id, { driver: "서준호", vehicle: vehicle.name, vehicleId: vehicle.id }, recordAssignedTask, oversized), /최대 12대/);
});
test("latest: ID 없는 이전 배정 이름/표시 문자열과 시드 배정도 계속 조회", () => {
  for (const vehicle of ["성동 02호", "성동 02호 · 용량 8대"]) {
    localStorage.setItem(redistribution.assignmentStoragePrefix + "seongsu", JSON.stringify({ driver: "서준호", vehicle }));
    assert.equal(redistribution.readRedistributionState().assignments.seongsu.vehicleId, "VEH-SD02");
  }
  assert.equal(resolveLegacyVehicle("성동 · 예비 06호 · 용량 12대", [{ id: "six", name: "성동 · 예비 06호", capacity: 12 }]).id, "six");
});
test("latest: 정상 v2 + 손상 v1은 기존 행을 보존하며 저장 가능", async () => {
  await saveWorkspace(model("담당자 계정 발급"), { "담당자 이름": "기존 계정" }, accountPanel);
  const existing = saved().rows[accountPanel.id][0];
  localStorage.setItem("moduta.workspace.v1", "broken-json");
  await saveWorkspace(model("담당자 계정 발급"), { "담당자 이름": "새 계정" }, accountPanel);
  assert.deepEqual(saved().rows[accountPanel.id][1], existing);
});
test("latest: 비활성 v1 읽기/키 정리/삭제 실패는 v2 조회/저장을 차단하지 않음", async () => {
  localStorage.setItem(key, JSON.stringify({ rows: {}, details: {}, outcomes: {} }));
  localStorage.setItem("moduta.workspace.v1", JSON.stringify({ rows: {}, details: { pg: [{ label: "인증 키", value: "old-secret" }] }, outcomes: {} }));
  localStorage.blockWriteKey = "moduta.workspace.v1";
  const originalRemove = localStorage.removeItem.bind(localStorage);
  localStorage.removeItem = name => { if (name === "moduta.workspace.v1") throw new Error("blocked cleanup"); originalRemove(name); };
  await saveWorkspace(model("담당자 계정 발급"), { "담당자 이름": "첫 저장" }, accountPanel);
  const originalRead = localStorage.getItem.bind(localStorage);
  localStorage.getItem = name => { if (name === "moduta.workspace.v1") throw new Error("blocked legacy read"); return originalRead(name); };
  await saveWorkspace(model("담당자 계정 발급"), { "담당자 이름": "둘째 저장" }, accountPanel);
  assert.equal(saved().rows[accountPanel.id].length, accountPanel.rows.length + 2);
  assert.equal(localStorage.getItem(key).includes("old-secret"), false);
});
test("latest: 활성 v2 또는 유일한 v1이 손상되면 덮어쓰기 거절", async () => {
  for (const active of [key, "moduta.workspace.v1"]) {
    localStorage.values.clear();
    localStorage.setItem(active, "broken-json");
    await assert.rejects(saveWorkspace(model("담당자 계정 발급"), { "담당자 이름": "거절" }, accountPanel), /저장소/);
    assert.equal(localStorage.getItem(active), "broken-json");
  }
});
test("latest: 알 수 없는/상속된 대여소 키는 정상 합계, 등록 표본은 유지", () => {
  const total = inventorySeries("전체 대여소");
  assert.equal(total.capacity, 104);
  for (const name of ["__proto__", "constructor", "toString", "hasOwnProperty", "unknown", ""]) assert.deepEqual(inventorySeries(name), total);
  assert.equal(inventorySeries("성수역 2번 출구").samples[4], 24);
  assert.equal(inventorySeries("뚝섬역 5번 출구").samples[4], 2);
});

(async () => {
  let failed = 0;
  for (const [name, check] of tests) {
    reset();
    try { await check(); console.log("PASS", name); }
    catch (error) { failed++; console.error("FAIL", name, error); }
  }
  console.log(`${tests.length - failed}/${tests.length} checks passed (${process.version}; storage doubles, not browser)`);
  if (failed) process.exitCode = 1;
})();
