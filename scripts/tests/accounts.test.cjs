/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { accountCommands, staffActions, staffReceiptResult, staffRequest, validCredentialResult, visibleStaff } = require("../../src/lib/admin/accounts.ts");
const { requestFor, uuid7 } = require("../../src/lib/admin/commands.ts");
const { requestId } = require("../../src/lib/admin/client.ts");

const actor = roleCode => ({ roleCode, tenantId: roleCode.startsWith("TENANT_") ? "007" : null, sessionType: "NORMAL" });
const local = actor("TENANT_MASTER");
const central = actor("CENTRAL_MASTER");
const root = actor("ROOT");
const id = requestId();
const key = requestId();
const member = { accountId: id, roleCode: "TENANT_GENERAL", status: "ACTIVE", stateVersion: 0, tenantId: "007" };
const request = (profile, name, args = {}) => requestFor(accountCommands[name], profile, args);

test("GENERAL은 조회만 가능하며 기사 조회와 계정 변경은 담당 MASTER에 한정", () => {
  for (const [role, group] of [["CENTRAL_GENERAL", "centralStaff"], ["TENANT_GENERAL", "adminStaff"]]) {
    const profile = actor(role);
    assert.equal(request(profile, group + "List").method, "GET");
    assert.equal(request(profile, group + "Detail", { params: { accountId: id } }).method, "GET");
    for (const action of ["Issue", "Reissue", "Resume", "Stop", "Result"]) {
      assert.throws(() => request(profile, group + action), { status: 403 });
    }
    assert.throws(() => request(profile, "driverList"), { status: 403 });
  }
  assert.throws(() => request(local, "centralStaffList"), { status: 403 });
  assert.throws(() => request(local, "adminStaffList", { query: { tenantId: "003" } }), { status: 403 });
  assert.throws(() => request(central, "opsStaffList"), { status: 403 });
  assert.throws(() => request(actor("ACCOUNT_OPERATOR"), "masterIssue"), { status: 403 });
});

test("상세에 따른 처리 제한 및 상태 버전 0 보존", () => {
  const args = staffRequest("adminStaff", "Stop", member, {}, key);
  assert.equal(request(local, args.command, args.args).body.expectedStateVersion, 0);
  assert.ok(staffActions(local, member).stop);
  assert.equal(staffActions(local, { ...member, tenantId: "008" }).reissue, false);
  const master = staffActions(central, { ...member, roleCode: "TENANT_MASTER" });
  assert.equal(master.stop, false);
  assert.equal(master.replace, true);
  const billing = staffActions(central, { ...member, roleCode: "BILLING_OPERATOR", tenantId: null });
  assert.equal(billing.replace, false);
  assert.equal(billing.reissue, true);
  assert.equal(staffActions(local, { ...member, stopReason: "TERMINATED" }).reissue, false);
});

test("발급은 UUIDv7로 처리 결과 조회, 중앙 MASTER 최초 발급은 이름만 전송", () => {
  assert.match(key, uuid7);
  const fields = { name: "발급대상", phone: "01000000000", roleCode: "BILLING_OPERATOR" };
  const { command, args, check } = staffRequest("centralStaff", "Issue", undefined, fields, key);
  assert.deepEqual(request(central, command, args).body, { issueRequestId: key, roleCode: fields.roleCode, name: fields.name });
  assert.equal(request(central, check.command, check.args).path, "/central/account/staff-requests/" + key + "?action=ISSUE_ADMIN");
  const master = staffRequest("master", "Issue", undefined, fields, key);
  assert.deepEqual(request(root, master.command, master.args).body, { name: fields.name });
  assert.equal(master.check, undefined);
});

test("기사 변경, 재개, 비밀번호 재발급과 결과 조회 계약", () => {
  const driver = { driverId: id, name: "홍길동", currentStopRequestId: key, status: "STOPPED" };
  const issue = staffRequest("driver", "Issue", undefined, { name: driver.name, phone: "01000000000" }, key);
  assert.equal(request(local, issue.check.command, issue.check.args).path, "/admin/account/staff-requests/" + key + "?action=ISSUE_DRIVER");
  const resume = staffRequest("driver", "Resume", driver, {}, key);
  assert.deepEqual(request(local, resume.command, resume.args).body, { stopRequestId: key });
  const update = staffRequest("driver", "Edit", driver, { name: driver.name, phone: "01011111111" }, key);
  assert.deepEqual(request(local, update.command, update.args).body, { phone: "01011111111" });
  const { command, args, check } = staffRequest("driver", "Reissue", driver, { reason: "비밀번호 분실" }, key);
  assert.deepEqual(request(local, command, args).body, { changeRequestId: key, reason: "비밀번호 분실" });
  assert.equal(request(local, check.command, check.args).path, "/admin/account/staff-requests/" + key + "?action=REISSUE&targetAccountId=" + id);
  assert.throws(() => request(local, command, { ...args, body: { ...args.body, action: "REPLACE" } }), { status: 400 });
  assert.equal(accountCommands.driverStop, undefined);
});

