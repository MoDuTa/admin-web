/* eslint-disable @typescript-eslint/no-require-imports */
// The local Gateway owns the clock, current reservation and history for these checks.
const assert = require("node:assert/strict");
const { realpathSync } = require("node:fs");
const path = require("node:path");
const doc = {documentNo:"교통정책과-1207",receivedOn:"2026-12-12"};
const actorId = "019adc55-9131-7542-8901-000000000789";
const now = () => new Date().toISOString();
const future = days => new Date(Date.now()+days*86400000).toISOString().slice(0,10)+"T00:01:37";
const flags = status => ({
  isMapVisible:true,isRentalAllowed:status==="ACTIVE",isPurchaseAllowed:status==="ACTIVE",
  isSelectable:status==="ACTIVE",isPolicySaveAllowed:status!=="ENDED",
  isAccountManageAllowed:status!=="ENDED",isAssetRegistrationAllowed:status!=="ENDED",
});
let state;

function fixture(tenantId="007") {
  return {tenantId,tenantName:tenantId==="007"?"가람시":"한울군",officialCode:tenantId.padStart(10,"0"),
    operationStatus:"ACTIVE",deploymentStatus:"COMPLETED",masterIssuanceStatus:"ISSUED",
    mapBounds:{southLatitude:35,northLatitude:36,westLongitude:127,eastLongitude:128},
    flags:flags("ACTIVE"),pendingRequest:null,registeredAt:"2026-12-12T09:32:00+09:00",
    version:10,latestChangeNo:6,appliedNo:4,reservation:null};
}
function actions(role) {
  const {row,owner} = state;
  const {operationStatus,reservation} = row;
  const central = role==="CENTRAL_MASTER";
  if ((!central && role!=="TENANT_MASTER") || operationStatus==="ENDED") return [];
  if (reservation) {
    if (Date.parse(reservation.effectiveAt)<=Date.now() || (!central && owner!==role)) return [];
    return reservation.targetStatus==="PAUSED" ? ["REPLACE_PAUSE","CANCEL_PAUSE"] : ["REPLACE_END","CANCEL_END"];
  }
  return [...(operationStatus==="ACTIVE"?["SCHEDULE_PAUSE"]:[]),...(central?["SCHEDULE_END"]:[])];
}
function record(operationType,actorRole,reason,reservationNo,beforeValue,afterValue) {
  const changeNo = ++state.row.latestChangeNo;
  state.row.version++;
  state.history.unshift({historyId:changeNo,changeNo,reservationNo,actorRole,operationType,reason,
    createdAt:now(),changes:[],actorId:actorRole==="SYSTEM"?null:actorId,beforeValue,afterValue,
    ...(actorRole==="CENTRAL_MASTER" && doc)});
}
function change(operation,role,targetStatus,body) {
  const {row} = state;
  const old = row.reservation;
  const closedReservationNo = old?.reservationNo ?? null;
  const cancelling = operation==="CANCEL";
  const reservation = cancelling ? {...old,status:"CANCELLED",closedChangeNo:row.latestChangeNo+1} : {
    reservationNo:row.latestChangeNo+1,targetStatus,flags:flags(targetStatus),reason:body.reason,
    effectiveAt:body.effectiveAt ?? new Date(Date.now()+30000).toISOString(),status:"RESERVED",
    previousReservationNo:closedReservationNo,requestedBy:actorId,closedChangeNo:null,
  };
  const summary = r => r && {targetStatus:r.targetStatus,effectiveAt:r.effectiveAt};
  row.reservation=cancelling?null:reservation;
  state.owner=role;
  record(operation,role,body.reason,reservation.reservationNo,summary(old),summary(row.reservation));
  const {tenantId,operationStatus,version,latestChangeNo,appliedNo} = row;
  return {tenantId,operationStatus,version,latestChangeNo,appliedNo,reservation,closedReservationNo};
}
function applyDue() {
  const {row} = state;
  const {targetStatus,reservationNo,reason} = row.reservation;
  assert.ok(Date.parse(row.reservation.effectiveAt)<=Date.now());
  record("APPLY","SYSTEM",reason,reservationNo,{operationStatus:row.operationStatus},{operationStatus:targetStatus});
  Object.assign(row,{operationStatus:targetStatus,flags:flags(targetStatus),reservation:null,appliedNo:row.latestChangeNo});
}

