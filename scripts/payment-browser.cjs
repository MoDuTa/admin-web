/* eslint-disable @typescript-eslint/no-require-imports */
// Synthetic transactions on the loopback Gateway. No payment mutations or external calls.
const assert = require("node:assert/strict");
const { realpathSync } = require("node:fs");
const path = require("node:path");
const { readyForNavigation } = require("./mileage-browser.cjs");

const route = "/seoul/transactions";
const statuses = ["SUCCEEDED", "PENDING", "APPROVING", "FAILED", "CANCELED", "EXPIRED"];
const id = (tenant, type, index = 0) => "019adc55-9131-7542-8901-" + tenant + type + String(index).padStart(8, "0");
const memberId = (tenant, index) => index === 0 ? tenant.padStart(40,"X") : id(tenant,4,index);
const cursor = kind => kind + "-next_10";
const button = (scope, name) => scope.getByRole("button", {name, exact:true});
const click = (scope, name) => button(scope, name).click();
const tab = (page, name) => page.getByRole("tab", {name, exact:true}).click();
const field = (page, name) => page.getByLabel(name, {exact:true});
const rows = page => page.getByRole("table").locator("tbody tr");
const day = offset => new Date(Date.now() + 9*3600000 - offset*86400000).toISOString().slice(0,10);
let state;

function records(kind, tenant, to) {
  return Array.from({length:11}, (_, i) => {
    const timestamp = to + "T00:00:" + (30-i) + ".123456+09:00";
    const card = i === 1 ? 0 : 2000;
    const common = {paymentId:id(tenant,1,i), amount:3400, isMock:card > 0};
    if (kind === "refunds") {
      const status = ["PROCESSING","COMPLETED","FAILED"][i%3];
      return {...common, refundId:id(tenant,2,i), paymentItemId:id(tenant,3,i), cardCancelAmount:card,
        mileageRestoreAmount:3400-card, status, acceptedAt:timestamp, completedAt:status==="COMPLETED" ? timestamp : null};
    }
    const status = statuses[i % statuses.length];
    return {...common, userId:memberId(tenant,i), sourceType:i%2 ? "ARREARS_PAYMENT" : "PASS_PURCHASE",
      itemType:i%2 ? "ARREARS" : "PASS", itemCount:i%2 ? 2 : 1, cardAmount:card, mileageAmount:3400-card,
      status, createdAt:timestamp, closedAt:["PENDING","APPROVING"].includes(status) ? null : timestamp};
  });
}

function handlePayment({req,url,actor,body,send}) {
  if (!url.pathname.startsWith("/api/admin/payment/")) return false;
  const kind = url.pathname.split("/").at(-1);
  assert.ok(state && ["payments","refunds"].includes(kind));
  assert.equal(url.pathname,"/api/admin/payment/"+kind);
  assert.equal(req.method,"GET");
  assert.equal(req.headers["x-user-tenant-id"],undefined);
  assert.equal(body,"");
  const {tenantId,roleCode} = actor.data;
  assert.equal(tenantId,state.tenant);
  assert.equal(roleCode,tenantId==="007" ? "TENANT_MASTER" : "TENANT_GENERAL");
  const query = Object.fromEntries(url.searchParams);
  assert.equal(url.searchParams.size,Object.keys(query).length);
  assert.equal(query.size,"10");
  const keys = ["from","to","size","cursor"];
  if (kind==="payments") keys.push("status","sourceType");
  assert.ok(Object.keys(query).every(key => keys.includes(key)));
  if (query.cursor) assert.equal(query.cursor,cursor(kind));
  state.calls.push({kind,query});
  const {fault} = state;
  if (fault?.code) {
    send({code:fault.code,message:"INTERNAL_PAYMENT_ONLY"},fault.status);
    return true;
  }
  const filtered = records(kind,tenantId,query.to).filter(row =>
    (!query.status || row.status===query.status) && (!query.sourceType || row.sourceType===query.sourceType));
  const data = query.cursor ? filtered.slice(10) : filtered.slice(0,10);
  if (fault?.malformed) data[0].amount = "3400";
  send({data,page:{size:10,nextCursor:!query.cursor && filtered.length>10 ? cursor(kind) : null}});
  return true;
}

