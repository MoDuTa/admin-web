/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const field = "/api/admin/field-ops";
const centers = "/api/admin/bike/maintenance-centers";
const id = n => "0193d4e7-1da0-7fa4-a501-f4c7b16320" + n;
const empty = {departureTimes:[],isConfigured:false,updatedBy:null,updatedAt:null};
const list = rows => ({data:rows,page:{nextCursor:null,size:rows.length}});
let state;

function handleField({req,url,body,send,actor}) {
  const path = url.pathname;
  const method = req.method;
  if (!state || actor?.name !== state.user) {
    if (method === "GET" && path === field+"/centers") send(list([]));
    else if (method === "GET" && path === field+"/departure-times") send({data:empty});
    else return false;
    return true;
  }
  const s = state;
  const stationId = s.tenantId + "-" + id(12);
  if (!path.startsWith(field+"/") && !path.startsWith(centers) && path !== "/api/admin/station/stations/"+stationId) return false;
  assert.equal(req.headers["x-tenant-id"],s.tenantId);
  assert.equal(req.headers.cookie,undefined);
  const detail = { ...s.first, regions:s.regions, drivers:[], stations:[{stationId,status:"OPERATING",isTransferPending:false}] };
  const summary = { ...s.first, regionCount:s.regions.length,stationCount:1,normalLoad:3,brokenLoad:2,
    workingDriverCount:1,driverCount:2,loadCapacity:30 };
  const area = {districtName:"도심구",districtCode:"99999",adminDongName:"물빛동",adminDongCode:"1111122222",
    isActive:true,assignedCenterId:s.regions.length ? id(10) : null,assignedLevel:s.regions[0]?.regionLevel ?? null};
  if (path === centers && method === "GET") {
    assert.equal(url.searchParams.get("size"),"10");
    send(list(s.created ? [s.first,s.created] : [s.first]));
  } else if (path === centers && method === "POST") {
    assert.match(req.headers["idempotency-key"],/^[a-f0-9]{8}-[a-f0-9]{4}-7/);
    assert.deepEqual(body,{centerName:"남천센터",address:"남천로 7",latitude:36.1,longitude:127.7});
    assert.equal(++s.creates,1);
    s.created = {...body,tenantId:s.tenantId,centerId:id(13),centerVersion:1,useStatus:"ENABLED"};
    send({data:s.created},201);
  } else if (path === centers+"/"+id(13) && method === "PATCH") {
    assert.deepEqual(body,{address:"남천로 9",changeReason:"도로명 변경",expectedCenterVersion:1});
    s.created = {...s.created,address:body.address,centerVersion:2};
    send({data:s.created});
  } else if (path === field+"/centers" && method === "GET") {
    if (s.patches) s.refreshed.add("centers");
    send(list([summary]));
  } else if (path === field+"/centers/"+id(10) && method === "GET") {
    if (s.probe) s.lookups.push("target");
    send({data:s.probe==="disabled" ? {...detail,useStatus:"DISABLED"} : detail});
  } else if (path === field+"/admin-areas" && method === "GET") {
    assert.equal(url.searchParams.get("isActive"),"true");
    send(list([s.invalidArea ? {...area,isActive:null} : area]));
  } else if (path === "/api/admin/station/stations/"+stationId && method === "GET") {
    const now = new Date().toISOString();
    send({data:{...area,stationId,stationName:"물빛역",latitude:36.21,longitude:127.1,address:"물빛로 1",
      status:"OPERATING",stationVersion:1,rackCount:12,operatingHours:null,closedDays:null,
      inventory:{status:"CURRENT",availableCount:3,stockChangedAt:now,appliedAt:now}}});
  } else if (path === field+"/centers/"+id(10)+"/regions" && method === "PUT") {
    assert.deepEqual(body,{regions:[{regionLevel:"DONG",regionCode:area.adminDongCode}]});
    s.regions = [{...body.regions[0],districtCode:area.districtCode}];
    send({data:{centerId:id(10),regions:s.regions,stationCount:1,transferPendingStationIds:[],releasedVisitCount:0}});
  } else if (path === field+"/drivers" && method === "GET") {
    const row = {driverId:id(11),centerId:s.driver,driverName:"배달 기사",isWorking:false,accountStatus:"ACTIVE",
      lockStatus:"NORMAL",normalLoad:0,brokenLoad:0,extraCapacity:15};
    const size = Number(url.searchParams.get("size"));
    if (size===10) {
      if (s.patches) s.refreshed.add("drivers");
      send({data:[row],page:{nextCursor:null,size}});
    } else {
      assert.equal(size,50);
      const cursor = url.searchParams.get("cursor");
      assert.deepEqual([...url.searchParams.keys()].sort(),cursor ? ["cursor","size"] : ["size"]);
      s.lookups.push(cursor ?? "first");
      if (s.probe==="unavailable") send({code:"GWY_UPSTREAM_UNAVAILABLE"},503);
      else if (s.probe==="missing") send({data:[],page:{nextCursor:null,size}});
      else if (s.probe==="ok" && !cursor)
        send({data:[{...row,driverId:id(10)}],page:{size,nextCursor:"another+/="}});
      else {
        if (s.probe==="ok") assert.equal(cursor,"another+/=");
        if (s.probe==="working") row.isWorking=true;
        if (s.probe==="loaded") Object.assign(row,{brokenLoad:1,extraCapacity:14});
        send({data:[row],page:{nextCursor:null,size}});
      }
    }
  } else if (path === field+"/drivers/"+id(11)+"/center" && method === "PATCH") {
    assert.equal(s.probe,"ok");
    assert.equal(++s.patches,1);
    assert.deepEqual(s.lookups,["target","first","another+/="]);
    assert.deepEqual(body,{centerId:id(10)});
    s.driver = body.centerId;
    send({data:{driverId:id(11),centerId:s.driver}});
  } else if (path === field+"/departure-times" && method === "GET") {
    send({data:s.times});
  } else if (path === field+"/departure-times" && method === "PUT") {
    assert.deepEqual(body,{departureTimes:["06:00","16:30"]});
    s.times = {...body,isConfigured:true,updatedAt:new Date().toISOString(),updatedBy:id(16)};
    send({data:s.times});
  } else return false;
  return true;
}