function handleReservations({req,url,actor,body,send}) {
  if (!state || !url.pathname.includes("/tenant/")) return false;
  const {row} = state;
  const {tenantId,roleCode} = actor.data;
  const local = !!tenantId;
  if (local) assert.equal(tenantId,row.tenantId);
  const base = "/api/"+(local?"admin":"central")+"/tenant/tenants";
  const detail = base+"/"+row.tenantId;
  const list = data => send({data,page:{size:10,nextCursor:null}});
  const error = (code,status,details) => send({code,message:"INTERNAL_FIXTURE_ONLY",details},status);
  if (req.method==="GET") {
    if (!local && url.pathname===base) {
      state.lists++;
      list([{...row,hasPendingRequest:false}]);
    } else if (url.pathname===detail+"/operation-histories") {
      state.histories++;
      list(state.history.slice(0,10));
    } else {
      assert.equal(url.pathname,detail);
      state.details++;
      if (state.failRead) {
        state.failRead=false;
        error("GWY_UPSTREAM_UNAVAILABLE",503);
      } else send({data:{...row,availableActions:actions(roleCode)}});
    }
    return true;
  }
  assert.equal(req.method,"POST");
  assert.equal(req.headers["idempotency-key"],undefined);
  const {operation,target,expected} = state.expected;
  state.expected=undefined;
  const end = target==="ENDED";
  assert.ok(actions(roleCode).includes(operation+(end?"_END":"_PAUSE")));
  const suffix = operation==="SCHEDULE"?"":"/"+row.reservation.reservationNo+
    (operation==="CANCEL"?"/cancellations":"/replacements");
  assert.equal(url.pathname,detail+(end?"/end":"/pause")+"-reservations"+suffix);
  assert.deepEqual(body,expected);
  state.writes++;
  const fault = state.fault;
  state.fault=undefined;
  if (fault==="early") {
    state.earliest=future(2)+"+09:00";
    error("TNT_EFFECTIVE_AT_TOO_EARLY",409,{earliestEffectiveAt:state.earliest});
  } else if (fault==="conflict") {
    change("SCHEDULE","CENTRAL_MASTER","PAUSED",{reason:"행안부 공문에 따른 점검"});
    error("TNT_VERSION_CONFLICT",409);
  } else {
    const result = change(operation,roleCode,target,body);
    state.failRead=fault==="read";
    if (fault==="malformed") result.closedReservationNo=999;
    send({data:result},operation==="CANCEL"?200:201);
  }
  return true;
}

const button = (page,name) => page.getByRole("button",{name,exact:true});
const click = (page,name) => button(page,name).click();
const visible = (page,value) => page.getByText(value,{exact:true}).first().waitFor();
const input = (page,name) => page.locator('[name="'+name+'"]');
const absent = async (page,name) => assert.equal(await button(page,name).count(),0,name);
const card = page => page.getByRole("region",{name:"예약 현황"});
const history = page => page.getByRole("region",{name:"운영 예약 작업 이력"});

async function settled(page) {
  await card(page).waitFor();
  await history(page).waitFor();
  await history(page).getByText("조회 중입니다.",{exact:true}).waitFor({state:"hidden"});
  assert.equal(await history(page).getByRole("alert").count(),0);
}

async function readBack(page,local,fault) {
  const commands=local ? ["ownTenant","ownTenantHistory"] : ["tenantList","tenantDetail","tenantHistory"];
  await Promise.all(commands.map(async command=>{
    const response=await page.waitForResponse(r=>r.url().endsWith("/internal/admin/run") &&
      r.request().postDataJSON().command===command);
    assert.equal(response.status(),fault==="read" && command==="tenantDetail"?503:200);
    assert.equal(await response.finished(),null);
  }));
}

async function capture(page,file) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth &&
    [...document.querySelectorAll("dialog[open]")].every(d=>d.scrollWidth<=d.clientWidth+1)));
  const directory=process.env.PR5_CAPTURE_DIR;
  if (!directory) return;
  const dir=realpathSync(directory),root=realpathSync(process.cwd());
  assert.ok(path.isAbsolute(directory) && dir!==root && !dir.startsWith(root+path.sep));
  await page.evaluate(async () => {
    await document.fonts.ready;
    document.querySelector("dialog[open]")?.scrollTo(0,0);
    window.scrollTo(0,0);
  });
  await page.mouse.move(0,0);
  await page.screenshot({path:path.join(dir,file+".png"),fullPage:true,animations:"disabled"});
}

