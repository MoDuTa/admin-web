/* eslint-disable @typescript-eslint/no-require-imports */
// Only used by admin-browser.cjs against the loopback Gateway.
const assert = require("node:assert/strict");
const { setTimeout: sleep } = require("node:timers/promises");
const { handlePrice, checkPrice } = require("./price-browser.cjs");
const { handleTarget, checkTarget } = require("./target-browser.cjs");
const { handleIndependent, checkIndependent } = require("./independent-browser.cjs");
const { handleTenant, checkTenants } = require("./tenant-browser.cjs");
const { handleMileage, checkMileage, readyForNavigation } = require("./mileage-browser.cjs");
const { handlePayment, checkPayment, checkPaymentAccess } = require("./payment-browser.cjs");
const { handleReservations, checkReservations } = require("./tenant-reservations-browser.cjs");

const stamp = "2026-12-23T00:00:00Z";
const id = n => "019adc55-9131-7542-8901-" + String(n).padStart(12, "0");
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const list = (data, nextCursor = null) => ({data, page:{nextCursor,size:10}});
let issues = 0, edits = 0, failure = true;
const saved = new Set();
const reviews = new Map();
const profiles = {
  town: ["town.staff", "TENANT_GENERAL"],
  peer: ["peer.staff", "TENANT_GENERAL"],
  general: ["town.master", "TENANT_MASTER"],
  other: ["other.master", "TENANT_MASTER"],
  central: ["local.master", "TENANT_MASTER"],
  master: ["central.staff", "CENTRAL_GENERAL"],
  operator: ["platform.staff", "ACCOUNT_OPERATOR"],
};

// Only the recovery scenarios use these records. Count upstream writes and
// require an explicit query with the very same request ID before any replay.
const recovered = new Map();
function recoveryGateway(req, url, body, send) {
  const prefix = "/api/admin/account/staff-requests/";
  if (req.method === "GET" && url.pathname.startsWith(prefix)) {
    const entry = recovered.get(url.pathname.slice(prefix.length));
    assert.ok(entry);
    assert.deepEqual(Object.fromEntries(url.searchParams), {action:"ISSUE_ADMIN"});
    const result = entry.results.shift();
    assert.ok(result);
    send({data:result === "DONE" ? {result,...entry.account} : {result}});
    return true;
  }
  if (req.method !== "POST" || url.pathname !== "/api/admin/account/admins" || body.name === "신규담당") return false;
  const {issueRequestId:key,name} = body;
  assert.match(key,uuid);
  const results = {
    "응답유실":["PROCESSING","DONE"], "접수확인":["NOT_RECEIVED"], "원문확인":["NOT_RECEIVED"], "세션만료":["DONE"],
  };
  assert.ok(Object.hasOwn(results,name));
  if (!recovered.has(key)) {
    assert.ok(![...recovered.values()].some(entry => entry.account.name === name), "unexpected replacement ID");
    const account = {accountId:id(30+recovered.size),loginId:"recovered.staff",name};
    recovered.set(key,{body,account,results:results[name],writes:0});
  }
  const entry = recovered.get(key);
  assert.deepEqual(body,entry.body);
  entry.writes++;
  const replay = name === "접수확인" || name === "원문확인";
  if (replay && entry.writes === 1) {
    send({code:"ACC_RESULT_UNCONFIRMED"},503);
    return true;
  }
  assert.equal(entry.writes,replay ? 2 : 1);
  if (entry.writes === 2) assert.equal(entry.results.length,0);
  send({data:{result:"ISSUED",...entry.account,temporaryPassword:"Temp!Test123",temporaryExpiresAt:stamp}});
  return true;
}

