/* eslint-disable @typescript-eslint/no-require-imports */
// Loopback Gateway only. These scenarios run against a real production build.
const assert = require("node:assert/strict");
const { realpathSync } = require("node:fs");
const path = require("node:path");
const { setTimeout: sleep } = require("node:timers/promises");

const month = new Date(Date.now()+9*3600000).toISOString().slice(0,7);
const year = Number(month.slice(0,4));
const now = () => new Date().toISOString();
const marker = "INTERNAL_MILEAGE_ONLY";
const cursor = "eyJydWxlU2VxIjoyfQ";
const towns = ["가람시","한울군","다온시","푸른시","해솔군"].map((tenantName,i) => {
  const tenantId = String(i+7).padStart(3,"0");
  return {tenantName,tenantId,officialCode:tenantId.padStart(10,"0"),operationStatus:"ACTIVE",
    registeredAt:now(),deploymentStatus:"COMPLETED",masterIssuanceStatus:"ISSUED",hasPendingRequest:false};
});
let state;
const ruleId = n => "0193d4e7-1da0-7fa4-a501-"+String(n).padStart(12,"0");

function fixture() {
  const rules = Array.from({length:21},(_,i)=>({
    ruleId:ruleId(21-i),effectiveAt:new Date(Date.now()-(i+1)*86400000).toISOString(),
    minPayout:10,maxPayout:300-i*5,rideLimit:300,dailyLimit:600,monthlyLimit:6000,
    changeReason:i===0?"초기 지급 기준":i===20?"최초 기준 등록":"건당 지급 상한 조정",
  }));
  return {
    rules,writes:0,annual:new Map([[year,"120000000"]]),registeredAt:new Map([[year,year+"-01-01T00:00:00+09:00"]]),
    tenants:[
      {tenantId:"007",allocated:"7000000",plannedAmount:"7000000",allocType:"AUTO",paidTotal:"1700000",
        usedTotal:"-1200",potentialTotal:"210000",exhaustionRate:24.3,status:"NORMAL",exhaustedAt:null},
      {tenantId:"008",allocated:"1200000",plannedAmount:"1200000",allocType:"AUTO",paidTotal:"1200000",
        usedTotal:"430000",potentialTotal:"0",exhaustionRate:100,status:"EXHAUSTED",exhaustedAt:now()},
      {tenantId:"010",allocated:null,plannedAmount:"1800000",allocType:null,paidTotal:"0",
        usedTotal:"0",potentialTotal:"0",exhaustionRate:null,status:null,exhaustedAt:null},
      {tenantId:"011",allocated:"0",plannedAmount:null,allocType:"ADJUSTED",paidTotal:"0",
        usedTotal:"0",potentialTotal:"0",exhaustionRate:null,status:"EXHAUSTED",exhaustedAt:now()},
    ],
  };
}

const sum = field => String(state.tenants.reduce((s,t) => s+BigInt(t[field] ?? 0),0n));
function overview({fromMonth,toMonth,tenantId}) {
  const fiscalYear = Number(fromMonth.slice(0,4));
  assert.equal(Number(toMonth.slice(0,4)),fiscalYear);
  assert.ok(fromMonth<=toMonth);
  const current = fiscalYear===year;
  const totalBudget = state.annual.get(fiscalYear) ?? null;
  const expiredEarnedTotal = current?"3400":"0";
  const remainingBudget = current?String(BigInt(totalBudget)-BigInt(sum("paidTotal"))+3400n):totalBudget;
  // Allow signed server snapshots without attributing them to a particular event.
  const unsaved = state.tenants.reduce((sum,row)=>row.allocated===null?sum+BigInt(row.plannedAmount ?? "0"):sum,0n);
  const unallocatedRemaining = current?state.reportedRemaining ?? String(BigInt(remainingBudget)-BigInt(sum("allocated"))+
    BigInt(sum("paidTotal"))-unsaved):null;
  const annual = {fiscalYear,totalBudget,remainingBudget,unallocatedRemaining,expiredEarnedTotal,
    registeredAt:state.registeredAt.get(fiscalYear) ?? null,changedAt:current?state.changedAt ?? null:null};
  const months=[];
  for (let n=Number(fromMonth.slice(5)); n<=Number(toMonth.slice(5)); n++) {
    const targetMonth=fiscalYear+"-"+String(n).padStart(2,"0");
    months.push(targetMonth===month ? {
      targetMonth,planStatus:"PLANNED",nationalLimit:"10000000",allocated:sum("allocated"),
      paidTotal:sum("paidTotal"),usedTotal:sum("usedTotal"),potentialTotal:sum("potentialTotal"),
      tenants:state.tenants.filter(t=>!tenantId || t.tenantId===tenantId),
    } : {targetMonth,planStatus:null,nationalLimit:null,allocated:"0",paidTotal:"0",usedTotal:"0",potentialTotal:"0",tenants:[]});
  }
  return {annual,months,migrationTotals:[],migratedUnusedTotal:"0"};
}
const currentAnnual = () => overview({fromMonth:month,toMonth:month}).annual;

