/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { requestFor } = require("../../src/lib/admin/commands.ts");
const { requestId } = require("../../src/lib/admin/client.ts");
const { tenantCommands } = require("../../src/lib/admin/tenants.ts");
const actor = roleCode => ({ roleCode, tenantId: roleCode.startsWith("TENANT_") ? "007" : null, sessionType: "NORMAL" });
const central = actor("CENTRAL_MASTER");
const local = actor("TENANT_MASTER");
const key = requestId();
const request = (profile, name, args = {}) => requestFor(tenantCommands[name], profile, args);

const { tenantActions, tenantForm, pastRecords } = require("../../src/lib/admin/tenants.ts");
const tenant = { tenantId: "007", operationStatus: "REGISTERED", deploymentStatus: "COMPLETED",
  masterIssuanceStatus: "NOT_ISSUED", availableActions: ["EDIT_INFO", "ISSUE_MASTER"], version: 3 };
const fields = { tenantName: "가람시", officialCode: "0012345678", documentNo: "공문1", receivedOn: "2026-12-12",
  southLatitude: "36.2", northLatitude: "37", westLongitude: "126", eastLongitude: "127.1122334" };

test("지자체 경로는 자기 소속만, 중앙 조회는 GENERAL 허용, 등록·변경은 MASTER만 허용", () => {
  for (const role of ["TENANT_MASTER", "TENANT_GENERAL"]) {
    const profile = actor(role);
    const req = request(profile, "ownTenant", { params: { tenantId: "007" } });
    assert.equal(req.path, "/admin/tenant/tenants/007");
    assert.equal(req.tenantId, undefined);
    assert.throws(() => request(profile, "ownTenantHistory", { params: { tenantId: "008" } }), { status: 403 });
    assert.throws(() => request(profile, "tenantDetail"), { status: 403 });
  }
  const general = actor("CENTRAL_GENERAL");
  assert.equal(request(general, "tenantList", { query: { hasPendingRequest: false } }).path,
    "/central/tenant/tenants?hasPendingRequest=false");
  for (const action of ["tenantCreate", "tenantEdit", "tenantIssue", "tenantDuplicates"]) {
    assert.throws(() => request(general, action), { status: 403 });
  }
});

test("지자체 등록 멱등키와 지도 경계 및 코드 0 보존, 수정 시 버전 대조", () => {
  const body = tenantForm(fields);
  assert.equal(body.officialCode, fields.officialCode);
  assert.equal(body.mapBounds.eastLongitude, 127.1122334);
  assert.throws(() => request(central, "tenantCreate", { body }), { status: 400 });
  assert.equal(request(central, "tenantCreate", { body, key }).key, key);
  assert.equal(tenantForm(fields, tenant).expectedVersion, 3);
  for (const bad of [{ northLatitude: "0" }, { southLatitude: "1.23456789" }, { westLongitude: "-181" },
    { officialCode: "123" }, { receivedOn: "" }, { eastLongitude: "126" }]) {
    assert.throws(() => tenantForm({ ...fields, ...bad }));
  }
});

test("정리 완료된 기록만 공문 대조 가능, 누락되거나 불명확한 결과는 등록 차단", () => {
  const matches = [{ tenantId: "012", cleanupCompletedAt: "2026-01-01" }];
  assert.deepEqual(pastRecords({ result: "PAST_RECORD_ONLY", matches }), ["012"]);
  assert.deepEqual(pastRecords({ result: "NONE", matches: [] }), []);
  assert.throws(() => pastRecords({ result: "BLOCKED", matches }));
  assert.throws(() => pastRecords({ result: "NONE", matches }));
  assert.throws(() => pastRecords({ result: "PAST_RECORD_ONLY", matches: [] }));
});

test("대표 발급 가능 상태·배포·상세 권한을 모두 확인, 미확인은 재요청만 허용", () => {
  assert.ok(tenantActions(central, tenant).issue);
  for (const override of [{ deploymentStatus: "WAITING" }, { availableActions: [] }, { operationStatus: "ENDED" },
    { masterIssuanceStatus: "ISSUED" }]) {
    assert.equal(tenantActions(central, { ...tenant, ...override }).issue, false);
  }
  const unknown = { ...tenant, masterIssuanceStatus: "UNKNOWN", availableActions: ["RECHECK_MASTER_ISSUANCE"] };
  assert.ok(tenantActions(central, unknown).recheck);
  assert.equal(tenantActions(central, unknown).issue, false);
  assert.equal(tenantActions(actor("CENTRAL_GENERAL"), tenant).edit, false);
});