const button = (scope,name) => scope.getByRole("button",{name,exact:true});
async function checkField({browser,origin,errors,watchPage,workspaceLogin}) {
  for (const [width,user,role,tenantId] of [[1440,"town","TENANT_MASTER","007"],[390,"other","TENANT_GENERAL","008"]]) {
    const context = await browser.newContext({baseURL:origin,viewport:{width,height:850}});
    state = {tenantId,user,creates:0,times:empty,regions:[],driver:null,patches:0,refreshed:new Set(),first:{centerId:id(10),tenantId,
      centerName:tenantId === "007" ? "한강센터" : "갑천센터",address:"하천로 1",latitude:36,longitude:127,
      useStatus:"ENABLED",centerVersion:1}};
    try {
      const page = await watchPage(context,errors,(path,status)=>
        state?.probe==="unavailable" && path==="/internal/admin/run" && status===503);
      page.on("dialog",dialog=>dialog.accept());
      await page.goto("/login");
      await workspaceLogin(page,origin,user,role,"/seoul","현장 운영");
      await button(page,state.first.centerName).waitFor();
      await page.locator("dl.page-totals").getByText("3대",{exact:true}).waitFor();
      assert.equal(await button(page,tenantId === "007" ? "갑천센터" : "한강센터").count(),0);
      await page.goto("/seoul/centers");
      const master = page.getByRole("region",{name:"정비센터 관리"});
      const summary = page.getByRole("region",{name:"센터별 관할 현황"});
      const dialog = page.getByRole("dialog");
      await button(master,"정비센터 등록").click();
      await dialog.getByLabel("센터명").fill("남천센터");
      await dialog.getByLabel("주소").fill("남천로 7");
      await dialog.getByLabel("위도").fill("36.1");
      await dialog.getByLabel("경도").fill("127.7");
      await button(dialog,"입력 확인").click();
      await button(dialog,"등록 확정").click();
      await button(master.getByRole("row").filter({hasText:"남천센터"}),"수정").click();
      await dialog.getByLabel("주소").fill("남천로 9");
      await dialog.getByLabel("변경 사유").fill("도로명 변경");
      await button(dialog,"입력 확인").click();
      await button(dialog,"수정 확정").click();
      await master.getByText("남천로 9",{exact:true}).waitFor();
      await button(summary,state.first.centerName).click();
      await dialog.locator("summary").click();
      await dialog.getByText(/물빛역/).waitFor();
      await dialog.getByLabel("도심구 물빛동").check();
      await button(dialog,"담당 권역 저장").click();
      await page.getByText(/권역을 변경했습니다/).waitFor();
      state.invalidArea = true;
      await button(summary,state.first.centerName).click();
      await dialog.getByText(/권역 전체를 확인할 수 없습니다/).waitFor();
      assert.equal(await button(dialog,"담당 권역 저장").count(),0);
      state.invalidArea = false;
      await button(dialog,"권역 다시 조회").click();
      await dialog.getByLabel("도심구 물빛동").waitFor();
      assert.equal(await dialog.getByLabel("도심구 물빛동").isChecked(),true);
      await button(dialog,"닫기").click();
      const drivers=page.getByRole("region",{name:"기사 소속 관리"});
      const openMove=async probe=>{
        await button(drivers,"소속 변경").click();
        await dialog.getByLabel("새 소속 센터").selectOption(id(10));
        state.probe=probe;
        state.lookups=[];
      };
      for (const probe of ["changed","working","loaded","disabled","missing","unavailable"]) {
        await openMove(probe);
        if (probe==="changed") state.driver=id(13);
        await button(dialog,"소속 저장").click();
        await dialog.getByRole("alert").filter({hasText:"새로고침"}).waitFor();
        if (probe==="unavailable") await page.waitForLoadState("networkidle");
        assert.equal(await button(dialog,"소속 저장").isDisabled(),true);
        assert.equal(state.patches,0);
        assert.deepEqual(state.lookups,probe==="disabled" ? ["target"] : ["target","first"]);
        await button(dialog,"닫기").click();
        state.probe=undefined;
        state.driver=null;
        await button(drivers,"새로고침").click();
        await drivers.getByRole("cell",{name:"미배정",exact:true}).waitFor();
      }
      console.log("PASS driver preflight / concurrent transfer, work, load, disabled center, missing and unavailable / no PATCH /",width);
      await openMove("ok");
      await button(dialog,"소속 저장").evaluate(b=>{ b.click(); b.click(); });
      await page.getByText(/기사의 소속 센터를 저장했습니다/).waitFor();
      await drivers.getByRole("cell",{name:state.first.centerName,exact:true}).waitFor();
      await button(summary,state.first.centerName).waitFor();
      assert.equal(state.patches,1);
      assert.deepEqual(state.refreshed,new Set(["drivers","centers"]));
      await page.goto("/seoul/redistribution");
      await button(page,"출발 시간 설정").click();
      await dialog.getByLabel("출발 시간 1",{exact:true}).fill("16:30");
      await button(dialog,"시간 추가").click();
      await dialog.getByLabel("출발 시간 2",{exact:true}).fill("06:00");
      await button(dialog,"출발 시간 저장").click();
      await page.getByText("출발 시간을 저장했습니다.").waitFor();
      await page.getByText("06:00",{exact:true}).waitFor();
      assert.equal(await page.getByText("연동 준비 중",{exact:true}).count() >= 4,true);
      assert.equal(state.creates,1);
      assert.equal(state.regions.length,1);
      assert.equal(state.driver,id(10));
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
      console.log("PASS field / dashboard, center create and update, regions, station lookup, assignment, departures /",tenantId,width);
    } finally {
      await context.close();
      state = undefined;
    }
  }
}

module.exports = { handleField, checkField };