function adjust({tenantId,targetMonth,allocated,expectedAllocated}) {
  assert.equal(targetMonth,month);
  let t=state.tenants.find(row=>row.tenantId===tenantId);
  assert.equal(expectedAllocated,t?.allocated ?? null);
  if (!t) {
    t={tenantId,paidTotal:"0",usedTotal:"0",potentialTotal:"0",plannedAmount:null,exhaustedAt:null};
    state.tenants.push(t);
    state.tenants.sort((a,b)=>a.tenantId.localeCompare(b.tenantId));
  }
  const status=BigInt(allocated)-BigInt(t.paidTotal)<BigInt(state.rules[0].minPayout)?"EXHAUSTED":"NORMAL";
  if (status==="EXHAUSTED") t.exhaustedAt=now();
  // The monthly amounts in this fixture are all below ten million points.
  const exhaustionRate=allocated==="0"?null:Math.round(Number(t.paidTotal)*1000/Number(allocated))/10;
  Object.assign(t,{allocated,allocType:"ADJUSTED",exhaustionRate,status});
  return {tenantId,targetMonth,allocated,allocType:t.allocType,status,paidTotal:t.paidTotal,
    unallocatedRemaining:currentAnnual().unallocatedRemaining};
}

const rejectedBudgets=["MIL_UNALLOCATED_EXCEEDED","MIL_BUDGET_BELOW_PAID","MIL_BUDGET_NOT_READY"];
const isConflict=fault=>fault==="conflict" || fault==="ended" || rejectedBudgets.includes(fault);

async function handleMileage({actor,req,url,body,send}) {
  if (!state) return false;
  const {pathname,searchParams}=url;
  if (pathname==="/api/central/tenant/tenants") {
    assert.equal(req.method,"GET");
    send({data:towns,page:{size:Number(searchParams.get("size")),nextCursor:null}});
    return true;
  }
  const base="/api/central/mileage/";
  if (!pathname.startsWith(base)) return false;
  const resource=pathname.slice(base.length);
  assert.ok(["CENTRAL_MASTER","CENTRAL_GENERAL"].includes(actor.data.roleCode));
  const error=(code,status)=>send({code,message:marker},status);
  if (req.method==="GET") {
    if (resource==="rules") {
      assert.equal(searchParams.get("size"),"20");
      const next=searchParams.has("cursor");
      if (next) assert.equal(searchParams.get("cursor"),cursor);
      const history=next?state.rules.slice(20):state.rules.slice(0,20);
      send({data:{current:state.rules[0],history},page:{size:20,nextCursor:next?null:cursor}});
    } else {
      assert.equal(resource,"budgets");
      assert.ok([...searchParams.keys()].every(k=>["fromMonth","toMonth","tenantId"].includes(k)));
      state.query=Object.fromEntries(searchParams);
      if (state.failRead) {
        state.failRead=false;
        error("GWY_UPSTREAM_UNAVAILABLE",503);
      } else send({data:overview(state.query)});
    }
    return true;
  }
  assert.equal(actor.data.roleCode,"CENTRAL_MASTER");
  assert.equal(req.method,"PUT");
  assert.equal(req.headers["idempotency-key"],undefined);
  assert.deepEqual({resource,body},state.expected);
  state.expected=undefined;
  state.writes++;
  await sleep(150);
  const conflict=state.fault==="conflict";
  if (resource==="rules") {
    const {expectedRuleId,...values}=body;
    assert.equal(expectedRuleId,state.rules[0].ruleId);
    if (conflict) Object.assign(values,{maxPayout:250,changeReason:"다른 담당자의 변경"});
    state.rules.unshift({...values,ruleId:ruleId(state.rules.length+1),effectiveAt:now()});
    if (conflict) error("MIL_RULE_CHANGED",409);
    else send({data:state.rules[0]});
  } else if (resource==="budgets") {
    if (rejectedBudgets.includes(state.fault)) {
      error(state.fault,409);
      return true;
    }
    if (state.fault==="ended") {
      error("MIL_TENANT_ENDED",409);
      return true;
    }
    const result=adjust(conflict?{...body,allocated:"7500000"}:body);
    if (conflict) error("MIL_BUDGET_CHANGED",409);
    else send({data:result});
  } else {
    assert.equal(resource,"annual-budgets");
    const {fiscalYear,totalBudget,expectedTotalBudget}=body;
    assert.equal(expectedTotalBudget,state.annual.get(fiscalYear) ?? null);
    if (conflict) {
      state.annual.set(fiscalYear,"122000000");
      error("MIL_BUDGET_CHANGED",409);
      return true;
    }
    state.annual.set(fiscalYear,totalBudget);
    if (expectedTotalBudget===null) state.registeredAt.set(fiscalYear,now());
    else state.changedAt=now();
    const current=fiscalYear===year;
    state.failRead=state.fault==="read";
    send({data:{fiscalYear,totalBudget,changeType:expectedTotalBudget===null?"REGISTER":"CHANGE",
      remainingBudget:current?currentAnnual().remainingBudget:totalBudget,
      unallocatedRemaining:current?currentAnnual().unallocatedRemaining:null,isAllocationStarted:false}});
  }
  return true;
}

