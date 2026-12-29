/* eslint-disable @typescript-eslint/no-require-imports */
// Local Gateway contract fixtures. Never point simulator tests at a deployed service.
const assert = require("node:assert/strict");
const id = "019adc55-9131-7542-8901-000000000011";
const stamp = "2026-12-29T01:00:00Z";
const keyPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const list = data => ({data,page:{nextCursor:null,size:20}});
let current;

function simulator({url,send,req,actor}) {
  const prefix = "/api/ops/simulator/";
  if (!url.pathname.startsWith(prefix)) return false;
  assert.equal(actor.data.roleCode,"ROOT");
  assert.equal(req.method,"GET");
  assert.equal(req.headers["x-tenant-id"],undefined);
  const resource = url.pathname.slice(prefix.length);
  const tenantId = "007";
  const stationId = tenantId+"-"+id;
  if (resource === "readiness") {
    send({data:{waitingDeviceCount:3,linkedDeviceCount:5,waitingPendingEventCount:0,
      serverKeys:[{tenantId,isConfigured:true,signKeyIds:[],hasSealKey:false}],pgAnomalies:[],copySyncs:[]}});
  } else if (resource === "devices") {
    assert.equal(url.searchParams.get("tenantId"),tenantId);
    send(list([{deviceId:"TEST-D1",tenantId,stationId,bikeNo:"007-000123",locationType:"STATION",latitude:37.52,
      longitude:127.04,lockState:"LOCKED",hasSession:false,pendingEventCount:0,ackedSeq:2,
      lastReportAt:stamp,anomalies:[],keyFingerprint:"fixture-fingerprint"}]));
  } else if (resource === "beacons") {
    assert.equal(url.searchParams.get("tenantId"),tenantId);
    send(list([{beaconId:"007-B01",tenantId,stationId,status:"INSTALLED",anomalies:[]}]));
  } else if (resource === "mock-transactions") {
    assert.equal(url.searchParams.get("paymentId"),"P1");
    send({data:{payment:null,cancels:[]}});
  } else {
    assert.equal(resource,"console-actions");
    send(list([{operatorId:"test-operator",actionType:"KEY_LOAD",targetType:"NONE",targetId:null,
      bikeNo:null,detail:null,actedAt:stamp}]));
  }
  return true;
}

function handleAssets(args) {
  if (simulator(args)) return true;
  const {url,req,actor,body,send} = args;
  if (!current || !/^\/api\/(admin|central)\/bike\/bikes(?:\/|$)/.test(url.pathname)) return false;
  const {tenantId,bikeNo} = current;
  assert.equal(req.headers["x-tenant-id"],tenantId);
  assert.equal(req.headers.cookie,undefined);
  const central = !actor.data.tenantId;
  if (!central) assert.equal(actor.data.tenantId,tenantId);
  const prefix = central ? "/api/central/bike/bikes" : "/api/admin/bike/bikes";
  const item = {bikeNo,reasons:[],operationStatus:"ACTIVE",...(!central && {tenantId,bikeType:current.type})};
  if (req.method==="GET") {
    if (url.pathname===prefix) {
      assert.equal(url.searchParams.get("size"),"20");
      const rows = list([item]);
      send(central ? rows : {...rows,counts:{active:1,inspection:0,deviceCheck:0}});
    } else {
      assert.equal(url.pathname,prefix+"/"+bikeNo);
      const binding = {bindingId:id,deviceId:"TEST-D1",keyState:"CURRENT",boundAt:stamp,expiresAt:null};
      send({data:central ? item : {...item,currentBindingId:current.bound ? id : null,
        blockableBindings:current.bound ? [binding] : [],replaceableAt:null}});
    }
  } else if (req.method==="PATCH") {
    assert.ok(!central);
    assert.equal(url.pathname,prefix+"/"+bikeNo);
    assert.deepEqual(body,{bikeType:"전기",expectedBikeType:"STANDARD",changeReason:"종류 정정"});
    current.type="ELECTRIC";
    send({data:{bikeNo,bikeType:current.type,changed:true}});
  } else {
    assert.ok(!central);
    assert.equal(req.method,"POST");
    assert.match(req.headers["idempotency-key"],keyPattern);
    if (url.pathname===prefix) {
      assert.deepEqual(body,{bikeType:"일반"});
      const key = req.headers["idempotency-key"];
      if (!current.key) {
        current.key = key;
        assert.equal(++current.creates,1);
        if (tenantId === "007") {
          send({data:{bikeId:id}},201);
          return true;
        }
      } else assert.equal(key,current.key);
      send({data:{bikeId:id,bikeNo:tenantId+"-000124"}},201);
    } else if (url.pathname===prefix+"/"+bikeNo+"/device-bindings") {
      assert.equal(body.changeKind,"INITIAL");
      assert.equal(body.configured,true);
      assert.equal(body.deviceId,"TEST-D1");
      current.bound=true;
      send({data:{bikeNo,status:"SAVED",previousKeyExpiresAt:null,replaceableAt:null}});
    } else {
      assert.equal(url.pathname,prefix+"/"+bikeNo+"/device-blocks");
      assert.deepEqual(body,{bindingId:id,incidentKind:"LOST"});
      current.bound=false;
      send({data:{...body,incidentAt:stamp}});
    }
  }
  return true;
}

