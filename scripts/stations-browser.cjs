/* eslint-disable @typescript-eslint/no-require-imports */
// Real Chrome and Next handlers. All Station responses below are loopback fixtures.
const assert = require("node:assert/strict");
const base = "/api/admin/station";
const id = n => "019adc55-9131-7542-8901-" + String(n).padStart(12,"0");
const inspectionId = id(20);
const stamp = "2026-12-28T03:00:00Z";
const cursor = "opaque/cursor+a==";
const issue = { inspectionId, status:"OPEN", inspectionDate:"2026-12-28",issueType:"UNVERIFIED",
  caseCount:2,evidenceSummary:"비콘 확인 불가 2건",receivedAt:stamp };
let state;
function fixture(tenantId, name, lat, index) {
  const inventory = {status:"CURRENT",stockChangedAt:stamp,appliedAt:stamp,availableCount:index===1 ? 24 : 0};
  return {stationId:tenantId+"-"+id(index),stationName:name,latitude:lat,longitude:126.9+index/20,
    inventory,status:"OPERATING",stationVersion:1,address:name+" 광장",rackCount:20,
    operatingHours:null,closedDays:null,districtCode:"11110",adminDongCode:"1111051500"};
}
function item({stationId,stationName,latitude,longitude,status,inventory}) {
  return {stationId,stationName,latitude,longitude,status,inventory};
}
function handleStations({req,url,body,send,actor}) {
  if (!state && actor.name === "general" && req.method === "GET" && url.pathname === base+"/stations") {
    assert.equal(req.headers["x-tenant-id"],actor.data.tenantId);
    send({data:[],page:{size:10,nextCursor:null}});
    return true;
  }
  if (!state || !url.pathname.startsWith(base+"/")) return false;
  const s=state;
  assert.equal(req.headers.cookie,undefined);
  assert.equal(actor.data.tenantId,s.tenant);
  assert.equal(req.headers["x-tenant-id"],s.tenant);
  const path=url.pathname.slice(base.length);
  const q=url.searchParams;
  const size=Number(q.get("size"));
  const page=(data,nextCursor=null)=>send({data,page:{size,nextCursor}});
  if (path==="/stations" && req.method==="GET") {
    const rows=[s.first,s.next,...s.extra].map(item);
    if (size===100) {
      assert.equal(q.has("status"),false);
      if (q.has("cursor")) {
        assert.equal(q.get("cursor"),cursor);
        s.follow++;
        if (s.partial) { s.partial=false; send({code:"GWY_UPSTREAM_UNAVAILABLE"},503); }
        else page(rows); // Repeat the boundary station to exercise deduplication.
      } else page([rows[0]],cursor);
    } else {
      assert.equal(size,10);
      if (q.has("status")) page(rows.filter(row=>row.status===q.get("status")));
      else if (q.has("cursor")) { assert.equal(q.get("cursor"),cursor); page(rows.slice(1)); }
      else page([rows[0]],cursor);
    }
  } else if (path==="/stations" && req.method==="POST") {
    const key=req.headers["idempotency-key"];
    assert.match(key,/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    if (!s.key) {
      s.key=key;
      s.registration=body;
      assert.equal(body.stationName,"신규 광장");
      assert.equal(body.rackCount,12);
      s.extra.push({...body,stationId:s.tenant+"-"+id(3),stationVersion:1,status:"WAIT_INSTALL",
        inventory:{status:"INITIAL",stockChangedAt:null,appliedAt:stamp,availableCount:0}});
      send({data:{}},201);
    } else {
      assert.equal(key,s.key);
      assert.deepEqual(body,s.registration);
      send({data:{stationId:s.extra[0].stationId,status:"WAIT_INSTALL",stationVersion:1}},201);
    }
  } else if (path==="/stations/"+s.first.stationId && req.method==="PATCH") {
    assert.equal(body.expectedStationVersion,s.first.stationVersion);
    assert.equal(body.reason,"현장 점검");
    if (s.conflict) {
      s.conflict=false;
      s.first.stationVersion++;
      send({code:"STN_VERSION_CONFLICT"},409);
    } else {
      if (body.stationName) s.first.stationName=body.stationName;
      else { assert.equal(body.status,"PAUSED"); s.first.status=body.status; }
      s.first.stationVersion++;
      send({data:s.first});
    }
  } else if (path==="/stations/"+s.first.stationId+"/beacon-installations" || path==="/beacon-installations") {
    const installation={...item(s.first),beacons:[{beaconId:s.tenant+"-SITE",installedAt:stamp}],
      openInspections:s.closed?[]:[issue]};
    if (path==="/beacon-installations") {
      assert.equal(size,100);
      page([installation,{...item(s.next),beacons:[],openInspections:[]}]);
    } else {
      const selectedInspection=q.has("inspectionId")?{inspectionId,status:"OPEN",resolution:null,closedAt:null}:null;
      if (selectedInspection) assert.equal(q.get("inspectionId"),inspectionId);
      send({data:{...installation,selectedInspection}});
    }
  } else if (path==="/inspections/"+inspectionId+"/closures") {
    assert.equal(req.method,"POST");
    assert.deepEqual(body,{resolution:"NO_ISSUE",memo:"정상 동작"});
    assert.equal(s.closed,false);
    s.closed=true;
    send({data:{inspectionId,resolution:"NO_ISSUE",closedAt:stamp,status:"CLOSED"}});
  } else {
    assert.equal(req.method,"GET");
    const row=[s.first,s.next,...s.extra].find(r=>path==="/stations/"+r.stationId);
    assert.ok(row,"Unexpected admin station route "+path);
    send({data:row});
  }
  return true;
}

const button=(scope,name)=>scope.getByRole("button",{name,exact:true});
const click=(scope,name)=>button(scope,name).click();
const layout=async page=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));