const button = (scope,name) => scope.getByRole("button",{name,exact:true});
const click = (scope,name) => button(scope,name).click();
const visible = (scope,text) => scope.getByText(text).first().waitFor();
const dialog = page => page.getByRole("dialog");
const row = (page,name) => page.getByRole("row").filter({hasText:name});
const named = (page,key) => page.locator('[name="'+key+'"]');
const budgetPath = "/national/budget";
const rulePath = "/national/mileage-rules";

// A rapid redirect can interrupt a first load of the local font before Chrome paints the menu.
async function readyForNavigation(page) {
  assert.ok(await page.evaluate(async () => {
    const faces=await document.fonts.load('14px "Pretendard Variable"');
    await document.fonts.ready;
    return faces.length>0 && faces.every(face=>face.status==="loaded");
  }),"Pretendard must finish loading before navigation");
}

async function capture(page,file,target) {
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
    [...document.querySelectorAll("dialog[open]")].every(d=>d.scrollWidth<=d.clientWidth+1)),file);
  assert.doesNotMatch(await page.content(),/mock-access-|mock-refresh-|gateway\.central|INTERNAL_MILEAGE_ONLY/);
  await readyForNavigation(page);
  const directory=process.env.PR6_CAPTURE_DIR;
  if (!directory) return;
  const dir=realpathSync(directory),root=realpathSync(process.cwd());
  assert.ok(path.isAbsolute(directory) && dir!==root && !dir.startsWith(root+path.sep));
  await page.evaluate(async ()=>{
    document.querySelector("dialog[open]")?.scrollTo(0,0);
    window.scrollTo(0,0);
  });
  if (target) await target.evaluate(el=>el.scrollIntoView({block:"center",inline:"center"}));
  await page.mouse.move(0,0);
  await page.screenshot({path:path.join(dir,file+".png"),fullPage:!target,animations:"disabled"});
}

async function keyboardDialog(page,trigger) {
  const overflow=()=>page.evaluate(()=>document.body.style.overflow);
  const before=await overflow();
  await trigger.focus();
  await page.keyboard.press("Enter");
  await dialog(page).waitFor();
  assert.equal(await overflow(),"hidden");
  assert.ok(await dialog(page).evaluate(el=>el.contains(document.activeElement)));
  await page.keyboard.press("Escape");
  await dialog(page).waitFor({state:"hidden"});
  assert.equal(await overflow(),before);
  assert.ok(await trigger.evaluate(el=>document.activeElement===el));
}

async function response(page,command,status=200) {
  const result=await page.waitForResponse(r=>r.url().endsWith("/internal/admin/run") &&
    r.request().postDataJSON().command===command);
  assert.equal(result.status(),status,command);
  assert.match(result.headers()["cache-control"],/no-store/);
  assert.equal(await result.finished(),null);
}

