/* eslint-disable @typescript-eslint/no-require-imports */
// Local Gateway contract fixtures. Never point simulator tests at a deployed service.
const assert = require("node:assert/strict");
const id = "019adc55-9131-7542-8901-000000000011";
const previousId = "019adc55-9131-7542-8901-000000000012";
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
      current.lists++;
      const rows = list(current.other ? [item,{...item,bikeNo:current.other}] : [item]);
      send(central ? rows : {...rows,counts:{active:rows.data.length,inspection:0,deviceCheck:0}});
    } else if (current.other && url.pathname===prefix+"/"+current.other) {
      send({data:{...item,bikeNo:current.other,currentBindingId:null,blockableBindings:[],replaceableAt:null}});
    } else {
      assert.equal(url.pathname,prefix+"/"+bikeNo);
      current.details++;
      const binding = {bindingId:id,deviceId:"TEST-D1",keyState:"CURRENT",boundAt:stamp,expiresAt:null};
      const stale = current.afterBlock;
      current.afterBlock=false;
      if (stale && tenantId==="007") {
        send({code:"GWY_UPSTREAM_UNAVAILABLE"},503);
        return true;
      }
      const bound = stale || current.bound;
      const previous = {bindingId:previousId,deviceId:"TEST-D0",keyState:bound?"PREVIOUS":"HELD",
        boundAt:"2026-12-28T20:00:00Z",expiresAt:"2026-12-30T01:00:00Z"};
      send({data:central ? item : {...item,currentBindingId:bound ? id : null,
        blockableBindings:[...(bound?[binding]:[]),...(current.previous?[previous]:[])],replaceableAt:null}});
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
      current.previous=true;
      send({data:{bikeNo,status:"SAVED",previousKeyExpiresAt:null,replaceableAt:null}});
    } else {
      assert.equal(url.pathname,prefix+"/"+bikeNo+"/device-blocks");
      const key = req.headers["idempotency-key"];
      current.blocks.push(key);
      if (current.blocks.length<=2) {
        assert.deepEqual(body,{bindingId:id,incidentKind:"LOST"});
        current.bound=false;
        if (current.blocks.length===1) {
          // Bike saved the block, but the first reply was lost or incomplete.
          if (tenantId==="007") send({code:"GWY_UPSTREAM_TIMEOUT"},504);
          else send({data:{...body,incidentAt:null}});
          return true;
        }
        assert.equal(key,current.blocks[0]);
        current.afterBlock=true;
      } else {
        assert.equal(current.blocks.length,3);
        assert.notEqual(key,current.blocks[0]);
        assert.deepEqual(body,{bindingId:previousId,incidentKind:"STOLEN"});
        current.previous=false;
        current.other=tenantId+"-000125";
      }
      send({data:{...body,incidentAt:stamp}});
    }
  }
  return true;
}

const button = (scope,name) => scope.getByRole("button",{name,exact:true});
async function bikes(page,central,tenantId) {
  const bikeNo = tenantId+"-000123";
  current = {tenantId,bikeNo,type:"STANDARD",bound:false,creates:0,lists:0,details:0,blocks:[]};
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
  const {lists,details}=current;
  await button(dialog,"영구 차단").evaluate(b=>{ b.click(); b.click(); });
  await dialog.getByText(/차단 결과가 확인되지 않았습니다/).waitFor();
  assert.equal(current.blocks.length,1);
  assert.ok(await dialog.getByLabel("차단 대상").isDisabled());
  assert.ok(await dialog.getByLabel("사고 구분").isDisabled());
  assert.ok(await button(dialog,"종류 변경").isDisabled());
  assert.equal(await dialog.getByText(/사고 단말을 차단했습니다/).count(),0);
  await button(dialog,"차단 결과 확인").click();
  await page.getByText(/사고 단말을 차단했습니다/).waitFor();
  assert.equal(current.bound,false);
  assert.equal(current.creates,1);
  const retry=button(dialog,tenantId==="007"?"다시 시도":"다시 조회");
  await retry.waitFor();
  assert.equal(current.blocks.length,2);
  assert.equal(current.details,details+1);
  assert.equal(await button(dialog,"영구 차단").count(),0);
  await retry.click();
  await dialog.getByText("미연결",{exact:true}).waitFor();
  await dialog.getByText(/재사용 보류 · TEST-D0/).waitFor();
  await dialog.getByText(/사고 단말을 차단했습니다/).waitFor();
  await page.waitForLoadState("networkidle");
  assert.equal(current.blocks.length,2);
  assert.equal(current.details,details+2);
  assert.equal(current.lists,lists+1);
  assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth));
  console.log("PASS bike block / locked input, same key, refresh list and retry detail / "+tenantId);

  // Delay consumption of the next detail after HTTP completes, so an aborted read
  // cannot mask an unexpected network error in the browser harness.
  await page.evaluate(()=>{
    const original=window.fetch;
    window.fetch=async (...args)=>{
      const response=await original(...args);
      if (args[0]==="/internal/admin/run" && JSON.parse(args[1].body).command==="bikeDetail") {
        window.fetch=original;
        const body=await response.arrayBuffer();
        await new Promise(resolve=>{window.releaseFirstBike=resolve;});
        return new Response(body,{status:response.status,headers:response.headers});
      }
      return response;
    };
  });
  await button(dialog,"사고 단말 차단").click();
  await dialog.getByLabel("차단 대상").selectOption(previousId);
  await dialog.getByLabel("사고 구분").selectOption("STOLEN");
  await dialog.getByRole("checkbox").check();
  await button(dialog,"영구 차단").click();
  await dialog.getByText(/대상은 TEST-D0/).waitFor();
  await page.waitForFunction(()=>typeof window.releaseFirstBike==="function");
  await button(dialog,"닫기").click();
  await button(page,current.other).click();
  await dialog.getByRole("heading",{name:current.other+" 상세"}).waitFor();
  await page.evaluate(()=>window.releaseFirstBike());
  await page.waitForLoadState("networkidle");
  assert.equal(await dialog.getByRole("heading",{name:current.other+" 상세"}).count(),1);
  assert.doesNotMatch(await dialog.innerText(),/TEST-D0|사고 단말을 차단했습니다/);
  assert.equal(current.blocks.length,3);
  await button(dialog,"닫기").click();
  await button(page,bikeNo).click();
  await dialog.getByText("미연결",{exact:true}).waitFor();
  assert.equal(await button(dialog,"사고 단말 차단").count(),0);
  await button(dialog,"닫기").click();
  console.log("PASS bike block / distinct held device key, late response isolated / "+tenantId);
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
      const page=await watchPage(context,errors,(path,status)=>path==="/internal/admin/run" &&
        current?.tenantId==="007" && ((current.blocks.length===1 && status===504) || (current.blocks.length===2 && status===503)));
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