async function checkStations({browser,origin,watchPage,workspaceLogin,errors}) {
  for (const [width,user,role,tenant,region] of [
    [1440,"town","TENANT_MASTER","007","서울"],[390,"other","TENANT_GENERAL","008","대전"],
  ]) {
    const context=await browser.newContext({baseURL:origin,viewport:{width,height:900}});
    try {
      const page=await watchPage(context,errors,(path,status)=>path==="/internal/admin/run" &&
        ((status===503 && state?.follow===1) || (status===409 && state?.first.stationVersion===2)));
      await page.goto("/login");
      const profile=await workspaceLogin(page,origin,user,role,"/seoul","현장 운영");
      assert.equal(profile.tenantId,tenant);
      const first=region+" 북문", second=region+" 남문", changed=region+" 정문";
      state={tenant,first:fixture(tenant,first,37.6,1),next:fixture(tenant,second,37.5,2),
        extra:[],follow:0,partial:true,conflict:true,closed:false};
      await page.waitForLoadState("networkidle");
      await page.goto("/seoul/stations");
      const table=page.locator(".live table");
      const dialog=page.getByRole("dialog");
      await button(table,first).waitFor();
      await click(page,"다음");
      await button(table,second).waitFor();
      await click(page,"이전");
      await button(table,first).waitFor();
      await click(page,"대여소 등록");
      await layout(page);
      assert.equal(await page.evaluate(()=>document.body.style.overflow),"hidden");
      for (const [key,value] of Object.entries({stationName:"신규 광장",address:"광장로 1",latitude:"37.55",
        longitude:"126.975",districtCode:"11110",adminDongCode:"1111051500",rackCount:"12"}))
        await dialog.locator('[name="'+key+'"]').fill(value);
      await click(dialog,"등록");
      await click(dialog,"동일 요청으로 다시 시도");
      await page.getByText(/대여소를 등록했습니다/).waitFor();
      assert.equal(state.extra.length,1);
      await button(table,first).waitFor();
      assert.equal(await page.evaluate(()=>document.activeElement.textContent),"대여소 등록");
      await click(table,first);
      await button(dialog,"정보 수정").waitFor();
      assert.equal(await button(dialog,"긴급 중지").count(),user==="town"?1:0);
      for (let attempt=0;attempt<2;attempt++) {
        await click(dialog,"정보 수정");
        await dialog.getByLabel("대여소 이름").fill(changed);
        await dialog.getByLabel("변경 사유").fill("현장 점검");
        await click(dialog,"변경 저장");
        if (!attempt) await click(dialog,"최신 상세 확인");
      }
      await click(table,changed);
      await click(dialog,"일시 중지");
      await dialog.getByLabel("변경 사유").fill("현장 점검");
      await click(dialog,"일시 중지 확인");
      await table.getByText("일시 중지",{exact:true}).waitFor();
      await page.getByRole("combobox",{name:"운영 상태",exact:true}).selectOption("PAUSED");
      await click(page,"조회");
      await button(table,changed).waitFor();
      await click(page,"초기화");
      await button(table,changed).waitFor();

      await page.goto("/seoul/inventory");
      await page.getByText(/전체 목록을 불러오지 못했습니다/).waitFor();
      await page.getByText("24대 · 거치대 20개",{exact:true}).waitFor();
      await click(page,"다시 시도");
      await button(table,second).waitFor();
      assert.equal(state.follow,2);
      assert.equal(await table.locator("tbody tr").count(),3);
      await page.getByText("24대 · 거치대 20개",{exact:true}).waitFor();
      const map=page.getByRole("group",{name:"대여소 좌표 지도"});
      await click(map,second+" · 0대");
      await page.getByText("0대 · 거치대 20개",{exact:true}).waitFor();
      assert.equal(await button(table,second).getAttribute("aria-pressed"),"true");
      await click(table,changed);
      await page.getByText("24대 · 거치대 20개",{exact:true}).waitFor();
      assert.equal(await button(map,changed+" · 24대").getAttribute("aria-pressed"),"true");
      await click(page,"대여소 상세");
      await button(dialog,"정보 수정").waitFor();
      await page.keyboard.press("Escape");
      await dialog.waitFor({state:"hidden"});
      await page.getByLabel("대여소명·번호").fill(state.next.stationId);
      await click(page,"조회");
      await page.getByText("0대 · 거치대 20개",{exact:true}).waitFor();
      assert.equal(await table.locator("tbody tr").count(),1);
      assert.doesNotMatch(await page.locator(".live").innerText(),region==="서울"?/대전 북문/:/서울 북문/);
      await layout(page);
      console.log("PASS station / "+width+"px / "+tenant+" / create, replay, version conflict, edit, status, partial map, cursor, selection");

      await page.goto("/seoul/beacons");
      await button(table,second).waitFor();
      await page.getByLabel("설치 상태").selectOption("installed");
      await page.getByLabel("점검 상태").selectOption("open");
      await click(page,"조회");
      assert.equal(await table.locator("tbody tr").count(),1);
      await click(table,changed);
      await click(dialog,"대여소 상세");
      await button(dialog,"정보 수정").waitFor();
      await click(dialog,"닫기");
      await click(table,changed);
      await click(dialog,"점검 결과 입력");
      await dialog.getByRole("combobox",{name:"점검 결과",exact:true}).selectOption("NO_ISSUE");
      await dialog.getByLabel("처리 메모").fill("정상 동작");
      await click(dialog,"점검 종료");
      await page.getByText("비콘 점검을 종료했습니다.").waitFor();
      await page.getByText("조건에 맞는 대여소가 없습니다.").waitFor();
      await click(page,"초기화");
      await button(table,changed).waitFor();
      assert.equal(state.closed,true);
      await layout(page);
      console.log("PASS beacon / "+width+"px / installation and open inspection filters, station detail, closure and refresh");
    } finally { await context.close(); state=undefined; }
  }
}

module.exports={handleStations,checkStations};