async function handleAccounts({ req, url, actor, body, send }) {
  const { pathname:path, searchParams:query } = url;
  const { name, data:{tenantId} } = actor;
  if (name === "town" && recoveryGateway(req,url,body,send)) return true;
  if (path.startsWith("/api/central/account/tenant-masters/")) {
    assert.match(path, /\/[0-9]{3}$/);
    assert.ok(["master","central"].includes(name));
    assert.equal(req.method, "GET");
    send({data:{tenantId:path.split("/").at(-1), isIssued:true, name:"테스트 대표", loginId:"local.master"}});
    return true;
  }
  const driver = path.startsWith("/api/admin/account/drivers");
  const base = driver ? "/api/admin/account/drivers" : tenantId ? "/api/admin/account/admins" :
    name === "operator" ? "/api/ops/account/operators" : "/api/central/account/admins";
  if (path !== base && path !== base + "/" + id(1)) return false;
  const [loginId, roleCode] = profiles[name];
  const common = { isChangeRequired:false, status:"ACTIVE", issuedAt:stamp };
  if (driver) assert.equal(name, "town");
  const row = driver
    ? {...common, driverId:id(1), name:edits ? "수정기사" : "김기사", loginId:"test.driver", phone:"01000000000"}
    : {...common, accountId:id(1), name:"김담당", loginId, roleCode, ...(name === "central" && {tenantId:"007"})};
  if (req.method === "GET" && path === base) {
    assert.equal(query.get("size"), "10");
    if (name === "town" && !driver) {
      if (query.get("name") === "없음") { send(list([])); return true; }
      if (query.get("name") === "장애" && failure) {
        failure = false;
        send({code:"GWY_UPSTREAM_UNAVAILABLE"},503);
        return true;
      }
      if (query.get("name") === "다른지역") {
        send(list([{...row,tenantId:"008"}]));
        return true;
      }
      if (query.has("cursor")) {
        assert.equal(query.get("cursor"), "c+/=&");
        send(list([{...row,accountId:id(2),loginId:"second.staff"}]));
        return true;
      }
      await sleep(250);
      send(list([row,...(issues ? [{...row,accountId:id(3),name:"신규담당",loginId:"new.staff"}] : [])],"c+/=&"));
    } else send(list([row]));
    return true;
  }
  if (req.method === "GET" && path !== base) {
    send({data:{...row, updatedAt:stamp, stateVersion:0, stopReason:null, ...(!driver && tenantId && {tenantId})}});
    return true;
  }
  assert.equal(name, "town");
  if (req.method === "POST" && !driver && path === base) {
    assert.equal(body.name, "신규담당");
    assert.match(body.issueRequestId, uuid);
    assert.equal(++issues, 1);
    await sleep(350);
    send({data:{result:"ISSUED", accountId:id(3),loginId:"new.staff",name:body.name,
      temporaryPassword:"Temp!Test123",temporaryExpiresAt:stamp}});
    return true;
  }
  if (req.method === "PATCH" && driver && path !== base) {
    assert.equal(body.name, "수정기사");
    assert.equal(++edits, 1);
    send({data:{...row,name:body.name,updatedAt:stamp}});
    return true;
  }
  return false;
}