async function openPanel(page,local) {
  await page.goto(local?"/seoul/preparation":"/national/tenants");
  if (!local) {
    const trigger=button(page,"가람시");
    await trigger.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("dialog").waitFor();
    assert.equal(await page.evaluate(()=>document.body.style.overflow),"hidden");
  }
  const tab=button(page,"운영 예약");
  await tab.focus();
  await page.keyboard.press("Enter");
  await button(page,"운영 상태 새로고침").waitFor();
  await settled(page);
}
const pause="운영 중지", end="운영 종료";
const title = (target,label) => target+" 예약 "+label;
const success = (target,label) => target+" 예약을 "+label+"했습니다.";

async function review(page,target,label,reason,{local=false,at,shot}={}) {
  await click(page,title(target,label));
  await input(page,"reason").fill(reason);
  if (!local) {
    for (const [key,value] of Object.entries(doc)) await input(page,key).fill(value);
  } else {
    assert.equal(await page.locator('[name="documentNo"],[name="receivedOn"]').count(),0);
  }
  if (target===end) {
    assert.equal(await input(page,"confirmText").inputValue(),"");
    await input(page,"confirmText").fill("007");
  } else assert.equal(await input(page,"confirmText").count(),0);
  if (at) {
    await page.getByRole("radio",{name:/직접 지정/}).check();
    await input(page,"effectiveAt").fill(at);
  }
  if (label==="취소") assert.equal(await input(page,"effectiveAt").count(),0);
  if (shot) await capture(page,shot);
  await click(page,"예약 내용 확인");
  await button(page,label+" 확정").waitFor();
  const operation={"등록":"SCHEDULE","교체":"REPLACE","취소":"CANCEL"}[label];
  const expected={expectedVersion:state.row.version,reason,...(!local && doc),
    ...(target===end && {confirmText:"007"}),...(at && {effectiveAt:at+"+09:00"})};
  return {operation,target:target===pause?"PAUSED":"ENDED",expected};
}

async function confirm(page,target,label,request,fault) {
  const {details,histories,writes,lists}=state;
  state.expected=request;
  state.fault=fault;
  const submit=button(page,label+" 확정");
  const local=page.url().includes("/seoul/");
  const trigger=()=>!fault && label==="등록"
    ? submit.evaluate(element=>{element.click();element.click();}) : submit.click();
  if (fault==="early") {
    const [response] = await Promise.all([
      page.waitForResponse(r=>r.url().endsWith("/internal/admin/run") &&
        r.request().postDataJSON().command==="tenantReplacePause"),trigger(),
    ]);
    assert.equal(response.status(),409);
    assert.equal((await response.json()).code,"TNT_EFFECTIVE_AT_TOO_EARLY");
  } else await Promise.all([readBack(page,local,fault),trigger()]);
  if (fault!=="early" && fault!=="read") await settled(page);
  assert.equal(state.writes,writes+1);
  if (fault) return;
  await visible(page,success(target,label));
  const next=label==="취소"?"등록":"교체";
  await button(page,title(target,next)).waitFor();
  assert.ok(state.details>details && state.histories>histories);
  if (!local) assert.ok(state.lists>lists);
  await visible(history(page),request.expected.reason);
  const heading=page.locator(".reservation-header");
  await visible(heading,"운영 중");
  assert.match(await heading.innerText(),new RegExp("최신 변경 번호\\s*"+state.row.latestChangeNo+"\\b"));
  assert.equal(state.row.operationStatus,"ACTIVE");
  assert.equal(state.row.appliedNo,4);
  if (label==="취소") await visible(page,"등록된 예약이 없습니다.");
  else {
    await visible(card(page),request.expected.reason);
    await visible(card(page),state.row.reservation.reservationNo+" · 예약됨");
    await visible(card(page),target+" 예정");
    await absent(page,title(pause,"등록"));
    await absent(page,title(end,"등록"));
  }
}