const { validActivation, validCheck, submission, decisionResult } = require("../../src/lib/admin/tenants.ts");
const id = requestId();
const params = {requestId:id};
const area = {tenantId:"007"};
const query = {status:"PENDING", requestType:"RESUME", size:20, cursor:"a/b+c"};
const row = {requestId:id, tenantId:"007", tenantName:"가람시", requestType:"ACTIVATE",
  status:"PENDING", reason:"운영 시작", submittedAt:"2026-12-28T12:00:00+09:00"};

test("Tenant 기존 18개와 예약 9개 명령은 Gateway 구역·역할 및 변경 경로를 구분한다", () => {
  assert.equal(Object.keys(tenantCommands).length, 27);
  assert.equal(Object.values(tenantCommands).filter(cmd => !cmd.path.includes("-reservations")).length, 18);
  for (const command of Object.values(tenantCommands)) {
    const own = command.path.startsWith("/admin/tenant/");
    const central = command.path.startsWith("/central/tenant/");
    assert.equal(Number(own) + Number(central), 1);
    if (command.path.includes("reservations")) {
      assert.match(command.path, /\/(?:pause|end)-reservations(?:\/:reservationNo\/(?:replacements|cancellations))?$/);
      assert.equal(command.method, "POST");
      if (own) assert.match(command.path, /\/pause-reservations/);
    }
    const prefix = own ? "TENANT" : "CENTRAL";
    const roles = [prefix + "_MASTER", ...(command.method === "GET" ? [prefix + "_GENERAL"] : [])];
    assert.deepEqual(command.roles, roles);
    for (const denied of ["ROOT","ACCOUNT_OPERATOR","BILLING_OPERATOR",
      "CENTRAL_MASTER","CENTRAL_GENERAL","TENANT_MASTER","TENANT_GENERAL"].filter(r => !roles.includes(r))) {
      assert.throws(() => requestFor(command, actor(denied), {}), {status:403});
    }
  }
});

test("TNT-04~06은 소속 일치, 요청 사유와 제출 전용 멱등키를 확인하고 임의 유형·요청 번호를 거절", () => {
  assert.equal(request(local, "ownReadiness", {params:area}).path, "/admin/tenant/tenants/007/readiness-checks");
  assert.throws(() => request(local, "ownReadiness", {params:{tenantId:"003"}}), {status:403});
  const args = {params:area, body:{reason:"운영 시작"}, key};
  const cmd = request(local, "ownActivationSubmit", args);
  assert.equal(cmd.path, "/admin/tenant/tenants/007/activation-requests");
  assert.deepEqual(cmd.body, args.body);
  assert.equal(cmd.key, key);
  assert.equal(cmd.tenantId, undefined);
  for (const patch of [{key:undefined}, {body:{reason:" "}}, {body:{reason:"신청",requestType:"RESUME"}}]) {
    assert.throws(() => request(local, "ownActivationSubmit", {...args,...patch}), {status:400});
  }
  assert.equal(request(local, "ownActivationCancel", {params}).path, "/admin/tenant/activation-requests/"+id+"/cancellations");
  assert.throws(() => request(local, "ownActivationCancel", {params,key}), {status:400});
  assert.throws(() => request(local, "ownActivationDetail", {params:{requestId:"invalid"}}), {status:400});
});

test("TNT-07·08·19·20은 서버 필터와 커서만 사용하고 소속이 다른 요청과 상위 지자체 검색을 차단", () => {
  const localRead = actor("TENANT_GENERAL"), read = actor("CENTRAL_GENERAL");
  const path = request(localRead,"ownActivationList",{query}).path;
  assert.equal(path, "/admin/tenant/activation-requests?status=PENDING&requestType=RESUME&size=20&cursor=a%2Fb%2Bc");
  assert.throws(() => request(localRead,"ownActivationList",{query:{tenantId:"008"}}), {status:403});
  assert.equal(request(localRead,"ownActivationDetail",{params}).path, "/admin/tenant/activation-requests/"+id);
  assert.equal(request(read,"activationList",{query:{...query,tenantId:"007"}}).filterTenant, "007");
  assert.equal(request(read,"activationDetail",{params}).path, "/central/tenant/activation-requests/"+id);
  for (const invalid of [{status:"OPEN"},{requestType:"PAUSE"},{size:0},{size:101},{sort:"new"}]) {
    assert.throws(() => request(read,"activationList",{query:invalid}), {status:400});
  }
  assert.ok(validActivation(row,"007"));
  assert.equal(validActivation(row,"004"), false);
  assert.equal(validActivation({...row, requestId:"x"}, null), false);
});