// Deliver a malformed response to the browser only after the Gateway has committed the write.
async function save(page,resource,body,fault) {
  const writes=state.writes;
  state.expected={resource,body};
  state.fault=fault;
  const command={rules:"mileageRulesSave",budgets:"mileageBudgetAdjust","annual-budgets":"mileageAnnualSave"}[resource];
  const intercept=async route=>{
    if (route.request().postDataJSON().command!==command) return route.continue();
    const actual=await route.fetch();
    assert.equal((await actual.json()).httpStatus,200);
    // A later editor may have already changed the amounts again before the first editor rechecks.
    if (resource==="annual-budgets") state.annual.set(body.fiscalYear,"9007199254740995");
    await route.fulfill({status:200,contentType:"application/json",headers:{"cache-control":"no-store"},body:"{"});
  };
  if (fault==="lost") await page.route("**/internal/admin/run",intercept);
  try {
    const submit=button(dialog(page),"저장");
    await submit.waitFor();
    await Promise.all([
      response(page,command,isConflict(fault)?409:200),
      response(page,resource==="rules"?"mileageRules":"mileageBudgets",fault==="read"?503:200),
      submit.evaluate(el=>{el.click();el.click();}),
    ]);
    assert.equal(state.writes,writes+1);
    if (!fault || fault==="read") {
      await dialog(page).waitFor({state:"hidden"});
      await visible(page,/저장했습니다/);
    } else assert.doesNotMatch(await page.locator(".live").innerText(),/저장했습니다/);
    assert.ok(!(await page.locator(".live").innerText()).includes(marker));
  } finally {
    if (fault==="lost") await page.unroute("**/internal/admin/run",intercept);
    state.fault=undefined;
  }
}

async function checkRules(page) {
  await page.goto(rulePath);
  await row(page,"초기 지급 기준").waitFor();
  assert.equal(await page.locator("tbody tr").count(),20);
  await capture(page,"01-current-rules",page.getByRole("heading",{name:"현재 지급 기준"}));
  await capture(page,"03-rule-history");
  await click(page,"다음");
  await row(page,"최초 기준 등록").waitFor();
  assert.equal(await page.locator("tbody tr").count(),1);
  await click(page,"이전");
  await row(page,"초기 지급 기준").waitFor();
  await keyboardDialog(page,button(page,"지급 기준 변경"));
  const edit=async (maxPayout,changeReason)=>{
    await click(page,"지급 기준 변경");
    const original=state.rules[0];
    const {minPayout,rideLimit,dailyLimit,monthlyLimit}=original;
    const amounts={minPayout,maxPayout:original.maxPayout,rideLimit,dailyLimit,monthlyLimit};
    for (const [key,value] of Object.entries(amounts))
      assert.equal(await named(page,key).inputValue(),String(value));
    assert.ok(await button(page,"변경 내용 검토").isDisabled());
    const field=named(page,"maxPayout");
    await field.fill("301");
    assert.ok(await button(page,"변경 내용 검토").isDisabled());
    await field.fill(String(maxPayout));
    await named(page,"changeReason").fill(changeReason);
    await click(page,"변경 내용 검토");
    await button(page,"저장").waitFor();
    return {...amounts,maxPayout,changeReason,expectedRuleId:original.ruleId};
  };
  const first=await edit(200,"지급 실적을 반영한 건당 상한 조정");
  await capture(page,"02-rule-comparison",dialog(page));
  await save(page,"rules",first,"conflict");
  await visible(dialog(page),/다른 관리자/);
  assert.equal(await named(page,"maxPayout").inputValue(),"200");
  assert.equal(await named(page,"changeReason").inputValue(),first.changeReason);
  await click(page,"변경 내용 검토");
  await visible(dialog(page),"250P");
  await save(page,"rules",{...first,expectedRuleId:state.rules[0].ruleId});
  await row(page,first.changeReason).waitFor();
  assert.equal(state.rules.length,23);
  console.log("PASS mileage / current and history, paging, keyboard focus, concurrent version, retained input and one new rule");

  const lost=await edit(220,"적립 확대");
  await save(page,"rules",lost,"lost");
  await visible(page,"저장 결과 확인 필요");
  await row(page,lost.changeReason).waitFor();
  await page.reload();
  await visible(page,"저장 결과 확인 필요");
  await row(page,lost.changeReason).waitFor();
  assert.ok(await button(page,"지급 기준 변경").isDisabled());
  await click(page,"확인 후 계속");
  await button(page,"지급 기준 변경").waitFor();
  assert.equal(state.rules.length,24);
  console.log("PASS mileage / missing save response, history recheck on re-entry, no duplicate rule");
}

async function search(page,tenantId) {
  await page.getByRole("combobox",{name:"지자체",exact:true}).selectOption(tenantId);
  await Promise.all([response(page,"mileageBudgets"),click(page,"조회")]);
  assert.deepEqual(state.query,{fromMonth:month,toMonth:month,tenantId});
}

async function reviewBudget(page,value,reason,annual=false) {
  const amount=dialog(page).getByLabel(annual?/변경 후 총예산/:/조정 후 배정 예산/);
  await amount.fill(value);
  await dialog(page).getByLabel(/변경 사유/).fill(reason);
  await click(dialog(page),"변경 내용 확인");
  await button(dialog(page),"저장").waitFor();
  assert.ok((await dialog(page).innerText()).includes(reason));
}