let termsRetryKey;
let termsDirectReads = 0;
function handlePolicy({ req, url, actor, body, send }) {
  const local = !!actor.data.tenantId;
  const prefix = local ? "/api/admin/policy/" : "/api/central/policy/";
  if (!url.pathname.startsWith(prefix)) return false;
  const resource = url.pathname.slice(prefix.length);
  const group = local ? "policy" : "terms";
  const tenantId = actor.data.tenantId;
  const row = {versionId:id(10), status:"ACTIVE", isCurrent:true, changeNo:1, summary:"기본 약관",
    effectiveAt:stamp,changeKind:"INITIAL",reservationId:null,...(local && {tenantId})};
  const rule = {chargeUnitMinutes:5,unitFee:100,graceMinutes:0,feeCap:null,theftHours:4,lossHours:24,
    refundDays:7,refundType:"NONE",monthlyOperatingHours:[]};
  if (req.method === "GET" && resource === group+"-versions") {
    send(list([row]));
    return true;
  }
  if (req.method === "GET" && resource === "terms-versions/"+id(21)) {
    send({data:{...row,versionId:id(21),reservationId:id(20),status:"PLANNED",isCurrent:false,
      body:"후속 예약 원문",summary:"후속 약관",lastChangeNo:1}});
    return true;
  }
  if (req.method === "GET" && saved.has("terms") && ["terms-versions/"+id(11),"terms-versions/"+id(22)].includes(resource)) {
    // As in POL-08/09 the terms results omit text. POL-07 returns the saved versions.
    const submitted = reviews.get("terms");
    const direct = resource.endsWith(id(11));
    const text = direct ? submitted : submitted.followUps[0];
    const summary = direct && ++termsDirectReads === 1 ? "다른 요약" : text.summary;
    send({data:{...row,versionId:direct?id(11):id(22),reservationId:direct?id(12):id(20),
      status:"PLANNED",isCurrent:false,body:text.body,summary,changeNo:direct?2:3,lastChangeNo:3}});
    return true;
  }
  if (req.method === "GET" && resource === group+"-versions/"+row.versionId) {
    send({data:{...row,body:"서비스 본문",lastChangeNo:1,...(local && {products:[],rule})}});
    return true;
  }
  if (req.method !== "POST" || !["master","town"].includes(actor.name)) return false;
  const kind = local && resource.startsWith("product-") ? "product" : group;
  const review = resource === kind+"-change-reviews";
  if (!review && resource !== kind+"-changes") return false;
  assert.equal(body.baseVersionId, row.versionId);
  assert.equal(body.baseChangeNo, 1);
  assert.equal(body.action, "REGISTER");
  if (kind === "product") assert.equal(body.products[0].price, 1200);
  if (kind === "policy") assert.equal(body.rule.unitFee, 200);
  const effectiveAt = body.effectiveAt ?? stamp;
  const result = {outcome:"REGISTERED",effectiveAt,needsConfirmation:false,status:body.effectiveAt?"PLANNED":"ACTIVE",
    reservationId:null,versionId:null,changeNo:null,changeKind:body.changeKind??"INITIAL",
    ...(local ? {body:body.body??"서비스 본문",summary:body.summary??row.summary,
      rule:body.rule??rule,products:body.products??[]} : {rule:null,products:null})};
  const follow = body.followUps[0];
  const later = {reservationId:id(20),previousVersionId:id(21),versionId:follow?null:id(21),
    outcome:follow?"REPLACED":"KEPT",status:"PLANNED",needsConfirmation:!follow,changeNo:null,
    effectiveAt:follow?.effectiveAt??new Date(Date.now()+60*86400000).toISOString(),changeKind:"GENERAL"};
  const data = {documentType:local ? "LOCAL":"TERMS",tenantId,isImmediate:!body.effectiveAt};
  if (review) {
    assert.equal(req.headers["idempotency-key"],undefined);
    if (body.summary === "후속 범위 확인") {
      // The pending version is out of scope after moving the direct change past it.
      const applies = Date.parse(body.effectiveAt) < Date.now()+60*86400000;
      const conflicts = [];
      if (applies !== !!follow) conflicts.push({conflictType:"FOLLOW_UP_UNCONFIRMED",reservationId:id(20)});
      const results = applies ? [result,{...later,body:"후속 예약 원문",summary:"기존 예약",
        ...(local && {rule,products:[]})}] : [result];
      send({data:{...data,lastChangeNo:1,isSavable:!conflicts.length,conflicts,results}});
      return true;
    }
    // A mismatch in the effective time must require another review before saving.
    if (kind === "policy" && !reviews.has(kind)) data.isImmediate = false;
    const conflicts = [];
    if (kind === "terms") {
      if (!reviews.has(kind)) {
        assert.deepEqual(body.followUps,[]);
        conflicts.push({conflictType:"FOLLOW_UP_UNCONFIRMED",reservationId:id(20)});
      } else {
        assert.equal(body.followUps.length,1);
        assert.equal(follow.reservationId,id(20));
        assert.equal(follow.body,"후속 원문 수정");
        if (!reviews.get(kind).followUps.length) {
          assert.match(follow.effectiveAt,/T10:00:00[+]09:00$/);
          conflicts.push({conflictType:"NOTICE_PERIOD_SHORT",reservationId:id(20)});
        } else {
          assert.match(follow.effectiveAt,/T11:00:00[+]09:00$/);
        }
      }
    }
    reviews.set(kind,body);
    send({data:{...data,lastChangeNo:1,isSavable:!conflicts.length,conflicts,results:local?[result]:[result,later]}});
  } else {
    assert.match(req.headers["idempotency-key"],uuid);
    assert.deepEqual(body,reviews.get(kind));
    assert.ok(!saved.has(kind));
    if (kind === "terms" && !termsRetryKey) {
      termsRetryKey = req.headers["idempotency-key"];
      // A response with an unrelated retained reservation must not complete the edit.
      send({data:{...data,lastChangeNo:1,results:[{...later,outcome:"KEPT",reservationId:id(25),versionId:id(26)}]}});
      return true;
    }
    if (kind === "terms") assert.equal(req.headers["idempotency-key"],termsRetryKey);
    saved.add(kind);
    const created = {...result,reservationId:body.effectiveAt?id(12):null,versionId:id(11),changeNo:2};
    send({data:{...data,lastChangeNo:local?2:3,results:local?[created]:[{...later,versionId:id(22),changeNo:3},created]}});
  }
  return true;
}