async function checkReservations({browser,origin,watchPage,errors,workspaceLogin}) {
  state={row:fixture(),history:[],details:0,lists:0,histories:0,writes:0};
  const contexts=[];
  async function login(name,role,width) {
    const local=role.startsWith("TENANT");
    const context=await browser.newContext({baseURL:origin,viewport:{width,height:width===390?844:1080},timezoneId:"UTC"});
    contexts.push(context);
    const page=await watchPage(context,errors,(path,status) =>
      path==="/internal/admin/run" && ((status===409 && state?.expected409) || (status===503 && state?.expected503)));
    await page.goto("/login");
    await workspaceLogin(page,origin,name,role,local?"/seoul":"/national",local?"현장 운영":"전국 운영 현황");
    await openPanel(page,local);
    return page;
  }
  try {
    const page=await login("master","CENTRAL_MASTER",1440);
    await visible(page,"등록된 예약이 없습니다.");
    await capture(page,"01-central-status");
    const registration=await review(page,pause,"등록","정기 안전 점검",{shot:"02-pause"});
    await confirm(page,pause,"등록",registration);
    const initial=state.row.reservation;
    const town=await login("town","TENANT_MASTER",1280);
    await visible(card(town),initial.reason);
    await visible(card(town),"행안부 대표 관리자");
    for (const name of ["교체","취소"]) await absent(town,title(pause,name));
    await absent(town,title(end,"등록"));
    await capture(town,"07-read-only");
    console.log("PASS reservation / central pause, double-submit lock, separate active state, central ownership / 1440, 1280");

    await openPanel(page,false);
    const replacement=await review(page,pause,"교체","야간 안전 점검으로 변경",{at:future(1)});
    await visible(card(page),initial.reason);
    await capture(page,"04-replace");
    state.expected409=true;
    await confirm(page,pause,"교체",replacement,"early");
    await page.getByText(/가장 빠른 적용 시각/).first().waitFor();
    assert.equal(await input(page,"reason").inputValue(),replacement.expected.reason);
    assert.equal(await input(page,"documentNo").inputValue(),doc.documentNo);
    assert.equal(state.row.reservation,initial);
    const alert=page.getByRole("region",{name:"운영 예약 변경"}).getByRole("alert");
    const [year,month,day]=state.earliest.slice(0,10).split("-").map(Number);
    assert.ok((await alert.innerText()).includes([year,month,day].join(". ")));
    assert.match(await alert.innerText(),/:01:37 KST/);
    assert.doesNotMatch(await page.locator(".live").innerText(),/INTERNAL_FIXTURE_ONLY/);
    await capture(page,"08-minimum-delay");
    state.expected409=false;
    const at=future(3);
    await input(page,"effectiveAt").fill(at);
    replacement.expected.effectiveAt=at+"+09:00";
    await click(page,"예약 내용 확인");
    await confirm(page,pause,"교체",replacement);
    assert.equal(state.row.reservation.previousReservationNo,initial.reservationNo);
    await openPanel(page,false);
    const cancellation=await review(page,pause,"취소","점검 일정 재협의");
    await visible(card(page),replacement.expected.reason);
    await capture(page,"05-cancel");
    await confirm(page,pause,"취소",cancellation);
    console.log("PASS reservation / earliest time, retained input and original reservation, KST seconds, replacement and cancellation");

    await openPanel(page,false);
    await click(page,title(end,"등록"));
    for (const name of ["documentNo","receivedOn","confirmText"])
      assert.ok(await input(page,name).evaluate(e=>e.validity.valueMissing));
    await input(page,"reason").fill("재검토");
    for (const [name,value] of Object.entries(doc)) await input(page,name).fill(value);
    await input(page,"confirmText").fill("7");
    await click(page,"예약 내용 확인");
    await page.getByText(/확인 문구에 대상 지자체 번호/).waitFor();
    await absent(page,"등록 확정");
    await click(page,"돌아가기");
    await page.waitForFunction(()=>document.activeElement?.textContent==="운영 종료 예약 등록");
    for (const label of ["등록","교체","취소"]) {
      const request=await review(page,end,label,"운영 협약 종료 일정 "+label,
        label==="등록"?{shot:"03-end",at:future(5)}:{});
      await confirm(page,end,label,request);
    }
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({state:"detached"});
    await page.waitForFunction(()=>document.body.style.overflow==="" && document.activeElement?.textContent==="가람시");
    console.log("PASS reservation / central end schedule, replace and cancel with exact confirmation and document");

    await openPanel(town,true);
    await absent(town,title(end,"등록"));
    for (const label of ["등록","교체","취소","등록"]) {
      const request=await review(town,pause,label,"관할 대여소 정비 "+label,{local:true});
      await confirm(town,pause,label,request);
      if (label==="교체") {
        await openPanel(town,true);
        await visible(card(town),"지자체 대표 관리자");
        await capture(town,"06-tenant-master");
      }
    }
    console.log("PASS reservation / tenant master three actions, no document or end, current status held / 1280");

    for (const [name,role] of [["central","CENTRAL_GENERAL"],["general","TENANT_GENERAL"]]) {
      const reader=await login(name,role,390);
      await visible(reader,state.row.reservation.reason);
      for (const kind of [pause,end]) for (const label of ["등록","교체","취소"])
        await absent(reader,title(kind,label));
      if (name==="general") await capture(reader,"09-mobile");
    }
    console.log("PASS reservation / central and tenant general can read only / 390");
    await openPanel(page,false);
    await confirm(page,pause,"교체",await review(page,pause,"교체","행안부 일정 조율"));
    await confirm(page,pause,"취소",await review(page,pause,"취소","취소 승인"));
    await openPanel(town,true);
    await confirm(town,pause,"등록",await review(town,pause,"등록","주말 점검",{local:true}));
    await openPanel(page,false);
    await confirm(page,pause,"취소",await review(page,pause,"취소","점검 일정 해제"));
    console.log("PASS reservation / central master can replace or cancel tenant-scheduled pause");

    await openPanel(town,true);
    const stale=await review(town,pause,"등록","다른 관리자와 동시 요청",{local:true});
    state.expected409=true;
    await confirm(town,pause,"등록",stale,"conflict");
    await town.getByText(/다른 관리자가/).first().waitFor();
    await visible(town,state.row.reservation.reason);
    await absent(town,title(pause,"교체"));
    await absent(town,title(pause,"취소"));
    assert.equal(await town.getByText(success(pause,"등록"),{exact:true}).count(),0);
    state.expected409=false;

    await openPanel(page,false);
    const cancel=await review(page,pause,"취소","최신 공문 확인");
    state.expected503=true;
    await confirm(page,pause,"취소",cancel,"read");
    await button(page,"다시 시도").waitFor();
    await absent(page,title(pause,"등록"));
    await visible(page,success(pause,"취소"));
    state.expected503=false;
    await openPanel(page,false);
    await visible(page,"등록된 예약이 없습니다.");
    console.log("PASS reservation / simultaneous change rejected, confirmed cancellation survives read failure");

    // A malformed success and a lost success must both require reconciliation.
    for (const fault of ["malformed","lost"]) {
      const label=fault==="malformed"?"등록":"취소";
      const request=await review(page,pause,label,"예약 응답 대조 "+label);
      const before=state.writes;
      const intercept=async route=>{
        if (route.request().postDataJSON().command!=="tenantCancelPause") return route.continue();
        const result=await route.fetch();
        assert.equal((await result.json()).httpStatus,200);
        await route.fulfill({status:200,contentType:"application/json",body:"{"});
      };
      if (fault==="lost") await page.route("**/internal/admin/run",intercept);
      try {
        await confirm(page,pause,label,request,fault);
        await page.getByText(/처리 결과 확인 필요/).first().waitFor();
        await absent(page,title(pause,label==="등록"?"취소":"등록"));
        if (fault==="malformed") {
          await openPanel(page,false);
          await visible(page,"처리 결과 확인 필요");
          await absent(page,title(pause,"취소"));
        }
        await click(page,"조회 결과 확인");
        await button(page,title(pause,label==="등록"?"취소":"등록")).waitFor();
        assert.equal(await page.getByText(success(pause,label),{exact:true}).count(),0);
        assert.equal(state.writes,before+1);
      } finally {
        if (fault==="lost") await page.unroute("**/internal/admin/run",intercept);
      }
    }
    console.log("PASS reservation / mismatched receipt and lost response require user recheck without automatic retry");

    change("SCHEDULE","TENANT_MASTER","PAUSED",{reason:"강설 대비 시설 점검"});
    state.row.reservation.effectiveAt=new Date(Date.now()-60000).toISOString();
    await openPanel(town,true);
    await town.getByText(/적용 예정 시각이 지났습니다/).first().waitFor();
    await absent(town,title(pause,"교체"));
    await absent(town,title(pause,"취소"));
    applyDue();
    await click(town,"운영 상태 새로고침");
    await visible(town,"등록된 예약이 없습니다.");
    await settled(town);
    await visible(town.locator(".reservation-header"),"운영 중지");
    await click(town,"로그아웃");
    await town.waitForURL(url=>url.pathname==="/login");
    state.row=fixture("008");
    state.history=[];
    await workspaceLogin(town,origin,"other","TENANT_GENERAL","/seoul","현장 운영");
    await openPanel(town,true);
    await visible(town,"한울군 · 008");
    assert.doesNotMatch(await town.locator(".live").innerText(),/가람시|강설 대비 시설 점검/);
    console.log("PASS reservation / due state, server-applied pause, logout then switch 007 to 008 in the same tab");
  } finally {
    await Promise.all(contexts.map(c=>c.close()));
    state=undefined;
  }
}

module.exports = {handleReservations,checkReservations};