async function checkPaymentAccess(page, role, run, home, title, heading) {
  const links = page.locator('nav a[href="'+route+'"]');
  if (["TENANT_MASTER","TENANT_GENERAL"].includes(role)) {
    assert.ok(await links.count()>0);
    await run({command:"refundList",query:{from:day(6),to:day(0),status:"FAILED"}},400);
    return;
  }
  assert.equal(await links.count(),0);
  for (const command of ["paymentList","refundList"]) await run({command,query:{from:day(6),to:day(0)}},403);
  await readyForNavigation(page);
  await page.goto(route);
  await page.waitForURL(u => u.pathname===home);
  await heading(page,title);
  await readyForNavigation(page);
}

async function read(page, kind, action, query, fault) {
  state.fault = fault;
  const before = state.calls.length;
  const command = kind==="payments" ? "paymentList" : "refundList";
  // Navigation to login can discard Chrome's response body. Inspect the actual 401 before forwarding it.
  let expired;
  if (fault?.status===401) await page.route("**/internal/admin/run",async route=>{
    const result = await route.fetch({maxRedirects:0});
    expired = await result.json();
    await route.fulfill({response:result});
  },{times:1});
  const [response] = await Promise.all([page.waitForResponse(r=>r.url().endsWith("/internal/admin/run") &&
    r.request().postDataJSON().command===command),action()]);
  assert.equal(response.status(),fault?.status ?? 200);
  assert.match(response.headers()["cache-control"],/no-store/);
  assert.equal(await response.finished(),null);
  assert.deepEqual(state.calls.slice(before),[{kind,query:{...query,size:"10"}}]);
  if (fault) {
    const result = fault.status===401 ? expired : await response.json();
    assert.equal(result.code,fault.code ?? "ADMIN_RESPONSE");
    assert.ok(!("data" in result));
    assert.ok(!JSON.stringify(result).includes("INTERNAL_PAYMENT_ONLY"));
    if (fault.status!==401) {
      await page.getByRole("alert").filter({hasText:fault.text}).waitFor();
      assert.equal(await rows(page).count(),0);
    }
    await page.waitForLoadState("networkidle");
    state.fault = undefined;
  } else if (query.status==="PENDING" && query.sourceType==="PASS_PURCHASE") {
    await page.getByText(/조회 조건에 맞는 거래가 없습니다/).waitFor();
  } else {
    await rows(page).first().waitFor();
  }
}

async function capture(page, name) {
  await readyForNavigation(page);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
    [...document.querySelectorAll("dialog[open]")].every(node=>node.scrollWidth<=node.clientWidth+1)));
  assert.doesNotMatch(await page.content(),/mock-access-|mock-refresh-|gateway\.central|INTERNAL_PAYMENT_ONLY/);
  if (!process.env.PR7_CAPTURE_DIR) return;
  const dir = realpathSync(process.env.PR7_CAPTURE_DIR);
  const root = realpathSync(process.cwd());
  assert.ok(path.isAbsolute(process.env.PR7_CAPTURE_DIR) && dir!==root && !dir.startsWith(root+path.sep));
  await page.screenshot({path:path.join(dir,name+"-"+page.viewportSize().width+".png"),animations:"disabled"});
}