async function handleBusiness(args) {
  const { req, actor, url } = args;
  if (!/^\/api\/(admin|central|ops)\/(tenant|account|policy|mileage|payment)\//.test(url.pathname)) return false;
  assert.ok(!actor.ended);
  assert.equal(req.headers.cookie, undefined);
  assert.equal(req.headers["x-tenant-id"], undefined);
  const accepted = handlePayment(args) || await handleMileage(args) || await handleIndependent(args) || await handleTarget(args) || await handlePrice(args) ||
    handleReservations(args) || await handleTenant(args) || await handleAccounts(args) || handlePolicy(args);
  assert.ok(accepted, "Unexpected business request " + req.method + " " + url.pathname);
  return true;
}

const button = (scope, name) => scope.getByRole("button",{name,exact:true});
const click = (scope, name) => button(scope,name).click();
const dialog = page => page.getByRole("dialog");
async function checkLayout(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.doesNotMatch(await page.content(),/mock-access-|mock-refresh-|gateway\.central/);
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length),0);
}

async function checkStaff(page, run) {
  await page.goto("/seoul/accounts");
  await page.getByText("조회 중입니다.", {exact:true}).waitFor();
  const staff = button(page,"town.staff");
  await staff.waitFor();
  await checkLayout(page);
  await click(page,"다음");
  await button(page,"second.staff").waitFor();
  await click(page,"이전");
  await staff.click();
  await button(dialog(page),"계정 중지").waitFor();
  assert.ok(await dialog(page).evaluate(el => el.contains(document.activeElement)));
  await page.keyboard.press("Escape");
  await dialog(page).waitFor({state:"hidden"});
  assert.ok(await staff.evaluate(el => document.activeElement === el));
  for (const name of ["없음","장애"]) {
    await page.locator('input[name="name"]').fill(name);
    await click(page,"조회");
    if (name === "없음") await page.getByText("조건에 맞는 계정이 없습니다.").waitFor();
    else {
      await page.getByRole("alert").waitFor();
      await click(page,"다시 시도");
      await staff.waitFor();
    }
  }
  await click(page,"초기화");
  await staff.waitFor();
  await click(page,"담당자 계정 발급");
  await click(dialog(page),"계정 발급");
  assert.equal(issues,0);
  assert.equal(await dialog(page).locator("input:invalid").count(),1);
  await dialog(page).getByLabel("이름").fill("신규담당");
  await dialog(page).locator("form").evaluate(el => { el.requestSubmit(); el.requestSubmit(); });
  assert.ok(await button(dialog(page),"닫기").isDisabled());
  await button(dialog(page),"임시 비밀번호 보기").waitFor();
  assert.doesNotMatch(await page.content(), /Temp!Test123/);
  await click(dialog(page),"임시 비밀번호 보기");
  await dialog(page).getByText("Temp!Test123").waitFor();
  await click(dialog(page),"닫기");
  await button(page,"new.staff").waitFor();
  assert.equal(issues,1);
  assert.doesNotMatch(await page.content(), /Temp!Test123/);
  await run({command:"ownTenant",params:{tenantId:"008"}},403);
  await run({command:"adminStaffList",query:{name:"다른지역",size:10}},403);
  await run({command:"adminStaffList",query:{size:101}},400);
  await run({command:"stationList",tenantId:"008"},403);
  await run({command:"stationApprove"},403);
  await run({command:"simulatorActions"},403);
  await run({command:"centralStaffList"},403);
  await page.goto("/seoul/drivers");
  await click(page,"test.driver");
  await click(dialog(page),"기사 정보 수정");
  await dialog(page).getByLabel("이름").fill("수정기사");
  await click(dialog(page),"기사 정보 수정");
  await dialog(page).getByText(/처리가 완료됐습니다/).waitFor();
  await click(dialog(page),"닫기");
  await dialog(page).getByText("수정기사",{exact:true}).waitFor();
  await click(dialog(page),"닫기");
  await page.reload();
  await page.getByText("수정기사",{exact:true}).waitFor();
  assert.equal(edits,1);
  await page.goBack();
  await button(page,"new.staff").waitFor();
  console.log("PASS account search / cursor / retry / tenant isolation / issue once / driver edit / reload and back");
}

