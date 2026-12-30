/* eslint-disable @typescript-eslint/no-require-imports */
// Only imported by the local browser checks. The two browser contexts share a mock Gateway.
const assert = require("node:assert/strict");
const now = "2026-12-28T10:30:00+09:00";
const uuid = /^\w{8}-\w{4}-7\w{3}-[89ab]\w{3}-\w{12}$/;
const requests = [], towns = [], keys = new Set();
let prechecks = 0, accepts = 0, issues = 0, rejectedName = false, heldSubmission;
function tenant(tenantId, tenantName, operationStatus) {
  return {tenantId, tenantName, operationStatus, officialCode:tenantId.padStart(10,"0"), registeredAt:now,
    deploymentStatus:"COMPLETED", masterIssuanceStatus:operationStatus === "REGISTERED" ? "NOT_ISSUED" : "ISSUED",
    mapBounds:{southLatitude:35,northLatitude:36,westLongitude:127,eastLongitude:128}, version:1,
    appliedNo:1, latestChangeNo:1, reservation:null,
    flags:{isAccountManageAllowed:true,isPolicySaveAllowed:true}};
}
function check(passed) {
  const items = ["OPERATION_POLICY","PASS_PRODUCT","STATION","BIKE","DRIVER","MIGRATION_READY"].map(itemCode => {
    const failed = itemCode === "BIKE" && !passed;
    return {itemCode,source:"station",result:failed ? "NOT_MET" : "MET",measuredCount:failed ? 0 : 1,
      reasonCode:failed ? "NO_RENTABLE_STATION" : null,nextAction:failed ? "PREPARE_AND_RECHECK" : "NONE"};
  });
  return {requestType:"ACTIVATE",isPassed:passed,checkedAt:now,isMigrationTarget:true,items};
}
function policyFailure(reasonCode) {
  const response = check(true);
  response.isPassed = false;
  const item = response.items.find(i => i.itemCode === "OPERATION_POLICY");
  Object.assign(item, {source:"policy", reasonCode,
    result:reasonCode === "IMPORT_PENDING" ? "NOT_MET" : "UNKNOWN",
    nextAction:reasonCode === "IMPORT_PENDING" ? "PREPARE_AND_RECHECK" : "CHECK_LINK_AND_RECHECK"});
  return response;
}
function handleTenant({req,url,body,send,actor}) {
  const route = /^\/api\/(central|admin)\/tenant(\/.*)$/.exec(url.pathname);
  if (!route) return false;
  const [,area,path] = route;
  const local = area === "admin", {roleCode,tenantId} = actor.data;
  assert.ok(roleCode.startsWith(local ? "TENANT_" : "CENTRAL_"));
  assert.equal(req.headers["x-tenant-id"],undefined);
  if (req.method !== "GET") assert.ok(roleCode.endsWith("_MASTER"));
  const pending = id => requests.find(r => r.tenantId === id && r.status === "PENDING");
  const ok = (data,status=200) => { send({data},status); return true; };
  const list = rows => {
    const filtered = rows.filter(row => ["operationStatus","tenantId","requestType","status","hasPendingRequest"].every(
      k => !url.searchParams.has(k) || String(row[k]) === url.searchParams.get(k)));
    send({data:filtered,page:{nextCursor:null,size:filtered.length}});
    return true;
  };
  if (req.method === "POST" && (path === "/tenants" || path.endsWith("/activation-requests"))) {
    const key = req.headers["idempotency-key"];
    assert.match(key,uuid);
    assert.ok(!keys.has(key), "duplicate submission");
    keys.add(key);
  }
  if (path === "/tenants" && req.method === "GET") {
    const keyword = url.searchParams.get("keyword") ?? "";
    return list(towns.filter(t => t.tenantName.includes(keyword)).map(t => ({...t,hasPendingRequest:!!pending(t.tenantId)})));
  }
  if (path === "/duplicate-checks" && req.method === "POST") {
    const matches = towns.filter(t => t.tenantId !== body.excludeTenantId &&
      (t.tenantName === body.tenantName || t.officialCode === body.officialCode));
    return ok({result:matches.length ? "BLOCKED" : "NONE",matches});
  }
  if (path === "/tenants" && req.method === "POST") {
    assert.deepEqual(body.confirmedPastTenantIds,[]);
    assert.equal(body.officialCode,"0000000012");
    const created = {...tenant("012",body.tenantName,"REGISTERED"),mapBounds:body.mapBounds,
      deploymentStatus:"WAITING",registrationDocument:{documentNo:body.documentNo,receivedOn:body.receivedOn}};
    towns.push(created);
    return ok({...created,isDeploymentRequested:false},201);
  }
  const [, resource, id, action] = path.split("/");
  if (resource === "tenants") {
    const town = towns.find(t => t.tenantId === id);
    if (!town || (local && id !== tenantId)) return false;
    const waiting = pending(id);
    if (req.method === "GET" && !action) {
      const availableActions = local ? (waiting ? ["CANCEL_REQUEST"] : ["PRECHECK","SUBMIT_REQUEST"]) : ["EDIT_INFO"];
      if (!local && town.masterIssuanceStatus === "NOT_ISSUED" && town.deploymentStatus === "COMPLETED")
        availableActions.push("ISSUE_MASTER");
      return ok({...town,availableActions,pendingRequest:waiting ?? null});
    }
    if (req.method === "GET" && action === "operation-histories")
      return list([{historyId:1,operationType:"REGISTER",actorRole:"CENTRAL_MASTER",createdAt:now,documentNo:"확인용 공문"}]);
    if (req.method === "PATCH" && !action) {
      assert.equal(body.expectedVersion,town.version);
      town.tenantName = body.tenantName;
      town.version++;
      return ok({...town,isChanged:true});
    }
    if (req.method !== "POST") return false;
    if (action === "master-issuances") {
      assert.equal(body.expectedVersion,town.version);
      assert.equal(town.masterIssuanceStatus,"NOT_ISSUED");
      if (body.managerName === "거절이름") {
        assert.equal(rejectedName,false);
        rejectedName = true;
        town.version += 2;
        send({code:"TNT_MANAGER_NAME_REJECTED",message:"담당자 이름을 확인해 주세요."},400);
        return true;
      }
      issues++;
      town.masterIssuanceStatus = "ISSUED";
      return ok({result:"CREATED",masterIssuanceStatus:"ISSUED",loginId:"test-issued",version:++town.version,
        temporaryPassword:"fixture-only",temporaryExpiresAt:now});
    }
    if (action === "readiness-checks") {
      assert.equal(body,"");
      return ok(check(++prechecks > 1));
    }
    if (action !== "activation-requests") return false;
    assert.equal(waiting,undefined);
    assert.ok(body.reason.trim());
    if (body.reason === "정책 정정 중") {
      heldSubmission = () => ok({result:"NOT_PASSED",requestId:null,requestStatus:null,check:policyFailure("IMPORT_PENDING")});
      return true;
    }
    const requestId = "01900001-0000-7000-8000-" + String(requests.length+1).padStart(12,"0");
    requests.unshift({requestId,tenantId:id,tenantName:town.tenantName,requestType:"ACTIVATE",status:"PENDING",
      submittedAt:now,reason:body.reason,submittedBy:"test-town",submittedCheck:{isPolicyReady:true,passCount:1,
        returnStationCount:1,rentableStationCount:1,driverCount:1,migrationCheck:"PASS"}});
    return ok({result:"SUBMITTED",requestId,requestStatus:"PENDING",check:check(true)},201);
  }
  if (resource !== "activation-requests") return false;
  const rows = requests.filter(r => !local || r.tenantId === tenantId);
  if (!id && req.method === "GET") return list(rows);
  const row = rows.find(r => r.requestId === id);
  if (!row) return false;
  if (req.method === "GET" && !action) return ok({...row,currentCheck:row.status === "PENDING" ? check(true) : null});
  if (req.method !== "POST" || row.status !== "PENDING") return false;
  const town = towns.find(t => t.tenantId === row.tenantId);
  if (action === "acceptances" && !local) {
    if (++accepts === 1) return ok({result:"NOT_PASSED",requestId:id,requestStatus:"PENDING",
      tenantId:row.tenantId,operationStatus:town.operationStatus,check:check(false)});
    if (accepts === 2) return ok({result:"NOT_PASSED",requestId:id,requestStatus:"PENDING",
      tenantId:row.tenantId,operationStatus:town.operationStatus,check:policyFailure("IMPORT_UNKNOWN")});
    row.status = "ACCEPTED";
    town.operationStatus = "ACTIVE";
    row.acceptedCheck = {migrationCheck:"PASS"};
    row.handledAt = now;
    return ok({result:"ACCEPTED",requestId:id,requestStatus:row.status,tenantId:row.tenantId,
      operationStatus:town.operationStatus,appliedNo:2,appliedAt:now,check:check(true)});
  }
  if (action === "rejections" && !local) {
    row.rejectReason = body.rejectReason;
    row.status = "REJECTED";
  } else if (action === "cancellations" && local) {
    assert.equal(body,"");
    row.status = "CANCELLED";
  } else return false;
  row.handledAt = now;
  return ok({requestId:id,requestStatus:row.status,handledAt:now,
    ...(!local && {tenantId:row.tenantId,operationStatus:town.operationStatus})});
}