async function details(page, refund) {
  const before = state.calls.length;
  const trigger = button(rows(page).first(),"상세 보기");
  const modal = page.getByRole("dialog",{name:refund ? "환불 상세" : "결제 상세"});
  const overflow = () => page.evaluate(()=>document.body.style.overflow);
  const previous = await overflow();
  await trigger.focus();
  await page.keyboard.press("Enter");
  await modal.waitFor();
  assert.equal(await overflow(),"hidden");
  assert.ok(await modal.evaluate(node=>node.contains(document.activeElement)));
  const text = await modal.innerText();
  if (refund) assert.match(text,/완료 시각\s*—/);
  for (const value of ["3,400원","2,000원","1,400P","모의 거래"]) assert.ok(text.includes(value),value);
  const copies = refund ? [["환불 번호",2],["원 결제 번호",1],["원 결제 항목 번호",3]] : [["결제 번호",1]];
  for (const [label,type] of copies) {
    const value = id(state.tenant,type);
    assert.ok(text.includes(value));
    await click(modal,label+" 복사");
    await page.waitForFunction(expected=>window.copiedId===expected,value);
  }
  const member = button(modal,"회원 번호 복사");
  const notice = modal.locator("dd").filter({has:button(page,"회원 번호 복사")}).locator('[aria-live="polite"]');
  if (!refund) {
    assert.ok(await member.isVisible());
    assert.ok(text.includes(memberId(state.tenant,0)));
    assert.ok(await member.evaluate(node=>node.parentElement.scrollWidth<=node.parentElement.clientWidth+1));
    await page.keyboard.press("Tab");
    assert.ok(await member.evaluate(node=>document.activeElement===node));
    await page.keyboard.press("Enter");
    await notice.filter({hasText:"복사했습니다."}).waitFor();
    assert.equal(await page.evaluate(()=>window.copiedId),memberId(state.tenant,0));
  }
  await capture(page,refund ? "refund-detail" : "payment-detail");
  await page.evaluate(()=>{ window.denyCopy = true; });
  await click(modal,copies[0][0]+" 복사");
  await modal.getByText(/번호를 직접 선택해 주세요/).waitFor();
  if (!refund) {
    await member.click();
    await notice.filter({hasText:"복사할 수 없습니다. 번호를 직접 선택해 주세요."}).waitFor();
  }
  await page.evaluate(()=>{ window.denyCopy = false; });
  await page.keyboard.press("Escape");
  await modal.waitFor({state:"hidden"});
  assert.ok(await trigger.evaluate(node=>document.activeElement===node));
  assert.equal(await overflow(),previous);
  if (!refund) {
    await click(rows(page).nth(1),"상세 보기");
    await modal.waitFor();
    assert.ok((await modal.innerText()).includes(memberId(state.tenant,1)));
    assert.equal(await notice.textContent(),"");
    await member.click();
    await notice.filter({hasText:"복사했습니다."}).waitFor();
    assert.equal(await page.evaluate(()=>window.copiedId),memberId(state.tenant,1));
    await page.keyboard.press("Escape");
    await modal.waitFor({state:"hidden"});
    console.log("PASS payment / full member ID, keyboard, copy denied and fresh detail at "+page.viewportSize().width+"px");
  }
  assert.equal(state.calls.length,before);
}

async function unavailable(page, kind, period) {
  const before = state.calls.length;
  const alert = page.getByRole("tabpanel").getByRole("alert");
  const text = "결제 서비스를 일시적으로 이용할 수 없습니다. 잠시 후 다시 시도해 주세요.";
  await read(page,kind,()=>click(page,"조회"),period,{status:503,code:"PAY_SERVICE_UNAVAILABLE",text});
  assert.equal(await alert.innerText(),text);
  assert.equal(state.calls.length,before+1);
  await read(page,kind,()=>click(page,"다시 시도"),period);
  assert.equal(await alert.count(),0);
  assert.ok((await rows(page).first().innerText()).includes(id(state.tenant,kind==="payments" ? 1 : 2)));
  console.log("PASS payment / "+kind+" service unavailable, one request and manual retry");
}