test("등록·정보 수정·대표 발급의 필수값, 버전, 좌표, 공문 날짜와 정리 완료 목록은 서버에서도 검사", () => {
  const body = tenantForm(fields);
  for (const patch of [{tenantName:" "},{tenantName:4},{officialCode:1234567890},{receivedOn:"2026-02-30"},
    {confirmedPastTenantIds:["000"]},{confirmedPastTenantIds:["001","001"]},{mapBounds:{...body.mapBounds, northLatitude:1}},
    {mapBounds:{...body.mapBounds, satellite:1}},{mapBounds:{...body.mapBounds, eastLongitude:127.12345678}}]) {
    assert.throws(() => request(central,"tenantCreate",{key,body:{...body,...patch}}), {status:400});
  }
  assert.equal(request(central,"tenantEdit",{params:area,body:{expectedVersion:3,tenantName:"가람시"}}).method, "PATCH");
  assert.throws(() => request(central,"tenantEdit",{params:area,body:{...body,expectedVersion:0}}), {status:400});
  assert.throws(() => request(central,"tenantIssue",{params:area,body:{managerName:" ",expectedVersion:1}}), {status:400});
  assert.throws(() => request(central,"tenantList",{query:{keyword:"가".repeat(51)}}), {status:400});
});

test("TNT-21·22 수락 공문은 쌍으로만, 반려 사유는 선택 입력하고 다른 필드를 전송하지 않는다", () => {
  const document = {documentNo:"공문 3",receivedOn:"2026-12-28"};
  assert.equal(request(central,"activationAccept",{params,body:document}).path,
    "/central/tenant/activation-requests/"+id+"/acceptances");
  assert.deepEqual(request(central,"activationAccept",{params,body:{}}).body,{});
  for (const body of [{documentNo:"단독"}, {receivedOn:document.receivedOn}, {...document,receivedOn:"2026-13-01"}]) {
    assert.throws(() => request(central,"activationAccept",{params,body}), {status:400});
  }
  assert.equal(request(central,"activationReject",{params,body:{}}).path,
    "/central/tenant/activation-requests/"+id+"/rejections");
  assert.throws(() => request(central,"activationReject",{params,body:{rejectReason:" "}}), {status:400});
  assert.throws(() => request(central,"activationReject",{params,body:{tenantId:"007"}}), {status:400});
});

const check = {requestType:"ACTIVATE", checkedAt:row.submittedAt, isPassed:true, isMigrationTarget:false,
  items:["PASS_PRODUCT","STATION","BIKE","DRIVER","OPERATION_POLICY","MIGRATION_READY"].map(itemCode =>
    ({itemCode,result:itemCode === "MIGRATION_READY" ? "NOT_APPLICABLE" : "MET", nextAction:"NONE"}))};
const failed = {...check,isPassed:false,items:check.items.map(item => item.itemCode === "BIKE"
  ? {...item,result:"NOT_MET",reasonCode:"NO_RENTABLE_STATION",nextAction:"PREPARE_AND_RECHECK"} : item)};
test("활성화 6개와 재개 5개 항목을 구분하고 누락·중복·모순된 체크를 성공으로 해석하지 않는다", () => {
  assert.ok(validCheck(check,"ACTIVATE"));
  assert.ok(validCheck({...check,requestType:"RESUME",items:check.items.slice(0,5)},"RESUME"));
  assert.equal(validCheck(check,"RESUME"), false);
  assert.equal(validCheck({...check,items:check.items.slice(1)},"ACTIVATE"), false);
  assert.equal(validCheck({...check,items:[...check.items,check.items[0]]},"ACTIVATE"), false);
  assert.equal(validCheck({...failed,isPassed:true},"ACTIVATE"), false);
});

test("제출 201·미통과 200, 수락 200·미통과 200과 거절·취소 상태를 따로 확인", () => {
  const submitted = {requestId:id,requestStatus:"PENDING",result:"SUBMITTED",check};
  assert.equal(submission(submitted,201,"ACTIVATE").requestId,id);
  assert.throws(() => submission(submitted,200,"ACTIVATE"));
  assert.equal(submission({result:"NOT_PASSED",check:failed},200,"ACTIVATE").requestId, undefined);
  const accepted = {...submitted,tenantId:"007",operationStatus:"ACTIVE",requestStatus:"ACCEPTED",result:"ACCEPTED"};
  assert.equal(decisionResult("activationAccept",row,accepted,200), undefined);
  assert.equal(decisionResult("activationAccept",row,{...accepted,result:"NOT_PASSED",requestStatus:"PENDING",check:failed},200),failed);
  assert.throws(() => decisionResult("activationAccept",row,{...accepted,tenantId:"008"},200));
  assert.throws(() => decisionResult("activationAccept",row,{...accepted,requestId:requestId()},200));
  assert.equal(decisionResult("activationReject",row,{requestId:id,tenantId:"007",requestStatus:"REJECTED"},200),undefined);
  assert.equal(decisionResult("ownActivationCancel",row,{requestId:id,requestStatus:"CANCELLED"},200),undefined);
  assert.throws(() => decisionResult("ownActivationCancel",row,{requestId:id,requestStatus:"PENDING"},200));
});

