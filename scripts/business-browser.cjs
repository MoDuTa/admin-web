/* eslint-disable @typescript-eslint/no-require-imports */
// Only used by admin-browser.cjs against the loopback Gateway.
const assert = require("node:assert/strict");
const { setTimeout: sleep } = require("node:timers/promises");
const { handleTenant, checkTenants } = require("./tenant-browser.cjs");

const stamp = "2026-12-23T00:00:00Z";
const id = n => "019adc55-9131-7542-8901-" + String(n).padStart(12, "0");
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const list = (data, nextCursor = null) => ({data, page:{nextCursor,size:10}});
let issues = 0, edits = 0, failure = true;
const saved = new Set();
const reviews = new Map();
const profiles = {
  town: ["town.staff", "TENANT_GENERAL"],
  general: ["town.master", "TENANT_MASTER"],
  other: ["other.master", "TENANT_MASTER"],
  central: ["local.master", "TENANT_MASTER"],
  master: ["central.staff", "CENTRAL_GENERAL"],
  operator: ["platform.staff", "ACCOUNT_OPERATOR"],
};

async function handleAccounts({ req, url, actor, body, send }) {
  const { pathname:path, searchParams:query } = url;
  const { name, data:{tenantId} } = actor;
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
  const result = {outcome:"REGISTERED",effectiveAt,needsConfirmation:false,status:body.effectiveAt?"PLANNED":"ACTIVE"};
  const data = {documentType:local ? "LOCAL":"TERMS",tenantId,isImmediate:!body.effectiveAt};
  if (review) {
    assert.equal(req.headers["idempotency-key"],undefined);
    // A mismatch in the effective time must require another review before saving.
    if (kind === "policy" && !reviews.has(kind)) data.isImmediate = false;
    reviews.set(kind,body);
    send({data:{...data,lastChangeNo:1,isSavable:true,conflicts:[],results:[result]}});
  } else {
    assert.match(req.headers["idempotency-key"],uuid);
    assert.deepEqual(body,reviews.get(kind));
    assert.ok(!saved.has(kind));
    saved.add(kind);
    send({data:{...data,lastChangeNo:2,results:[{...result,versionId:id(11),changeNo:2}]}});
  }
  return true;
}

async function handleBusiness(args) {
  const { req, actor, url } = args;
  if (!/^\/api\/(admin|central|ops)\/(tenant|account|policy)\//.test(url.pathname)) return false;
  assert.ok(!actor.ended);
  assert.equal(req.headers.cookie, undefined);
  assert.equal(req.headers["x-tenant-id"], undefined);
  const accepted = await handleTenant(args) || await handleAccounts(args) || handlePolicy(args);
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
  await run({command:"stationList"},403);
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
  await button(dialog(page),"검토 내용 저장").waitFor();
  assert.ok(reviews.has(kind) && !saved.has(kind));
  await click(dialog(page),"검토 내용 저장");
  await dialog(page).getByText(/저장 결과를 확인했습니다/).waitFor();
  assert.ok(saved.has(kind));
  await checkLayout(page);
  await click(dialog(page),"닫기");
  await button(page,"기본 약관").waitFor();
  if (product) await button(page,"예약별 확인").waitFor();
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
      const profile = await workspaceLogin(page,origin,name,role,home,title);
      async function run(args,status) {
        const response = await context.request.post("/internal/admin/run",{
          headers:{Origin:origin,"X-Admin-Web":"1"},data:{...args,context:profile.context},
        });
        assert.equal(response.status(),status);
        assert.match(response.headers()["cache-control"],/no-store/);
        assert.ok(!("data" in await response.json()));
      }
      if (name === "town") {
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
  await checkTenants(options);
  console.log("PASS seven business roles / restricted writes / mobile and desktop");
}

module.exports = { handleBusiness, checkBusiness };