async function checkAccountRecovery({browser,origin,errors,watchPage,workspaceLogin}) {
  const context = await browser.newContext({baseURL:origin,viewport:{width:390,height:844}});
  try {
    let fault = "";
    const page = await watchPage(context,errors,(path,status) =>
      path === "/internal/admin/run" && ((status === 401 && fault === "세션만료") ||
        (status === 503 && ["접수확인","원문확인"].includes(fault)) ||
        (status === 409 && fault === "원문확인")));
    const login = async name => {
      const profile = await workspaceLogin(page,origin,name,"TENANT_MASTER","/seoul","현장 운영");
      assert.equal(profile.tenantId,"007");
      await page.goto("/seoul/accounts");
      await button(page,profiles[name][0]).waitFor();
      return profile;
    };
    await page.goto("/login");
    const original = await login("town");
    const issue = button(page,"담당자 계정 발급");
    const pending = button(page,"미확인 요청 확인");
    const submit = async name => {
      fault = name;
      await issue.click();
      await dialog(page).getByLabel("이름").fill(name);
      await click(dialog(page),"계정 발급");
    };
    const reopen = async () => {
      await pending.waitFor();
      await button(page,"town.staff").waitFor();
      assert.ok(!await issue.count() || await issue.isDisabled());
      await checkLayout(page);
      await pending.click();
      await click(dialog(page),"처리 결과 확인");
    };
    const done = async () => {
      await dialog(page).getByText(/처리가 완료됐습니다/).waitFor();
      assert.equal(await button(dialog(page),"임시 비밀번호 보기").count(),0);
      await click(dialog(page),"닫기");
      await pending.waitFor({state:"hidden"});
      await button(page,"town.staff").waitFor();
      await checkLayout(page);
    };
    await page.route("**/internal/admin/run",async route => {
      const input = route.request().postDataJSON();
      if (input.command !== "adminStaffIssue" || ["접수확인","원문확인","변경시도"].includes(input.body.name)) return route.continue();
      // Leave the real BFF and Account stub in the request path. Lose only
      // the response after the write, never before the stub accepted it.
      const response = await route.fetch();
      assert.equal(response.status(),200);
      assert.ok(recovered.has(input.body.issueRequestId));
      if (input.body.name === "응답유실") {
        return route.fulfill({status:200,contentType:"application/json",body:"{"});
      }
      assert.equal(input.body.name,"세션만료");
      const logout = await context.request.post("/internal/admin/logout",{
        headers:{Origin:origin,"X-Admin-Web":"1"},data:{context:original.context},
      });
      assert.equal(logout.status(),200);
      return route.fulfill({status:401,json:{code:"ADMIN_EXPIRED"}});
    });
    await submit("응답유실");
    await button(dialog(page),"처리 결과 확인").waitFor();
    await click(dialog(page),"닫기");
    await reopen();
    await dialog(page).getByText(/처리 중입니다/).waitFor();
    assert.equal(await button(dialog(page),"같은 요청으로 다시 제출").count(),0);
    await click(dialog(page),"처리 결과 확인");
    await done();

    await submit("접수확인");
    await click(dialog(page),"처리 결과 확인");
    await click(dialog(page),"같은 요청으로 다시 제출");
    await button(dialog(page),"임시 비밀번호 보기").waitFor();
    await click(dialog(page),"닫기");

    await button(page,"town.staff").waitFor();
    await submit("원문확인");
    await button(dialog(page),"처리 결과 확인").waitFor();
    await click(dialog(page),"닫기");
    await reopen();
    const name = dialog(page).getByLabel("이름");
    await name.waitFor();
    assert.equal(await name.inputValue(),"");
    await name.fill("변경시도");
    await click(dialog(page),"같은 요청으로 다시 제출");
    await dialog(page).getByText(/처음 제출한 내용과 다릅니다/).waitFor();
    await name.fill("원문확인");
    await click(dialog(page),"같은 요청으로 다시 제출");
    await button(dialog(page),"임시 비밀번호 보기").waitFor();
    await click(dialog(page),"닫기");
    await button(page,"town.staff").waitFor();
    await submit("세션만료");
    await page.waitForURL(url => url.pathname === "/login");
    await login("peer");
    assert.equal(await pending.count(),0);
    await issue.click({trial:true});
    assert.doesNotMatch(await page.content(),/세션만료|recovered\.staff|Temp!Test123/);
    await checkLayout(page);
    await click(page,"메뉴 열기");
    await page.getByRole("button",{name:"로그아웃"}).click();
    await page.waitForURL(url => url.pathname === "/login");
    const next = await login("town");
    assert.notEqual(next.context,original.context);
    await reopen();
    await done();
    assert.deepEqual([...recovered.values()].map(entry => [entry.writes,entry.results.length]),[[1,0],[2,0],[2,0],[1,0]]);
    console.log("PASS mobile recovery / malformed 200 / dismiss / manual replay / re-login / same-role isolation");
  } finally {
    await context.close();
  }
}