test("정책 확정 대기·확인 불가 시 서버가 준 점검 사유를 유지하고 제출·수락을 성공으로 처리하지 않는다", () => {
  for (const [reasonCode,result,nextAction] of [
    ["IMPORT_PENDING","NOT_MET","PREPARE_AND_RECHECK"],["IMPORT_UNKNOWN","UNKNOWN","CHECK_LINK_AND_RECHECK"],
  ]) {
    const blocked = {...check,isMigrationTarget:true,isPassed:false,items:check.items.map(item =>
      item.itemCode === "OPERATION_POLICY" ? {...item,reasonCode,result,nextAction} : {...item,result:"MET"})};
    const rejected = {result:"NOT_PASSED",check:blocked};
    const unsubmitted = submission(rejected,200,"ACTIVATE");
    assert.equal(unsubmitted.requestId,undefined);
    assert.equal(unsubmitted.check,blocked);
    const waiting = {...rejected,requestId:id,requestStatus:"PENDING",tenantId:row.tenantId};
    assert.equal(decisionResult("activationAccept",row,waiting,200),blocked);
    assert.throws(() => decisionResult("activationAccept",row,{...waiting,requestStatus:"ACCEPTED"},200));
  }
});

const ready = {...tenant, operationStatus:"READY", pendingRequest:null, availableActions:["PRECHECK","SUBMIT_REQUEST"]};
const retry = {requestType:"ACTIVATE", args:{params:area, body:{reason:"기존 요청 사유"}, key}};

test("기본 정보 재진입 시 원 요청의 사유와 재시도 버튼을 복원하고 신규 제출은 막는다", t => {
  const Module = require("node:module");
  const fs = require("node:fs");
  const path = require("node:path");
  const ts = require("typescript");
  const React = require("react");
  const {renderToStaticMarkup} = require("react-dom/server");
  const resolve = Module._resolveFilename;
  t.mock.method(Module, "_resolveFilename", function(name, ...args) {
    return resolve.call(this, name.startsWith("@/") ? path.resolve(__dirname, "../../src", name.slice(2)) : name, ...args);
  });
  require.extensions[".tsx"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    fileName:filename, compilerOptions:{module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022, jsx:ts.JsxEmit.ReactJSX},
  }).outputText, filename);
  t.after(() => { delete require.extensions[".tsx"]; });
  const {ActivationTools} = require("../../src/components/live/TenantRequests.tsx");
  const render = (profile,detail) => renderToStaticMarkup(React.createElement(ActivationTools,{profile,detail,retry}));
  const restored = render(local,ready);
  assert.match(restored,/기존 요청 사유/);
  assert.match(restored,/동일 요청 재시도/);
  assert.doesNotMatch(restored,/요청 제출/);
  assert.doesNotMatch(render({...local,tenantId:"008"},{...ready,tenantId:"008"}),/기존 요청 사유|동일 요청 재시도/);
  assert.doesNotMatch(render(local,{...ready,pendingRequest:row}),/기존 요청 사유|동일 요청 재시도/);
});

test("활성화 재시도는 최신 소속·권한·상태가 맞고 대기 요청이 없을 때만 원문과 원래 키를 사용한다", () => {
  const {canRetryActivation} = require("../../src/lib/admin/tenants.ts");
  assert.ok(canRetryActivation(local,ready,retry));
  const replay = request(local,"ownActivationSubmit",retry.args);
  assert.equal(replay.key,key);
  assert.deepEqual(replay.body,{reason:"기존 요청 사유"});
  for (const patch of [{tenantId:"008"}, {sessionType:"READY_CHECK_PENDING"}, {roleCode:"TENANT_GENERAL"}])
    assert.equal(canRetryActivation({...local,...patch},ready,retry),false);
  for (const patch of [{tenantId:"008"}, {pendingRequest:row}, {pendingRequest:undefined}, {pendingRequest:{}},
    {operationStatus:"PAUSED"}, {operationStatus:"ACTIVE"}, {availableActions:["PRECHECK"]}])
    assert.equal(canRetryActivation(local,{...ready,...patch},retry),false);
  assert.ok(canRetryActivation(local,{...ready,operationStatus:"PAUSED"},{...retry,requestType:"RESUME"}));
});