async function filters(page, period) {
  const pay = (label, query) => read(page,"payments",()=>click(page,label),query);
  const from = field(page,"시작일");
  const to = field(page,"종료일");
  const status = field(page,"결제 상태");
  const source = field(page,"원 업무 종류");
  const second = {...period,cursor:cursor("payments")};
  assert.ok(await button(page,"이전").isDisabled());
  await pay("다음",second);
  assert.ok((await rows(page).first().innerText()).includes(id("007",1,10)));
  assert.ok(await button(page,"다음").isDisabled());
  await pay("이전",period);
  await pay("다음",second);
  for (const value of statuses) {
    await status.selectOption(value);
    await pay("조회",{...period,status:value});
    assert.equal(await rows(page).count(),value==="EXPIRED" ? 1 : 2);
    assert.ok(await button(page,"이전").isDisabled());
  }
  await status.selectOption("PENDING");
  await source.selectOption("ARREARS_PAYMENT");
  await pay("조회",{...period,status:"PENDING",sourceType:"ARREARS_PAYMENT"});
  assert.match(await rows(page).first().innerText(),/미납 결제/);
  await source.selectOption("PASS_PURCHASE");
  await pay("조회",{...period,status:"PENDING",sourceType:"PASS_PURCHASE"});
  await pay("초기화",period);
  assert.equal(await status.inputValue(),"");
  assert.equal(await source.inputValue(),"");
  console.log("PASS payment / cursor back and forward, status and source filters, empty list and reset");

  const previous = state.calls.length;
  await from.fill("2028-03-01");
  await to.fill("2028-02-29");
  await page.getByText(/시작일은 종료일보다 늦을 수 없습니다/).waitFor();
  assert.ok(await button(page,"조회").isDisabled());
  await from.fill("2027-02-28");
  await page.getByText(/최대 12개월까지 조회할 수 있습니다/).waitFor();
  assert.ok(await button(page,"조회").isDisabled());
  assert.equal(state.calls.length,previous);
  await from.fill("2027-03-01");
  await pay("조회",{from:"2027-03-01",to:"2028-02-29"});
  await pay("오늘",{from:day(0),to:day(0)});
  await pay("이번 달",{from:day(0).slice(0,8)+"01",to:day(0)});
  await pay("최근 7일",period);
  await pay("최근 30일",{from:day(29),to:day(0)});
  console.log("PASS payment / KST quick periods in UTC browser, reversed dates and leap day limit");
}