test("계정 명령 31개는 지자체 명령과 분리하고 관리자 7개 역할 중 허용된 역할만 접근", () => {
  const permissions = {
    CENTRAL_MASTER: 8, CENTRAL_GENERAL: 3, TENANT_MASTER: 14, TENANT_GENERAL: 2,
    ROOT: 9, ACCOUNT_OPERATOR: 0, BILLING_OPERATOR: 0,
  };
  assert.equal(Object.keys(accountCommands).length, 31);
  for (const [role, total] of Object.entries(permissions)) {
    const user = actor(role);
    assert.equal(Object.values(accountCommands).filter(c => c.roles.includes(role)).length, total);
    for (const [name, command] of Object.entries(accountCommands)) {
      assert.match(command.path, /^\/(ops|central|admin)\/account\//);
      if (!command.roles.includes(role)) assert.throws(() => request(user, name), {status:403});
      for (const sessionType of ["READY_CHECK_PENDING", "FIRST_CHANGE_RESTRICTED"]) {
        assert.throws(() => request({...user, sessionType}, name), {status:403});
      }
    }
  }
});

test("지자체 상세·목록과 중앙·운영 계정 응답에서 권한 밖 대상 및 지자체 혼합 차단", () => {
  const base = {...member, name:"홍길동", loginId:"test", issuedAt:"2026-12-01T01:00:00Z", isChangeRequired:false};
  const summary = {...base, tenantId:undefined};
  assert.equal(visibleStaff(local, "adminStaff", summary), true);
  assert.equal(visibleStaff(local, "adminStaff", summary, true), false);
  assert.equal(visibleStaff(local, "adminStaff", base, true), true);
  assert.equal(visibleStaff(local, "adminStaff", {...base, tenantId:"008"}, true), false);
  const general = actor("TENANT_GENERAL");
  assert.equal(visibleStaff(general, "adminStaff", base), false);
  const master = {...base, roleCode:"TENANT_MASTER"};
  assert.equal(visibleStaff(general, "adminStaff", master, true), true);
  assert.equal(visibleStaff(actor("CENTRAL_GENERAL"), "centralStaff", master), true);
  assert.equal(visibleStaff(central, "centralStaff", {...master, tenantId:null}), false);
  const billing = {...summary, roleCode:"BILLING_OPERATOR"};
  assert.equal(visibleStaff(central, "centralStaff", billing), true);
  assert.equal(visibleStaff(actor("CENTRAL_GENERAL"), "centralStaff", billing), false);
  assert.equal(visibleStaff(root, "opsStaff", billing), false);
  assert.equal(visibleStaff(root, "opsStaff", {...summary, roleCode:"ACCOUNT_OPERATOR"}), true);
  const driver = {...summary, accountId:undefined, driverId:id, roleCode:undefined, phone:"01000000000"};
  assert.equal(visibleStaff(local, "driver", driver), true);
  assert.equal(visibleStaff(local, "driver", {...driver, roleCode:"ROOT"}), false);
  assert.equal(visibleStaff(local, "driver", {...driver, accountId:id}), false);
  assert.equal(visibleStaff(local, "driver", {...driver, tenantId:"008"}), false);
  assert.equal(visibleStaff(general, "driver", driver), false);
});

test("계정 목록은 커서와 백엔드 필터만 전달하고 중앙 선택 지자체를 라우팅 헤더와 구분", () => {
  const query = {name:"민", loginId:"tnt_", tenantId:"008", roleCode:"TENANT_MASTER", status:"ACTIVE", cursor:"a+b=/", size:10};
  const result = request(central, "centralStaffList", {query});
  assert.equal(result.filterTenant, "008");
  assert.equal(result.tenantId, undefined);
  assert.equal(result.path, "/central/account/admins?" + new URLSearchParams(query));
  assert.equal(request(central, "tenantMasterDetail", {params:{tenantId:"008"}}).path, "/central/account/tenant-masters/008");
  assert.equal(request(local, "driverList", {query:{status:"STOPPING"}}).path, "/admin/account/drivers?status=STOPPING");
  for (const bad of [{size:0}, {size:101}, {size:1.5}, {name:" "}, {loginId:"a".repeat(41)},
    {roleCode:"ROOT"}, {tenantId:"000"}, {status:"STOPPING"}, {sort:"asc"}, {cursor:true}]) {
    assert.throws(() => request(central, "centralStaffList", {query:bad}), {status:400});
  }
});

test("중지된 계정은 비밀번호를 변경하지 않고 정상적인 관리자 중지 건만 재개", () => {
  const stopped = {...member, status:"STOPPED", stopReason:"ADMIN"};
  assert.deepEqual(staffActions(local, stopped), {stop:false, resume:true, reissue:false, replace:false, edit:false});
  for (const stateVersion of [undefined, null, "0", -1, 1.1, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(staffActions(local, {...stopped, stateVersion}).resume, false);
    assert.throws(() => request(local, "adminStaffResume", {
      params:{accountId:id}, body:{expectedStateVersion:stateVersion},
    }), {status:400});
  }
  const driver = {driverId:id, status:"STOPPED", stopReason:"ADMIN", currentStopRequestId:key};
  assert.deepEqual(staffActions(local, driver), {stop:false, resume:true, reissue:false, replace:false, edit:true});
  assert.equal(staffActions(local, {...driver, currentStopRequestId:null}).resume, false);
  for (const change of [{tenantId:"008"}, {status:"STOPPING"}, {stopReason:"TERMINATED"}, {accountId:id}, {roleCode:"TENANT_GENERAL"}]) {
    assert.ok(Object.values(staffActions(local, {...driver, ...change})).every(v => !v));
  }
  assert.equal(request(local, "driverStopResult", {params:{driverId:id}}).path, "/admin/account/drivers/" + id + "/stop-result");
});

test("발급·교체·기사 변경의 이름·사유·전화번호·버전·요청 번호를 API 호출 전 검증", () => {
  const issue = {name:"홍길동", issueRequestId:key, roleCode:"CENTRAL_GENERAL"};
  for (const change of [{name:"강"}, {name:"\n변경"}, {name:"자".repeat(31)}, {issueRequestId:"bad"}, {roleCode:"CENTRAL_MASTER"}]) {
    assert.throws(() => request(central, "centralStaffIssue", {body:{...issue, ...change}}), {status:400});
  }
  for (const body of [{}, {name:"김"}, {phone:"010-0000-0000"}, {phone:1011111111}, {name:"홍길동", phone:null}]) {
    assert.throws(() => request(local, "driverEdit", {params:{driverId:id}, body}), {status:400});
  }
  const reissue = {action:"REISSUE", reason:"임시 비밀번호 분실", changeRequestId:key};
  for (const change of [{newName:"홍길동"}, {reason:"분실"}, {reason:"a".repeat(201)}, {action:"REPLACE"}, {changeRequestId:null}]) {
    assert.throws(() => request(local, "adminStaffReissue", {params:{accountId:id}, body:{...reissue, ...change}}), {status:400});
  }
  assert.throws(() => request(local, "driverDetail", {params:{driverId:"wrong"}}), {status:400});
  assert.throws(() => request(local, "driverResume", {params:{driverId:id}, body:{stopRequestId:"wrong"}}), {status:400});
  assert.throws(() => staffRequest("driver", "Edit", {name:"홍길동", phone:"01012345678"}, {name:"홍길동", phone:"01012345678"}, key), /수정할 내용/);
  assert.throws(() => staffRequest("driver", "Issue", undefined, {name:"배송기사", phone:"공백"}, key), /연락처/);
  assert.throws(() => staffRequest("master", "Replace", undefined, {name:"홍길동", reason:"    x"}, key), /사유/);
});

test("ROOT 발급과 변경 결과 조회는 중앙 MASTER와 계정 운영 담당자의 대상 번호를 구분", () => {
  const fields = {name:"교체담당", reason:"내부 인사이동"};
  const master = staffRequest("master", "Replace", undefined, fields, key);
  const replace = request(root, master.command, master.args);
  assert.equal(replace.path, "/ops/account/central-masters/reissues");
  assert.deepEqual(replace.body, {action:"REPLACE", newName:fields.name, reason:fields.reason, changeRequestId:key});
  assert.equal(request(root, master.check.command, master.check.args).path, "/ops/account/staff-requests/" + key + "?action=REPLACE");
  const operator = staffRequest("opsStaff", "Reissue", {...member, roleCode:"ACCOUNT_OPERATOR", tenantId:null}, fields, key);
  assert.deepEqual(request(root, operator.command, operator.args).body, {reason:fields.reason, changeRequestId:key});
  assert.equal(request(root, operator.check.command, operator.check.args).path,
    "/ops/account/staff-requests/" + key + "?action=REISSUE&targetAccountId=" + id);
  const params = {requestId:key};
  for (const query of [{action:"ISSUE_DRIVER"}, {action:"ISSUE_ADMIN", targetAccountId:id},
    {action:"REPLACE", targetAccountId:id}, {action:"REISSUE", targetAccountId:"bad"}]) {
    assert.throws(() => request(root, "opsStaffResult", {params, query}), {status:400});
  }
  assert.throws(() => request(central, "centralStaffResult", {params, query:{action:"REISSUE"}}), {status:400});
});

test("계정 명령 전체의 Gateway 메서드·경로와 화면에서 보낸 요청을 함께 검증", () => {
  const seen = new Set();
  const fields = { name: "새담당자", roleCode: "CENTRAL_GENERAL", phone: "01000000000", reason: "비밀번호 분실" };
  function check(profile, name, args, method, path) {
    const spec = request(profile, name, args);
    assert.equal(spec.method, method, name);
    assert.equal(spec.path, path, name);
    assert.equal(spec.tenantId, undefined);
    assert.equal(spec.key, undefined);
    seen.add(name);
  }
  function submit(profile, group, action, target, path, method = "POST") {
    const { command, args, check: receipt } = staffRequest(group, action, target, fields, key);
    check(profile, command, args, method, path);
    return receipt;
  }
  for (const [profile, group, role, prefix] of [
    [local, "adminStaff", "TENANT_GENERAL", "/admin/account"],
    [central, "centralStaff", "CENTRAL_GENERAL", "/central/account"],
    [root, "opsStaff", "ACCOUNT_OPERATOR", "/ops/account"],
  ]) {
    const collection = prefix + (profile === root ? "/operators" : "/admins");
    const item = collection + "/" + id;
    const target = { ...member, tenantId: profile.tenantId, roleCode: role };
    check(profile, group + "List", {}, "GET", collection);
    check(profile, group + "Detail", { params: { accountId: id } }, "GET", item);
    const receipt = submit(profile, group, "Issue", undefined, collection);
    check(profile, receipt.command, receipt.args, "GET", prefix + "/staff-requests/" + key + "?action=ISSUE_ADMIN");
    submit(profile, group, "Stop", target, item + "/stops");
    submit(profile, group, "Resume", { ...target, status: "STOPPED" }, item + "/resumes");
    submit(profile, group, "Reissue", target, item + "/reissues");
  }
  check(central, "tenantMasterDetail", { params: { tenantId: "123" } }, "GET", "/central/account/tenant-masters/123");
  submit(root, "master", "Issue", undefined, "/ops/account/central-masters");
  submit(root, "master", "Reissue", undefined, "/ops/account/central-masters/reissues");
  const collection = "/admin/account/drivers";
  const item = collection + "/" + id;
  const driver = { driverId: id, name: "배송기사", phone: "01011111111", currentStopRequestId: key };
  check(local, "driverList", {}, "GET", collection);
  check(local, "driverDetail", { params: { driverId: id } }, "GET", item);
  check(local, "driverStopResult", { params: { driverId: id } }, "GET", item + "/stop-result");
  submit(local, "driver", "Issue", undefined, collection);
  submit(local, "driver", "Edit", driver, item, "PATCH");
  submit(local, "driver", "Resume", driver, item + "/resumes");
  submit(local, "driver", "Reissue", driver, item + "/reissues");
  assert.deepEqual(seen, new Set(Object.keys(accountCommands)));
});

test("신규 발급은 자격과 만료 시각을 함께 검증하고 재조회·비공개 응답에는 임시 비밀번호를 허용하지 않는다", () => {
  const issued = {loginId:"staff", temporaryPassword:"fixture", temporaryExpiresAt:"2026-12-30T12:00:00+09:00"};
  const result = {...issued, result:"ISSUED"};
  assert.ok(validCredentialResult("master", "Issue", issued));
  assert.ok(validCredentialResult("driver", "Issue", result));
  assert.ok(validCredentialResult("centralStaff", "Issue", {...result, roleCode:"CENTRAL_GENERAL"}, "CENTRAL_GENERAL"));
  assert.ok(!validCredentialResult("centralStaff", "Issue", {...result, roleCode:"BILLING_OPERATOR"}, "CENTRAL_GENERAL"));
  assert.ok(!validCredentialResult("opsStaff", "Issue", {...result, roleCode:"ROOT"}));
  for (const change of [{temporaryExpiresAt:"bad"},{temporaryPassword:null},{loginId:{}},{result:"ALREADY_ISSUED"}])
    assert.equal(validCredentialResult("adminStaff", "Issue", {...result,...change}),false);
  assert.ok(validCredentialResult("adminStaff", "Issue", {loginId:"staff",result:"ALREADY_ISSUED"}));
  const done = {loginId:"staff",result:"DONE",isPasswordWithheld:true};
  assert.ok(validCredentialResult("driver","Reissue", done));
  assert.ok(validCredentialResult("driver","Reissue", {...done,isPasswordWithheld:false}));
  assert.ok(!validCredentialResult("driver","Reissue", {...done,...issued}));
  assert.ok(validCredentialResult("driver","Reissue", {...done,...issued,isPasswordWithheld:false}));
});

test("결과 확인 200에서 대상 일치와 미접수 여부를 확인하고 잘못된 응답으로 재제출을 허용하지 않는다", () => {
  const done = {result:"DONE",accountId:id,loginId:"staff",temporaryPassword:"fixture"};
  assert.deepEqual(staffReceiptResult(200,done,id),{result:"DONE",loginId:"staff"});
  assert.throws(() => staffReceiptResult(200,done,key));
  const empty = {result:"NOT_RECEIVED",accountId:null,loginId:null,name:null};
  assert.equal(staffReceiptResult(200,empty).result,"NOT_RECEIVED");
  assert.equal(staffReceiptResult(200,{...empty,result:"PROCESSING"}).result,"PROCESSING");
  assert.throws(() => staffReceiptResult(202,empty));
  assert.throws(() => staffReceiptResult(200,{...empty,accountId:id}));
  assert.throws(() => staffReceiptResult(200,{...done,loginId:{}}));
});

const { staffRecoveryTarget } = require("../../src/lib/admin/accounts.ts");
const pending = { group:"adminStaff", action:"Replace", targetId:id, requestId:key };
const details = { ...member, name:"원래대상", loginId:"target.staff", issuedAt:"2026-12-15", isChangeRequired:false };

test("복구하는 교체·재발급은 같은 번호의 관리 가능한 계정만 원래 대상으로 인정", () => {
  for (const action of ["Replace", "Reissue"]) {
    const recovery = {...pending,action};
    assert.ok(staffRecoveryTarget(local,recovery,details));
    for (const data of [null,undefined,{...details,accountId:key},{...details,tenantId:"006"},
      {...details,tenantId:null},{...details,status:"STOPPED"},{...details,roleCode:"TENANT_MASTER"}])
      assert.equal(staffRecoveryTarget(local,recovery,data),false);
    for (const profile of [central,root,actor("TENANT_GENERAL"),{...local,sessionType:"READY_CHECK_PENDING"}])
      assert.equal(staffRecoveryTarget(profile,recovery,details),false);
  }
});

test("복구하는 기사는 driverId를 대조하고 신규 발급·중앙 대표는 임의 상세에 연결하지 않음", () => {
  const recovery = {...pending,group:"driver",action:"Reissue"};
  const driver = { driverId:id, phone:"01000000000", name:"배송기사", loginId:"test.driver",
    status:"ACTIVE", issuedAt:"2026-12-15", isChangeRequired:false };
  assert.ok(staffRecoveryTarget(local,recovery,driver));
  assert.equal(staffRecoveryTarget(local,recovery,{...driver,driverId:key}),false);
  assert.equal(staffRecoveryTarget(local,recovery,details),false);
  assert.equal(staffRecoveryTarget(local,{...recovery,action:"Replace"},driver),false);
  assert.equal(staffRecoveryTarget(local,{...pending,action:"Issue",targetId:undefined},details),false);
  assert.equal(staffRecoveryTarget(root,{...pending,group:"master",targetId:undefined},details),false);
});

test("중앙 및 플랫폼 요청 복구 시 소속과 역할별 허용 동작을 재검증", () => {
  const action = "Reissue";
  const centralRequest = {...pending,action,group:"centralStaff"};
  const billing = {...details,roleCode:"BILLING_OPERATOR",tenantId:null};
  const operator = {...billing,roleCode:"ACCOUNT_OPERATOR"};
  assert.ok(staffRecoveryTarget(central,centralRequest,billing));
  assert.ok(staffRecoveryTarget(central,centralRequest,{...details,roleCode:"TENANT_MASTER"}));
  assert.ok(staffRecoveryTarget(root,{...pending,group:"opsStaff",action},operator));
  assert.equal(staffRecoveryTarget(central,{...centralRequest,action:"Replace"},billing),false);
  assert.equal(staffRecoveryTarget(root,{...pending,group:"opsStaff"},operator),false);
});