async function checkFollowScope(page, kind) {
  const size = page.viewportSize();
  await click(page,"새 버전 등록");
  const form = dialog(page);
  const field = key => form.locator('[name="'+key+'"]');
  const when = days => new Date(Date.now()+days*86400000).toISOString().slice(0,10)+"T09:00";
  const first = when(45), after = when(75), adjusted = when(62);
  if (kind === "policy") await field("unitFee").fill("200");
  await field("summary").fill("후속 범위 확인");
  await field("body").fill("시행일 조정");
  const inspect = async (value, expected) => {
    await field("effectiveAt").fill(value);
    const sent = page.waitForRequest(r=>r.url().endsWith("/internal/admin/run") &&
      r.postDataJSON()?.command === kind+"Review");
    await click(form,"변경 검토");
    assert.deepEqual((await sent).postDataJSON().body.followUps,expected);
  };
  const draft = field("body"+id(20));
  const time = field("time"+id(20));
  const confirm = form.getByLabel(/후속 예약과 원문/);
  await inspect(first,[]);
  await draft.fill("기억할 초안");
  await time.fill(adjusted);
  for (const viewport of [size,{width:390,height:844}]) {
    await page.setViewportSize(viewport);
    await confirm.check();
    await inspect(after,[]);
    await button(form,"검토 내용 저장").waitFor();
    assert.ok(await draft.isHidden());
    await form.getByText(/현재 검토 대상에서 제외된 초안/).waitFor();
    await checkLayout(page);
    await click(form,"검토 내용 수정");
    await inspect(first,[]);
    await draft.waitFor();
    assert.equal(await draft.inputValue(),"기억할 초안");
    assert.equal(await time.inputValue(),adjusted);
    assert.ok(!await confirm.isChecked());
  }
  await confirm.check();
  await inspect(first,[{reservationId:id(20),body:"기억할 초안",summary:"기존 예약",effectiveAt:adjusted+":00+09:00"}]);
  await button(form,"검토 내용 저장").waitFor();
  await click(form,"닫기");
  await page.setViewportSize(size);
  console.log("PASS "+kind+" / desktop and 390px / excluded draft omitted, restored and reconfirmed");
}

