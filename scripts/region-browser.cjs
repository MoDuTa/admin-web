/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const button = (page,name) => page.getByRole("button",{name,exact:true});
let scenario;

function handleRegion({req,url,send,actor}) {
  if (!scenario || !actor || actor.name !== scenario.user) return false;
  const tenantId=req.headers["x-tenant-id"];
  const path=url.pathname;
  if (path==="/api/central/report/unprocessed-summary") {
    assert.equal(req.method,"GET");
    assert.equal(actor.data.roleCode,"CENTRAL_MASTER");
    scenario.summaries.push(tenantId);
    if (tenantId==="003") send({code:"GWY_TENANT_NOT_FOUND"},404);
    else if (tenantId==="001" && scenario.summaries.length>1) send({code:"GWY_TENANT_REMOVED"},410);
    else send({data:{tenantId,receivedCount:tenantId==="001"?15:4,inProgressCount:1,
      longPendingCount:0,countedAt:new Date().toISOString()}});
    return true;
  }
  if (path==="/api/admin/bike/bikes") {
    assert.equal(tenantId,actor.data.tenantId);
    if (req.method==="GET") send({data:[],page:{size:20,nextCursor:null},counts:{active:0,inspection:0,deviceCheck:0}});
    else {
      assert.equal(req.method,"POST");
      assert.equal(++scenario.writes,1);
      send({code:"GWY_TENANT_REMOVED"},410);
    }
    return true;
  }
  if (path==="/api/admin/station/stations") {
    assert.equal(tenantId,actor.data.tenantId);
    assert.equal(req.method,"GET");
    assert.equal(url.searchParams.get("size"),"100");
    assert.equal(url.searchParams.has("status"),false);
    scenario.cursors.push(url.searchParams.get("cursor"));
    if (scenario.cursors.length===1) send({data:[],page:{size:100,nextCursor:"more"}});
    else send({code:"GWY_TENANT_REMOVED"},410);
    return true;
  }
  return false;
}

async function checkRegion({browser,origin,watchPage,workspaceLogin,errors}) {
  for (const [user,width] of [["master",1440],["town",390]]) {
    const context=await browser.newContext({baseURL:origin,viewport:{width,height:860}});
    scenario={user,summaries:[],writes:0,cursors:[]};
    let expected;
    try {
      const page=await watchPage(context,errors,(path,status)=>path==="/internal/admin/run" && expected===status);
      const fault=async(status,action,pattern)=>{
        expected=status;
        const [response]=await Promise.all([page.waitForResponse(r=>r.url()===origin+"/internal/admin/run" &&
          r.status()===status),action()]);
        assert.match(response.headers()["cache-control"],/no-store/);
        await page.getByRole("alert").filter({hasText:pattern}).waitFor();
        await page.waitForLoadState("networkidle");
        expected=undefined;
        assert.ok((await context.cookies()).some(c=>c.name.startsWith("moduta-admin-s-")));
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      };
      await page.goto("/login");
      if (user==="master") {
        await workspaceLogin(page,origin,user,"CENTRAL_MASTER","/national","전국 운영 현황");
        await page.goto("/national/reports");
        const choose=async id=>{
          await page.getByLabel("지자체 번호").fill(id);
          await button(page,"현황 조회").click();
        };
        await choose("001");
        await page.getByText("15건",{exact:true}).waitFor();
        await fault(410,()=>button(page,"집계 새로고침").click(),/다른 지자체를 선택/);
        assert.equal(await page.getByText("15건",{exact:true}).count(),0);
        assert.equal(await button(page,"운영 종료 지자체 신고 조회").count(),0);
        await button(page,"현황 조회").click();
        await fault(404,()=>choose("003"),/지자체를 찾을 수 없습니다/);
        await choose("002");
        await page.getByText("4건",{exact:true}).waitFor();
        await button(page,"운영 종료 지자체 신고 조회").waitFor();
        // Next keeps its route announcer mounted even when no business error exists.
        assert.equal(await page.getByRole("alert").and(page.locator(":not(#__next-route-announcer__)")).count(),0);
        assert.doesNotMatch(await page.locator(".live").innerText(),/업무를 이용할 수 없습니다|지자체를 찾을 수 없습니다/);
        assert.deepEqual(scenario.summaries,["001","001","003","002"]);
        await page.goto("/national/accounts");
        await button(page,"central.staff").waitFor();
        console.log("PASS regional reports / 410 removes results and stops repeat / 404 / switch tenant / central accounts 1440");
      } else {
        await workspaceLogin(page,origin,user,"TENANT_MASTER","/seoul","현장 운영");
        await fault(410,()=>page.goto("/seoul/inventory"),/소속 지자체의 운영 상태/);
        assert.deepEqual(scenario.cursors,[null,"more"]);
        assert.equal(await page.locator(".live table").count(),0);
        assert.equal(await button(page,"다시 시도").count(),0);
        console.log("PASS full map / region blocked between cursors / no further requests 390");
        await page.goto("/seoul/bicycles");
        await page.getByText("조건에 맞는 자전거가 없습니다.").waitFor();
        await button(page,"자전거 등록").click();
        await fault(410,()=>button(page.getByRole("dialog"),"등록").click(),/변경 결과를 확인할 수 없습니다/);
        assert.equal(await page.getByRole("dialog").count(),0);
        assert.equal(await button(page,"자전거 등록").count(),0);
        assert.equal(await page.evaluate(()=>document.body.style.overflow),"");
        assert.equal(scenario.writes,1);
        assert.doesNotMatch(await page.locator(".live").innerText(),/다른 지자체를 선택|등록했습니다/);
        console.log("PASS blocked write / no false success, repeat or login redirect 390");
      }
    } finally {
      await context.close();
      scenario=undefined;
    }
  }
}

module.exports={handleRegion,checkRegion};