const button = (scope,name) => scope.getByRole("button",{name,exact:true});
async function bikes(page,central,tenantId) {
  const bikeNo = tenantId+"-000123";
  current = {tenantId,bikeNo,type:"STANDARD",bound:false,creates:0};
  await page.goto((central ? "/national" : "/seoul")+"/bicycles");
  if (central) {
    await page.getByLabel("지자체 번호").fill(tenantId);
    await button(page,"조회").click();
    assert.equal(await button(page,"자전거 등록").count(),0);
  }
  await button(page,bikeNo).waitFor();
  assert.equal(await button(page,(tenantId==="007"?"008":"007")+"-000123").count(),0);
  const dialog = page.getByRole("dialog");
  if (!central) {
    await button(page,"자전거 등록").click();
    await button(dialog,"등록").click();
    if (tenantId === "007") {
      await dialog.getByRole("alert").waitFor();
      assert.ok(await dialog.getByLabel("자전거 종류").isDisabled());
      assert.equal(await page.getByText(/자전거를 등록했습니다/).count(),0);
      await button(dialog,"등록 결과 확인").click();
    }
    await page.getByText(/자전거를 등록했습니다/).waitFor();
  }
  await button(page,bikeNo).click();
  await dialog.getByText("대여 이용 상태",{exact:true}).waitFor();
  assert.equal(await dialog.getByText("연동 준비 중",{exact:true}).count(),3);
  if (central) {
    assert.equal(await button(dialog,"종류 변경").count(),0);
    assert.equal(await button(dialog,"단말 연결").count(),0);
    await button(dialog,"닫기").click();
    await page.getByLabel("지자체 번호").fill("008");
    await button(page,bikeNo).waitFor({state:"detached"});
    return;
  }
  await button(dialog,"종류 변경").click();
  await dialog.getByLabel("수정 사유").fill("종류 정정");
  await button(dialog,"저장").click();
  await page.getByRole("cell",{name:"전기",exact:true}).waitFor();
  await button(page,bikeNo).click();
  await button(dialog,"단말 연결").click();
  await dialog.getByLabel("새 단말 번호").fill("TEST-D1");
  await dialog.getByLabel("단말 공개키").fill(Buffer.alloc(32,1).toString("base64"));
  await dialog.getByRole("checkbox").check();
  await button(dialog,"저장").click();
  await page.getByText(/단말 연결을 저장했습니다/).waitFor();
  await button(page,bikeNo).click();
  await button(dialog,"사고 단말 차단").click();
  await dialog.getByLabel("차단 대상").selectOption(id);
  await dialog.getByLabel("사고 구분").selectOption("LOST");
  await dialog.getByRole("checkbox").check();
  await button(dialog,"영구 차단").click();
  await page.getByText(/사고 단말을 차단했습니다/).waitFor();
  assert.equal(current.bound,false);
  assert.equal(current.creates,1);
}

async function simulatorView(page) {
  await page.goto("/platform/simulator");
  await page.getByText("연결된 단말",{exact:true}).waitFor();
  await button(page,"가상 단말").click();
  await page.getByLabel("지자체 번호").fill("007");
  await button(page,"조회").click();
  await page.getByText("단말 상세",{exact:true}).click();
  await page.getByText("TEST-D1",{exact:true}).waitFor();
  await button(page,"가상 비콘").click();
  await page.getByLabel("지자체 번호").fill("007");
  await button(page,"조회").click();
  await page.getByText("007-B01").waitFor();
  await button(page,"모의 거래").click();
  await page.getByLabel("결제 번호").fill("P1");
  await button(page,"조회").click();
  await page.getByText(/모의 거래가 없습니다/).waitFor();
  await button(page,"조작 기록").click();
  await page.getByText("test-operator").waitFor();
}

async function checkAssets({browser,origin,watchPage,errors,workspaceLogin}) {
  for (const [user,role,home,title,width] of [
    ["town","TENANT_MASTER","/seoul","현장 운영",1440],
    ["other","TENANT_GENERAL","/seoul","현장 운영",390],
    ["central","CENTRAL_GENERAL","/national","전국 운영 현황",390],
    ["operator","ROOT","/platform","운영 개요",1440],
    ["operator","ROOT","/platform","운영 개요",390],
  ]) {
    const context=await browser.newContext({baseURL:origin,viewport:{width,height:900}});
    try {
      const page=await watchPage(context,errors);
      page.setDefaultTimeout(7500);
      await page.goto("/login");
      const profile=await workspaceLogin(page,origin,user,role,home,title);
      await page.waitForLoadState("networkidle");
      assert.equal(await page.locator('nav a[href="/platform/simulator"]').count(),role==="ROOT"?1:0);
      if (role==="ROOT") await simulatorView(page);
      else await bikes(page,home==="/national",profile.tenantId??"007");
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.doesNotMatch(await page.content(),/mock-access-|mock-refresh-|gateway\.central/);
      console.log("PASS",role==="ROOT"?"simulator / five read-only lookups":home==="/seoul"?"bike / create, type, device bind and block":"bike / central region read-only and tenant reset",role,width);
    } finally {
      await context.close();
      current=undefined;
    }
  }
}
module.exports = { handleAssets, checkAssets };