async function checkDocument(page, kind) {
  const terms = kind === "terms";
  const product = kind === "product";
  await page.goto(terms ? "/national/terms" : "/seoul/policies");
  await click(page,"기본 약관");
  await dialog(page).getByText("서비스 본문",{exact:true}).waitFor();
  await click(dialog(page),"닫기");
  if (product) {
    await click(page,"이용권 상품");
    await button(page,"예약별 확인").waitFor();
    await click(page,"이용권 변경");
    await click(dialog(page),"상품 추가");
    for (const [field,value] of Object.entries({productCode:"PASS_DAY",productName:"하루권",productType:"DAY",
      price:"1200",rideMinutes:"60",validityDays:"1"})) {
      await dialog(page).locator('[name="'+field+'"]').fill(value);
    }
  } else {
    await checkFollowScope(page, kind);
    await click(page,"새 버전 등록");
    if (terms) {
      const future = new Date(Date.now() + 45 * 86400000);
      await dialog(page).locator('input[name="effectiveAt"]').fill(future.toISOString().slice(0,10)+"T09:00");
    } else {
      await dialog(page).getByLabel(/운영 준비 중인 지자체에 즉시 시행/).check();
      await dialog(page).locator('[name="unitFee"]').fill("200");
    }
    await dialog(page).locator('[name="summary"]').fill("약관 개정");
    await dialog(page).locator('[name="body"]').fill("개정 후 서비스 본문");
  }
  await click(dialog(page),"변경 검토");
  if (kind === "policy") {
    await dialog(page).getByText(/시행 시각과 변경 구분을 지정해 검토/).waitFor();
    assert.equal(await button(dialog(page),"검토 내용 저장").count(),0);
    await click(dialog(page),"변경 검토");
  }
  if (terms) {
    const follow = dialog(page).locator('[name="body'+id(20)+'"]');
    const time = dialog(page).locator('[name="time'+id(20)+'"]');
    const later = new Date(Date.now()+60*86400000).toISOString().slice(0,10);
    await dialog(page).getByText("뒤에 예정된 버전의 내용을 확인하세요.").waitFor();
    assert.equal(await follow.inputValue(),"후속 예약 원문");
    await follow.fill("후속 원문 수정");
    await time.fill(later+"T10:00");
    await dialog(page).getByLabel(/후속 예약과 원문/).check();
    await click(dialog(page),"변경 검토");
    await dialog(page).getByText("고지 기간이 부족합니다.").waitFor();
    assert.equal(await button(dialog(page),"검토 내용 저장").count(),0);
    assert.equal(await follow.count(),1,"후속 예약 입력이 충돌 뒤에도 남아 있어야 합니다.");
    assert.equal(await follow.inputValue(),"후속 원문 수정");
    assert.equal(await time.inputValue(),later+"T10:00");
    await time.fill(later+"T11:00");
    await click(dialog(page),"변경 검토");
  }
  await button(dialog(page),"검토 내용 저장").waitFor();
  assert.ok(reviews.has(kind) && !saved.has(kind));
  await click(dialog(page),"검토 내용 저장");
  if (terms) {
    await dialog(page).getByText(/저장 결과를 확인할 수 없습니다/).waitFor();
    assert.equal(await dialog(page).getByText(/저장 결과를 확인했습니다/).count(),0);
    await click(dialog(page),"검토 내용 저장");
    await dialog(page).getByText(/약관 상세를 다시 확인해 주세요/).waitFor();
    assert.equal(await dialog(page).getByText(/저장 결과를 확인했습니다/).count(),0);
    assert.equal(await button(dialog(page),"검토 내용 저장").count(),0);
    await click(dialog(page),"약관 상세 다시 확인");
  }
  await dialog(page).getByText(/저장 결과를 확인했습니다/).waitFor();
  if (terms) assert.equal(termsDirectReads,2);
  assert.ok(saved.has(kind));
  await checkLayout(page);
  await click(dialog(page),"닫기");
  await button(page,"기본 약관").waitFor();
  if (product) await button(page,"예약별 확인").waitFor();
  if (terms) {
    await click(page,"새 버전 등록");
    await dialog(page).locator('[name="summary"]').waitFor();
    assert.equal(await dialog(page).locator('[name="body'+id(20)+'"]').count(),0);
    await click(dialog(page),"닫기");
    console.log("PASS terms / follow-up conflict, re-review, save mismatch, replay and cleanup");
  }
  console.log("PASS " + kind + " / detail / review before save / idempotency");
}