async function checkFact(page,label,expected) {
  const value=dialog(page).locator("dt").filter({hasText:new RegExp("^"+label+"$")}).locator("xpath=following-sibling::dd");
  await value.filter({hasText:new RegExp("^"+expected+"$")}).waitFor();
  assert.equal(await value.innerText(),expected,label);
}

async function captureWidths(page,name,target) {
  for (const [width,height] of [[1440,1080],[1280,960],[390,844]]) {
    await page.setViewportSize({width,height});
    await capture(page,name+"-"+width,target);
  }
  await page.setViewportSize({width:1440,height:1080});
}

async function checkBudgetRefresh(page) {
  const previous=state;
  state=fixture();
  state.annual.set(year,"11196600");
  const modal=dialog(page);
  const recheck=(name="다시 조회",status=200) =>
    Promise.all([response(page,"mileageBudgets",status),click(modal,name)]);
  const attempt={tenantId:"007",targetMonth:month,allocated:"7400000",expectedAllocated:"7000000",
    changeReason:"참여 지자체 배정 재검토"};
  await page.goto(budgetPath);
  await click(row(page,"가람시"),"조정");
  await checkFact(page,"미배정 남은 예산","1,200,000P");
  await reviewBudget(page,attempt.allocated,attempt.changeReason);
  // Other changes before our save. The conflict handler also raises 007's allocation by 500,000P.
  adjust({tenantId:"008",targetMonth:month,allocated:"1700000",expectedAllocated:"1200000"});
  state.tenants[0].paidTotal="1800000";
  await save(page,"budgets",attempt,"conflict");
  await visible(modal,/다른 관리자/);
  await checkFact(page,"최신 미배정 남은 예산","200,000P");
  await recheck();
  await checkFact(page,"최신 미배정 남은 예산","200,000P");
  await checkFact(page,"최신 지급 총액","1,800,000P");
  await checkFact(page,"최신 배정 예산","7,500,000P");
  await checkFact(page,"최초 확인 금액","7,000,000P");
  await checkFact(page,"요청 금액","7,400,000P");
  await captureWidths(page,"11-latest-budget",modal.getByText("200,000P",{exact:true}));
  console.log("PASS mileage / conflict and manual refresh show latest balance, paid total and allocation before re-review");

  state.fault="read";
  state.failRead=true;
  await recheck("다시 조회",503);
  await visible(modal,/최신 예산 정보를 확인하지 못했습니다/);
  assert.equal(await modal.getByText("최신 미배정 남은 예산",{exact:true}).count(),0);
  assert.equal(await button(modal,"다시 검토").count(),0);
  await recheck("다시 시도");
  state.fault=undefined;
  await checkFact(page,"최신 미배정 남은 예산","200,000P");
  console.log("PASS mileage / failed read has no stale result, successful retry restores the current balance");

  // Hold only delivery of the next parsed MIL-03 payload. Both HTTP requests still pass through the BFF.
  await page.evaluate(()=>{
    const read=Response.prototype.json;
    Response.prototype.json=async function() {
      const value=await read.call(this);
      if (this.url.endsWith("/internal/admin/run") && value?.data?.annual) {
        Response.prototype.json=read;
        await new Promise(resolve=>{ window.releaseBudgetRead=resolve; });
      }
      return value;
    };
  });
  await recheck();
  await page.waitForFunction(()=>!!window.releaseBudgetRead);
  state.reportedRemaining="-200000";
  await recheck();
  await checkFact(page,"최신 미배정 남은 예산","-200,000P");
  await page.evaluate(async ()=>{
    window.releaseBudgetRead();
    delete window.releaseBudgetRead;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  await checkFact(page,"최신 미배정 남은 예산","-200,000P");
  await visible(modal,/미배정 잔액이 부족합니다/);
  await checkFact(page,"최초 확인 금액","7,000,000P");
  await visible(modal,attempt.changeReason);
  await captureWidths(page,"12-negative-conflict",modal.getByText("-200,000P",{exact:true}));
  state.reportedRemaining=undefined;
  await recheck();
  await checkFact(page,"최신 미배정 남은 예산","200,000P");
  assert.doesNotMatch(await modal.innerText(),/미배정 잔액이 부족합니다/);
  assert.equal(state.writes,1);
  await click(modal,"다시 검토");
  assert.equal(await modal.getByLabel(/조정 후 배정 예산/).inputValue(),attempt.allocated);
  assert.equal(await modal.getByLabel(/변경 사유/).inputValue(),attempt.changeReason);
  await visible(modal,"감액 100,000P");
  await click(modal,"변경 내용 확인");
  await save(page,"budgets",{...attempt,expectedAllocated:"7500000"});
  console.log("PASS mileage / delayed response ignored, negative balance and recovery, preserved input, explicit rebase only");

  state=fixture();
  state.reportedRemaining="-200000";
  await page.goto(budgetPath);
  await visible(row(page,"가람시"),"-1,200P");
  await visible(page,/미배정 잔액이 부족합니다/);
  const national=page.getByRole("table",{name:"전국 월별 예산 집행 현황"});
  await visible(national,"8,200,000P");
  await visible(national,"2,900,000P");
  await visible(row(page,"한울군"),"1,200,000P");
  const negative=page.locator(".mileage-stats").getByText("-200,000P",{exact:true});
  await negative.waitFor();
  await captureWidths(page,"13-negative-budget");
  await click(row(page,"가람시"),"조정");
  const amount=modal.getByLabel(/조정 후 배정 예산/);
  await amount.fill("7000001");
  assert.ok(await button(modal,"변경 내용 확인").isDisabled());
  await amount.fill("6800000");
  assert.ok(await button(modal,"변경 내용 확인").isEnabled());
  await click(modal,"닫기");
  await click(page,"총예산 변경");
  const annual=modal.getByLabel(/변경 후 총예산/);
  await annual.fill("119999999");
  assert.ok(await button(modal,"변경 내용 확인").isDisabled());
  await annual.fill("120200000");
  assert.ok(await button(modal,"변경 내용 확인").isEnabled());
  await click(modal,"닫기");
  state.reportedRemaining=undefined;
  await Promise.all([response(page,"mileageBudgets"),click(page,"새로고침")]);
  await visible(page,"110,003,400P");
  assert.doesNotMatch(await page.locator(".live").innerText(),/미배정 잔액이 부족합니다/);
  assert.equal(state.writes,0);
  console.log("PASS mileage / signed balance with national and tenant totals, allowed recovery, normal refresh at 1440/1280/390");
  await checkRejectedAdjustments(page);
  state=previous;
}

async function checkRejectedAdjustments(page) {
  const modal=dialog(page);
  for (const code of rejectedBudgets) {
    const ready=code!=="MIL_BUDGET_NOT_READY";
    const body={tenantId:ready?"007":"009",targetMonth:month,expectedAllocated:ready?"7000000":null,
      allocated:!ready?"500000":code==="MIL_BUDGET_BELOW_PAID"?"1700000":"7400000",changeReason:"배정 검토"};
    if (ready) await click(row(page,"가람시"),"조정");
    else {
      state.reportedRemaining=undefined;
      await search(page,body.tenantId);
      await click(page,"최초 배정");
    }
    await reviewBudget(page,body.allocated,body.changeReason);
    if (code==="MIL_UNALLOCATED_EXCEEDED") state.reportedRemaining="200000";
    if (code==="MIL_BUDGET_BELOW_PAID") Object.assign(state.tenants[0],{paidTotal:"1800000",exhaustionRate:25.7});
    if (!ready) state.tenants.splice(2,0,{...state.tenants[2],tenantId:"009",plannedAmount:"500000"});
    await save(page,"budgets",body,code);
    if (ready) {
      if (code==="MIL_UNALLOCATED_EXCEEDED") await checkFact(page,"최신 미배정 남은 예산","200,000P");
      else await checkFact(page,"최신 지급 총액","1,800,000P");
      await click(modal,"다시 검토");
      assert.equal(await modal.getByLabel(/조정 후 배정 예산/).inputValue(),body.allocated);
      assert.ok(await button(modal,"변경 내용 확인").isDisabled());
    } else {
      await visible(modal,/준비되지 않았습니다/);
      await button(modal,"다시 조회").waitFor();
      await checkFact(page,"최신 미배정 남은 예산","109,503,400P");
      assert.equal(await button(modal,"다시 검토").count(),0);
    }
    await click(modal,"닫기");
  }
  assert.equal(state.writes,3);
  console.log("PASS mileage / unallocated and paid bounds recomputed on re-review, pending allocation cannot be resubmitted");
}

async function checkMonthly(page) {
  await page.goto(budgetPath);
  const first=row(page,"가람시");
  const exhausted=/소진\s*·\s*적립 중단/;
  await visible(first,"24.3%");
  assert.deepEqual(state.query,{fromMonth:month,toMonth:month});
  assert.match(await first.innerText(),/-1,200P/);
  await visible(row(page,"한울군"),exhausted);
  await visible(row(page,"해솔군"),"0P");
  assert.doesNotMatch(await row(page,"해솔군").innerText(),/%/);
  await visible(row(page,"푸른시"),/진행|저장 중|처리 중/);
  assert.equal(await button(row(page,"푸른시"),"조정").and(page.locator(":enabled")).count(),0);
  await capture(page,"04-national-budget");
  await capture(page,"05-tenant-budgets",first.getByText("24.3%"));
  await search(page,"007");
  await visible(first,"24.3%");
  await row(page,"한울군").waitFor({state:"hidden"});
  assert.equal(await row(page,"한울군").count(),0);
  await visible(page,"8,200,000P");
  await visible(page,"2,900,000P");
  await keyboardDialog(page,button(first,"조정"));
  console.log("PASS mileage / national totals after filtering 007, signed usage, zero and pending allocation");

  const update={tenantId:"007",targetMonth:month,allocated:"1700000",expectedAllocated:"7000000",
    changeReason:"잔여 예산 조정"};
  await click(first,"조정");
  await reviewBudget(page,update.allocated,update.changeReason);
  await capture(page,"06-month-adjustment",dialog(page));
  await save(page,"budgets",update,"conflict");
  await visible(dialog(page),/다른 관리자/);
  await click(dialog(page),"다시 검토");
  assert.equal(await dialog(page).getByLabel(/조정 후 배정 예산/).inputValue(),update.allocated);
  assert.equal(await dialog(page).getByLabel(/변경 사유/).inputValue(),update.changeReason);
  await click(dialog(page),"변경 내용 확인");
  await visible(dialog(page),"7,500,000P");
  await save(page,"budgets",{...update,expectedAllocated:"7500000"});
  await visible(first,exhausted);
  await capture(page,"08-exhausted",first.getByText(exhausted));
  const resume={...update,allocated:"2000000",expectedAllocated:update.allocated,changeReason:"추가 배정"};
  await click(first,"조정");
  await reviewBudget(page,resume.allocated,resume.changeReason);
  await save(page,"budgets",resume);
  await visible(first,"정상");
  await visible(first,"85.0%");
  console.log("PASS mileage / re-review after conflict, reduction to paid total, accrual stop and resumption");

  await search(page,"009");
  await click(page,"최초 배정");
  const initial={tenantId:"009",targetMonth:month,allocated:"500000",expectedAllocated:null,changeReason:"신규 지자체 배정"};
  await reviewBudget(page,initial.allocated,initial.changeReason);
  const before=state.writes;
  await save(page,"budgets",initial,"lost");
  await visible(dialog(page),"저장 결과 미확인");
  await click(dialog(page),"닫기");
  await page.reload();
  await visible(page,"저장 결과 미확인");
  assert.equal(await button(page,"총예산 변경").count(),0);
  await click(page,"결과 확인");
  await button(page,"확인 종료").waitFor();
  await visible(page,"500,000P");
  await click(page,"확인 종료");
  await visible(row(page,"다온시"),"0.0%");
  assert.equal(state.writes,before+1);
  console.log("PASS mileage / initial allocation without a row, lost response, retained request and explicit recheck");
}

async function checkAnnual(page) {
  await page.setViewportSize({width:1280,height:960});
  await page.goto(budgetPath);
  await row(page,"다온시").waitFor();
  await click(page,"총예산 변경");
  const update={fiscalYear:year,totalBudget:"130000000",expectedTotalBudget:"120000000",changeReason:"참여 지자체 확대"};
  await reviewBudget(page,update.totalBudget,update.changeReason,true);
  await save(page,"annual-budgets",update,"conflict");
  await visible(dialog(page),"122,000,000P");
  await checkFact(page,"최신 총예산","122,000,000P");
  await checkFact(page,"최초 확인 금액","120,000,000P");
  await checkFact(page,"요청 금액","130,000,000P");
  await click(dialog(page),"다시 검토");
  assert.equal(await dialog(page).getByLabel(/변경 후 총예산/).inputValue(),update.totalBudget);
  assert.equal(await dialog(page).getByLabel(/변경 사유/).inputValue(),update.changeReason);
  await click(dialog(page),"변경 내용 확인");
  update.expectedTotalBudget="122000000";
  await capture(page,"07-annual-review",dialog(page));
  await save(page,"annual-budgets",update,"read");
  await click(page,"다시 시도");
  await visible(page,"130,000,000P");
  const registration={fiscalYear:year+1,totalBudget:"9007199254740993",expectedTotalBudget:null,changeReason:"차년도 최초 등록"};
  const start=page.getByLabel("시작 연월");
  await start.fill((year+1)+"-01");
  assert.ok(await button(page,"조회").isDisabled());
  await start.fill(year+"-12");
  await page.getByLabel("종료 연월").fill(year+"-01");
  assert.ok(await button(page,"조회").isDisabled());
  await page.getByLabel("회계연도",{exact:true}).fill(String(year+1));
  await Promise.all([response(page,"mileageBudgets"),click(page,"조회")]);
  assert.deepEqual(state.query,{fromMonth:(year+1)+"-01",toMonth:(year+1)+"-12"});
  await click(page,"총예산 등록");
  await reviewBudget(page,registration.totalBudget,registration.changeReason,true);
  await save(page,"annual-budgets",registration);
  await visible(page,"9,007,199,254,740,993P");
  await click(page,"총예산 변경");
  const later={...registration,totalBudget:"9007199254740994",expectedTotalBudget:registration.totalBudget,
    changeReason:"차년도 추가 편성"};
  await reviewBudget(page,later.totalBudget,later.changeReason,true);
  await save(page,"annual-budgets",later,"lost");
  await visible(dialog(page),"저장 결과 미확인");
  await visible(dialog(page),"요청과 다름");
  for (const amount of ["9,007,199,254,740,993P","9,007,199,254,740,994P","9,007,199,254,740,995P"])
    await visible(dialog(page),amount);
  await click(dialog(page),"확인 종료");
  await dialog(page).waitFor({state:"hidden"});
  console.log("PASS mileage / lost annual response followed by a different amount keeps the original request visible");

  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.goto(budgetPath);
  await visible(row(page,"다온시"),"0.0%");
  await capture(page,"10-mobile-budget");
  const ended=row(page,"한울군");
  await click(ended,"조정");
  const attempt={tenantId:"008",targetMonth:month,allocated:"1400000",expectedAllocated:"1200000",changeReason:"배정 변경"};
  await reviewBudget(page,attempt.allocated,attempt.changeReason);
  await save(page,"budgets",attempt,"ended");
  await visible(dialog(page),/종료된 지자체/);
  assert.equal(await button(dialog(page),"다시 검토").count(),0);
  await click(dialog(page),"닫기");
  await visible(ended,"운영 종료");
  assert.equal(await button(ended,"조정").count(),0);
  console.log("PASS mileage / ended tenant rejected during edit cannot be submitted again");
  console.log("PASS mileage / annual change with failed readback, future registration beyond safe integer, 1280 and 390");
}

async function checkMileage({browser,origin,watchPage,errors,workspaceLogin}) {
  state=fixture();
  const context=await browser.newContext({baseURL:origin,viewport:{width:1440,height:1080},timezoneId:"UTC"});
  try {
    const page=await watchPage(context,errors,(path,status)=>path==="/internal/admin/run" &&
      ((status===409 && isConflict(state?.fault)) || (status===503 && state?.fault==="read")));
    await page.goto("/login");
    await readyForNavigation(page);
    await workspaceLogin(page,origin,"master","CENTRAL_MASTER","/national","전국 운영 현황");
    for (const url of [rulePath,budgetPath]) await page.locator('nav a[href="'+url+'"]').first().waitFor();
    await readyForNavigation(page);
    await checkRules(page);
    await checkBudgetRefresh(page);
    await checkMonthly(page);
    await checkAnnual(page);

    await page.setViewportSize({width:1440,height:1080});
    await click(page,"로그아웃");
    await page.getByLabel("관리자 ID").waitFor();
    assert.doesNotMatch(await page.locator("body").innerText(),/130,000,000P|다온시/);
    state=fixture();
    await workspaceLogin(page,origin,"central","CENTRAL_GENERAL","/national","전국 운영 현황");
    await page.goto(rulePath);
    await row(page,"초기 지급 기준").waitFor();
    assert.equal(await button(page,"지급 기준 변경").count(),0);
    await page.goto(budgetPath);
    await visible(row(page,"가람시"),"24.3%");
    assert.equal(await page.getByRole("button",{name:/조정|총예산 변경|총예산 등록|최초 배정/}).count(),0);
    assert.doesNotMatch(await page.locator(".live").innerText(),/130,000,000P|저장 결과 미확인/);
    await capture(page,"09-general-read-only");
    console.log("PASS mileage / logout, account switch and CENTRAL_GENERAL read-only views");
  } finally {
    await context.close();
    state=undefined;
  }
}

module.exports = {checkMileage,handleMileage,readyForNavigation};