async function checkTenants({browser,origin,errors,watchPage,heading,workspaceLogin}) {
  towns.splice(0, towns.length, tenant("007","가람시","READY"),tenant("011","한울군","REGISTERED"));
  requests.length = 0;
  keys.clear();
  accepts = issues = prechecks = 0;
  const central = await browser.newContext({baseURL:origin});
  const local = await browser.newContext({baseURL:origin,viewport:{width:390,height:844}});
  const button = (root,name) => root.getByRole("button",{name,exact:true});
  const text = (root,value) => root.getByText(value,{exact:true}).waitFor();
  const click = (root,name) => button(root,name).click();
  try {
    const page = await watchPage(central,errors,(path,status) =>
      path === "/internal/admin/run" && status === 400 && rejectedName && !issues);
    const town = await watchPage(local,errors);
    await page.goto("/login");
    await workspaceLogin(page,origin,"master","CENTRAL_MASTER","/national","전국 운영 현황");
    await page.goto("/national/tenants");
    await heading(page,"참여 지자체");
    const dialog = page.getByRole("dialog");
    const board = page.locator(".live");
    await button(board,"가람시").waitFor();
    await click(board,"지자체 등록");
    for (const [field,value] of Object.entries({tenantName:"해솔시",officialCode:"0000000012",documentNo:"확인용 공문",
      receivedOn:"2026-12-25",southLatitude:"35",northLatitude:"36",westLongitude:"127",eastLongitude:"128"}))
      await dialog.locator('[name="'+field+'"]').fill(value);
    await click(dialog,"중복 확인");
    await click(dialog,"등록");
    await text(dialog,"지자체 번호 012로 등록했습니다.");
    await text(board.locator("tbody"),"해솔시");
    await click(dialog,"닫기");
    await text(dialog,"해솔시 · 012");
    await click(dialog,"정보 수정");
    await dialog.locator('[name="tenantName"]').fill("해솔광역시");
    await click(dialog,"중복 확인");
    await click(dialog,"변경 저장");
    await text(dialog,"지자체 정보를 변경했습니다.");
    await text(board.locator("tbody"),"해솔광역시");
    await click(dialog,"닫기");
    await text(dialog,"해솔광역시 · 012");
    await click(dialog,"작업 이력");
    await text(dialog,"확인용 공문");
    await click(dialog,"닫기");
    await click(board,"한울군");
    await click(dialog,"대표 계정 발급");
    await dialog.getByLabel("대표 관리자 이름").fill("거절이름");
    await click(dialog,"발급");
    await text(dialog,"담당자 이름을 확인해 주세요.");
    assert.ok(await button(dialog,"발급").isDisabled());
    await click(dialog,"닫기");
    await click(dialog,"대표 계정 발급");
    await dialog.getByLabel("대표 관리자 이름").fill("김가람");
    await click(dialog,"발급");
    await text(dialog,"대표 계정을 발급했습니다.");
    assert.equal(await dialog.getByText("fixture-only",{exact:true}).count(),0);
    await click(dialog,"닫기");
    await text(dialog,"발급 완료");
    await click(dialog,"닫기");
    assert.equal(issues,1);
    await town.goto("/login");
    await workspaceLogin(town,origin,"town","TENANT_MASTER","/seoul","현장 운영");
    const localDialog = town.getByRole("dialog");
    const submit = async reason => {
      await town.goto("/seoul/preparation");
      await heading(town,"운영 준비");
      await click(town,"사전 점검");
      if (!requests.length) {
        await text(town,"활성화 점검 · 미통과");
        await click(town,"사전 점검");
      }
      await text(town,"활성화 점검 · 통과");
      if (!requests.length) {
        await town.getByLabel("요청 사유").fill("정책 정정 중");
        const submission = town.waitForRequest(req => req.url().endsWith("/internal/admin/run") &&
          req.postDataJSON().command === "ownActivationSubmit");
        await click(town,"요청 제출");
        await submission;
        try {
          for (const name of ["작업 이력","새로고침","활성화·재개 요청","요청 제출"])
            assert.ok(await button(town,name).isDisabled(),name);
        } finally {
          for (let n=0; !heldSubmission && n<100; n++) await new Promise(resolve=>setTimeout(resolve,20));
          assert.ok(heldSubmission);
          heldSubmission();
          heldSubmission = undefined;
        }
        await town.getByText(/요청이 접수되지 않았습니다/).waitFor();
        await town.getByText(/최신 이관 정책 확정 필요/).waitFor();
        assert.equal(requests.length,0);
        assert.equal(await button(town,"요청 제출").count(),0);
        await click(town,"사전 점검");
        await text(town,"활성화 점검 · 통과");
      }
      await town.getByLabel("요청 사유").fill(reason);
      await button(town,"요청 제출").evaluate(button => { button.click(); button.click(); });
      await text(town,"활성화 요청이 접수되었습니다.");
    };
    await submit("취소 테스트");
    await click(town,"접수한 요청 상세");
    await text(town.locator(".live tbody"),"상세");
    await click(localDialog,"요청 취소");
    await click(localDialog,"요청 취소 확인");
    await text(localDialog,"요청 취소 처리가 완료되었습니다.");
    await text(localDialog,"취소");
    await click(localDialog,"닫기");
    await text(town.locator(".live tbody"),"취소");

    // Lose the response before delivery, then after the real BFF accepts the same request.
    await town.goto("/seoul/preparation");
    await click(town,"사전 점검");
    await text(town,"활성화 점검 · 통과");
    const reason = "응답 미확인 복구";
    await town.getByLabel("요청 사유").fill(reason);
    const path = "**/internal/admin/run";
    const attempts = [];
    let details = 0;
    const intercept = async route => {
      const input = route.request().postDataJSON();
      if (input.command === "ownTenant") details++;
      if (input.command !== "ownActivationSubmit") return route.continue();
      assert.equal(input.params.tenantId,"007");
      assert.match(input.key,uuid);
      assert.deepEqual(input.body,{reason});
      attempts.push({key:input.key,details});
      if (attempts.length === 1)
        return route.fulfill({json:{httpStatus:201,data:{result:"SUBMITTED"}}});
      if (attempts.length === 3) {
        const result = await route.fetch();
        assert.equal((await result.json()).httpStatus,201);
      }
      return route.fulfill({status:201,contentType:"application/json",body:"{"});
    };
    await town.route(path,intercept);
    try {
      await click(town,"요청 제출");
      await button(town,"동일 요청 재시도").waitFor();
      await click(town,"작업 이력");
      await text(town,"확인용 공문");
      await click(town,"기본 정보");
      await button(town,"동일 요청 재시도").waitFor();
      assert.ok(details>0);
      await click(town,"새로고침");
      await button(town,"동일 요청 재시도").waitFor();
      await click(town,"활성화·재개 요청");
      await text(town.locator(".live tbody"),"취소");
      await click(town,"운영 준비 현황");
      await button(town,"동일 요청 재시도").waitFor();
      assert.equal(await town.getByLabel("요청 사유").inputValue(),reason);
      assert.ok(await town.getByLabel("요청 사유").isDisabled());
      assert.equal(attempts.length,1);
      for (let n=2; n<=3; n++) {
        const before = details;
        const response = town.waitForResponse(r => r.url().endsWith("/internal/admin/run") &&
          r.request().postDataJSON().command === "ownActivationSubmit");
        await click(town,"동일 요청 재시도");
        await response;
        await town.getByText("서버 응답을 확인할 수 없습니다.",{exact:true}).waitFor();
        assert.equal(attempts.length,n);
        assert.equal(attempts[n-1].key,attempts[0].key);
        assert.ok(attempts[n-1].details>before);
      }
      await click(town,"동일 요청 재시도");
      await button(town,"대기 요청 상세").waitFor();
      assert.equal(attempts.length,3);
      assert.equal(requests.length,2);
      assert.equal(await button(town,"동일 요청 재시도").count(),0);
      assert.equal(await button(town,"요청 제출").count(),0);
      await click(town,"대기 요청 상세");
      await text(localDialog,reason);
      await click(localDialog,"요청 취소");
      await click(localDialog,"요청 취소 확인");
      await text(localDialog,"요청 취소 처리가 완료되었습니다.");
      await click(localDialog,"닫기");
      await town.locator(".live tbody").getByText("취소",{exact:true}).nth(1).waitFor();
      await click(town,"운영 준비 현황");
      await click(town,"사전 점검");
      await text(town,"활성화 점검 · 통과");
      assert.equal(await town.getByLabel("요청 사유").inputValue(),"");
      console.log("PASS tenant retry after history, refresh and malformed 201, saved body and key, pending blocks duplicate");
    } finally { await town.unroute(path,intercept); }

    for (const action of ["반려","수락"]) {
      await submit(action+" 테스트");
      await page.goto("/national/tenants?view=activation");
      await heading(page,"참여 지자체");
      await click(board.getByRole("row").filter({hasText:"대기"}),"상세");
      await click(dialog,action);
      if (action === "반려") await dialog.getByLabel("반려 사유 (선택)").fill("추가 점검 필요");
      await click(dialog,action+" 확인");
      if (action === "수락") {
        await text(dialog,"다시 점검한 결과 미통과하여 요청이 대기로 유지됩니다.");
        await click(dialog,"수락");
        await click(dialog,"수락 확인");
        await dialog.getByText(/최신 이관 정책의 확정 여부 확인 불가/).waitFor();
        const waiting = requests[0].requestId;
        assert.equal(requests[0].status,"PENDING");
        assert.equal(towns[0].operationStatus,"READY");
        await click(dialog,"최신 상태 확인");
        await text(dialog,"활성화 점검 · 통과");
        assert.equal(accepts,2);
        assert.equal(requests[0].requestId,waiting);
        await click(dialog,"수락");
        await click(dialog,"수락 확인");
      }
      await text(dialog,action+" 처리가 완료되었습니다.");
      await text(dialog,action);
      await click(dialog,"닫기");
      await text(board.locator("tbody"),action);
    }
    assert.deepEqual(requests.map(r=>r.status),["ACCEPTED","REJECTED","CANCELLED","CANCELLED"]);
    assert.equal(towns[0].operationStatus,"ACTIVE");
    assert.equal(accepts,3);
    console.log("PASS tenant registration, edit, issuance, history, mobile readiness, cancel, reject, recheck, accept");
  } finally { await local.close(); await central.close(); }
}
module.exports = {handleTenant,checkTenants};