async function checkBusiness(options) {
  const {browser,origin,errors,watchPage,workspaceLogin} = options;
  for (const [name,role,home,title] of [
    ["town","TENANT_MASTER","/seoul","현장 운영"],
    ["other","TENANT_GENERAL","/seoul","현장 운영"],
    ["master","CENTRAL_MASTER","/national","전국 운영 현황"],
    ["central","CENTRAL_GENERAL","/national","전국 운영 현황"],
    ["operator","ROOT","/platform","운영 개요"],
    ["account","ACCOUNT_OPERATOR","/platform","업무 점검"],
    ["billing","BILLING_OPERATOR","/platform","업무 점검"],
  ]) {
    const context = await browser.newContext({baseURL:origin,
      viewport:name === "other" || name === "central" ? {width:390,height:844} : {width:1440,height:900}});
    try {
      const page = await watchPage(context,errors,(path,status) =>
        name === "town" && path === "/internal/admin/run" && status === 503 && !failure);
      await page.goto("/login");
      await readyForNavigation(page);
      const profile = await workspaceLogin(page,origin,name,role,home,title);
      async function run(args,status) {
        const response = await context.request.post("/internal/admin/run",{
          headers:{Origin:origin,"X-Admin-Web":"1"},data:{...args,context:profile.context},
        });
        assert.equal(response.status(),status);
        assert.match(response.headers()["cache-control"],/no-store/);
        assert.ok(!("data" in await response.json()));
      }
      await checkPaymentAccess(page,role,run,home,title,options.heading);
      if (role !== "CENTRAL_MASTER") {
        for (const command of ["mileageRulesSave","mileageAnnualSave","mileageBudgetAdjust"]) await run({command},403);
        if (role !== "CENTRAL_GENERAL") {
          for (const command of ["mileageRules","mileageBudgets"]) await run({command},403);
          for (const url of ["/national/mileage-rules","/national/budget"]) {
            assert.equal(await page.locator('a[href="'+url+'"]').count(),0);
            await readyForNavigation(page);
            await page.goto(url);
            await page.waitForURL(u=>u.pathname===home);
            await options.heading(page,title);
            await readyForNavigation(page);
          }
        }
      }
      if (role !== "TENANT_MASTER") await run({command:"ownSchedulePause"},403);
      if (role !== "CENTRAL_MASTER") await run({command:"tenantScheduleEnd"},403);
      if (name === "town") {
        await run({command:"ownSchedulePause",params:{tenantId:"008"},body:{reason:"타 관할",expectedVersion:1}},403);
        await checkStaff(page,run);
        await checkDocument(page,"policy");
        await checkDocument(page,"product");
      } else if (name === "master") {
        await page.goto("/national/accounts");
        await button(page,"central.staff").waitFor();
        await checkDocument(page,"terms");
      } else if (name === "other" || name === "central") {
        await page.goto(home+"/accounts");
        await button(page,profiles[name][0]).waitFor();
        assert.equal(await button(page,"담당자 계정 발급").count(),0);
        assert.doesNotMatch(await page.locator(".live").innerText(),/town\.staff|new\.staff/);
        await checkLayout(page);
        if (name === "other") {
          assert.equal(profile.tenantId,"008");
          await run({command:"driverList"},403);
          await run({command:"adminStaffIssue"},403);
          await run({command:"ownTenant",params:{tenantId:"007"}},403);
        } else {
          await page.goto("/national/terms");
          await button(page,"기본 약관").waitFor();
          assert.equal(await button(page,"새 버전 등록").count(),0);
          await run({command:"termsReview"},403);
        }
      } else if (name === "operator") {
        await page.goto("/platform/accounts");
        await button(page,"platform.staff").waitFor();
        await button(page,"중앙 대표 계정 발급").waitFor();
        await checkLayout(page);
      } else {
        await run({command:"opsStaffList"},403);
        assert.equal(await page.locator('a[href="/platform/accounts"]').count(),0);
      }
    } finally {
      await context.close();
    }
  }
  await checkAccountRecovery(options);
  await checkPrice(options);
  await checkTarget(options);
  await checkIndependent(options);
  await checkTenants(options);
  await checkReservations(options);
  console.log("PASS payment / seven roles, menu, direct URL, commands and refund filter restrictions");
  await checkMileage(options);
  await checkPayment(options);
  console.log("PASS seven business roles / restricted writes / mobile and desktop");
}

module.exports = { handleBusiness, checkBusiness };