async function switchWhileLoading(page, period) {
  // Delay parsed data after the complete HTTP round trip, avoiding an artificial network failure.
  await page.evaluate(()=>{
    const original = Response.prototype.json;
    Response.prototype.json = async function() {
      const data = await original.call(this);
      if (this.url.endsWith("/internal/admin/run") && data?.data?.[0]?.createdAt) {
        Response.prototype.json = original;
        await new Promise(resolve=>{ window.releasePayment = resolve; });
      }
      return data;
    };
  });
  await field(page,"결제 상태").selectOption("SUCCEEDED");
  await field(page,"원 업무 종류").selectOption("PASS_PURCHASE");
  await Promise.all([page.waitForFunction(()=>!!window.releasePayment),click(page,"조회")]);
  assert.deepEqual(state.calls.at(-1).query,{...period,status:"SUCCEEDED",sourceType:"PASS_PURCHASE",size:"10"});
  await page.getByText("조회 중입니다.",{exact:true}).waitFor();
  await read(page,"refunds",()=>tab(page,"환불 내역"),period);
  await page.evaluate(async()=>{
    window.releasePayment();
    delete window.releasePayment;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  assert.equal(await field(page,"결제 상태").count(),0);
  assert.equal(await field(page,"원 업무 종류").count(),0);
  assert.equal(await page.getByRole("table",{name:"결제 내역"}).count(),0);
  assert.ok((await rows(page).first().innerText()).includes(id("007",2)));
  console.log("PASS payment / tab change keeps period, clears filters and ignores late payment response");
}

async function faults(page, period) {
  await read(page,"refunds",()=>click(page,"다음"),{...period,cursor:cursor("refunds")},
    {code:"PAY_CURSOR_INVALID",status:400,text:/첫 페이지/});
  await read(page,"refunds",()=>click(page,"처음으로"),period);
  for (const fault of [
    {code:"PAY_PERIOD_INVALID",status:400,text:/기간/},
    {code:"PAY_INVALID_INPUT",status:400,text:/조회 조건/},
    {code:"GWY_UPSTREAM_UNAVAILABLE",status:503,text:/일시적/},
    {code:"GWY_UPSTREAM_TIMEOUT",status:504,text:/지연/},
    {malformed:true,status:502,text:/응답/},
    {code:"GWY_FORBIDDEN",status:403,text:/권한/},
  ]) {
    await read(page,"refunds",()=>click(page,"조회"),period,fault);
    assert.ok(!(await page.locator("body").innerText()).includes(id("007",2)));
    await read(page,"refunds",()=>click(page,"다시 시도"),period);
  }
  console.log("PASS payment / cursor reset, safe PAY errors, temporary outage, malformed amount, forbidden and retry");
}

async function checkPayment({browser,origin,errors,watchPage,workspaceLogin}) {
  const context = await browser.newContext({baseURL:origin,viewport:{width:1440,height:960},timezoneId:"UTC"});
  // Synthetic fixtures only: town (Seoul, 007) and other (Daejeon, 008) share the same browser.
  state = {calls:[],tenant:"007"};
  try {
    // Check the exact copied value without reading or overwriting the user's system clipboard.
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,"clipboard",{value:{writeText:async value=>{
        if (window.denyCopy) throw new Error("Clipboard disabled");
        window.copiedId = value;
      }}});
    });
    const page = await watchPage(context,errors,(url,status)=>url==="/internal/admin/run" && state?.fault?.status===status);
    const period = {from:day(6),to:day(0)};
    const longer = {from:day(29),to:day(0)};
    await page.goto("/login");
    await readyForNavigation(page);
    await workspaceLogin(page,origin,"town","TENANT_MASTER","/seoul","현장 운영");
    await readyForNavigation(page);
    await read(page,"payments",()=>page.goto(route),period);
    const first = rows(page).first();
    assert.ok((await first.innerText()).includes(id("007",1)));
    assert.match(await first.innerText(),/이용권 구매/);
    assert.match(await first.innerText(),/모의 거래/);
    assert.match(await rows(page).nth(1).innerText(),/일반 거래/);
    assert.match(await rows(page).nth(1).innerText(),/—/);
    await capture(page,"payments");
    const activeTab = page.getByRole("tab",{selected:true});
    await activeTab.focus();
    await read(page,"refunds",()=>page.keyboard.press("ArrowRight"),period);
    assert.equal(await activeTab.innerText(),"환불 내역");
    await read(page,"payments",()=>page.keyboard.press("Home"),period);
    assert.equal(await activeTab.innerText(),"결제 내역");
    assert.ok(await activeTab.evaluate(node=>document.activeElement===node));
    await details(page,false);
    console.log("PASS payment / master, latest first, composite card and points, mock flag, keyboard details and copy");
    await unavailable(page,"payments",period);
    await filters(page,period);
    await switchWhileLoading(page,longer);
    await capture(page,"refunds");
    await details(page,true);
    await read(page,"refunds",()=>click(page,"다음"),{...longer,cursor:cursor("refunds")});
    assert.ok((await first.innerText()).includes(id("007",2,10)));
    await read(page,"refunds",()=>click(page,"이전"),longer);
    console.log("PASS payment / refund amount, restored points, nullable completion, original IDs and separate cursor");
    await unavailable(page,"refunds",longer);
    await faults(page,longer);
    await click(page,"로그아웃");
    await page.getByLabel("관리자 ID").waitFor();
    assert.ok(!(await page.locator("body").innerText()).includes(id("007",2)));

    state.tenant = "008";
    await page.setViewportSize({width:390,height:844});
    await workspaceLogin(page,origin,"other","TENANT_GENERAL","/seoul","현장 운영");
    await readyForNavigation(page);
    await read(page,"payments",()=>page.goto(route),period);
    for (const refund of [false,true]) {
      if (refund) await read(page,"refunds",()=>tab(page,"환불 내역"),period);
      assert.ok((await first.innerText()).includes(id("008",refund?2:1)));
      assert.doesNotMatch(await page.locator(".live").innerText(),/019adc55-9131-7542-8901-007/);
      await capture(page,refund?"refunds":"payments");
      await details(page,refund);
    }
    await read(page,"refunds",()=>click(page,"조회"),period,{code:"GWY_SESSION_ENDED",status:401});
    await page.getByLabel("관리자 ID").waitFor();
    assert.doesNotMatch(await page.locator("body").innerText(),/019adc55-9131-7542-8901-/);
    console.log("PASS payment / logout 007 to 008, general user, mobile views, session end and data cleanup");
  } finally {
    await context.close();
    state = undefined;
  }
}

module.exports = {handlePayment,checkPayment,checkPaymentAccess};
