/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const root = "/api/admin/bike/maintenance-centers";
const button = (scope,name) => scope.getByRole("button",{name,exact:true});
const id = n => "0193d4e7-1da0-7fa4-a501-f4c7b163209" + n;
let state;

function handleCenters({req,url,actor,body,send}) {
  if (!state || actor?.name !== state.user) return false;
  const { row, tenantId } = state;
  if (url.pathname === "/api/admin/field-ops/drivers" && req.method === "GET") {
    send({data:[],page:{size:10,nextCursor:null}});
    return true;
  }
  if (!url.pathname.startsWith(root)) return false;
  assert.equal(req.headers["x-tenant-id"],tenantId);
  if (req.method === "GET") {
    assert.equal(url.pathname,root);
    state.reads++;
    const invalid = [{useStatus:undefined},{useStatus:"INVALID"},{centerVersion:undefined},
      {centerId:undefined},{centerName:undefined},{latitude:null}];
    const rows = invalid.map((patch,i)=>({...row,centerId:id(i),centerName:"복구센터"+i,
      ...(state.recovered ? {} : patch)}));
    send({data:[...rows,row],page:{size:10,nextCursor:null}});
  } else {
    assert.equal(req.method,"PATCH");
    assert.equal(url.pathname,root+"/"+row.centerId);
    assert.deepEqual(body,{expectedCenterVersion:1,changeReason:"주소 정정",address:"바다로 7"});
    assert.equal(++state.writes,1);
    state.row = {...row,address:body.address,centerVersion:2};
    send({data:state.row});
  }
  return true;
}

async function checkCenters({browser,origin,errors,watchPage,workspaceLogin}) {
  for (const [width,user,role,tenantId] of [[1440,"town","TENANT_MASTER","007"],[390,"other","TENANT_GENERAL","008"]]) {
    const context = await browser.newContext({baseURL:origin,viewport:{width,height:850}});
    state = {user,tenantId,reads:0,writes:0,recovered:false,row:{centerId:id(9),tenantId,centerVersion:1,
      centerName:"서해센터",address:"바다로 5",latitude:36,longitude:127,useStatus:"DISABLED"}};
    try {
      const page = await watchPage(context,errors);
      await page.goto("/login");
      await workspaceLogin(page,origin,user,role,"/seoul","현장 운영");
      await page.goto("/seoul/centers");
      const panel = page.getByRole("region",{name:"정비센터 관리"});
      const dialog = page.getByRole("dialog");
      const good = panel.getByRole("row").filter({hasText:"서해센터"});
      const invalid = panel.getByRole("row").filter({hasText:"센터 정보 확인 불가"});
      await good.waitFor();
      assert.equal(await invalid.count(),6);
      assert.equal(await button(panel,"수정").count(),1);
      assert.equal(await invalid.getByText(/사용 중/).count(),0);
      assert.equal(await dialog.count(),0);
      assert.equal(state.writes,0);
      await button(good,"수정").click();
      assert.equal(await dialog.getByLabel("사용 상태").inputValue(),"DISABLED");
      await dialog.getByLabel("주소").fill("바다로 7");
      await dialog.getByLabel("변경 사유").fill("주소 정정");
      await button(dialog,"입력 확인").click();
      await button(dialog,"수정 확정").click();
      await good.getByText("바다로 7").waitFor();
      await good.getByText("사용 중지").waitFor();
      assert.equal(await invalid.count(),6);
      state.recovered = true;
      await button(invalid.first(),"다시 조회").click();
      const restored = panel.getByRole("row").filter({hasText:"복구센터0"});
      await button(restored,"수정").click();
      assert.equal(await dialog.getByLabel("사용 상태").inputValue(),"DISABLED");
      await button(dialog,"닫기").click();
      assert.equal(state.reads,3);
      assert.equal(state.writes,1);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
      console.log("PASS center / invalid rows blocked, disabled address only, recover after reload /",width);
    } finally {
      await context.close();
      state = undefined;
    }
  }
}

module.exports = {handleCenters,checkCenters};
