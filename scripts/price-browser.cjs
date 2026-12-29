/* eslint-disable @typescript-eslint/no-require-imports */
// Local POL-14/15 fixture only. The public list may not expose every intervening reservation.
const assert = require("node:assert/strict");
const id = n => "019adc55-9131-7542-8901-" + String(n).padStart(12,"0");
const prefix = "/api/admin/policy/";
let scenario;

function handlePrice({ req, url, actor, body, send }) {
  if (!scenario || actor.name !== "town" || !url.pathname.startsWith(prefix)) return false;
  const resource = url.pathname.slice(prefix.length);
  const { target, active, before, changeNo } = scenario;
  if (req.method === "GET" && resource === "policy-versions") {
    const filtered = url.searchParams.has("status");
    if (filtered) assert.equal(url.searchParams.get("status"), "ACTIVE");
    send({data:filtered ? [active] : [target], page:{size:10, nextCursor:filtered ? null : "more"}});
    return true;
  }
  for (const version of [active,target]) {
    if (req.method === "GET" && resource === "policy-versions/" + version.versionId) {
      send({data:version});
      return true;
    }
  }
  if (req.method !== "POST" || !["product-change-reviews","product-changes"].includes(resource)) return false;
  assert.equal(body.action,"REPLACE");
  assert.equal(body.baseVersionId,active.versionId);
  assert.equal(body.baseChangeNo,changeNo);
  assert.equal(body.targetReservationId,target.reservationId);
  assert.equal(body.products[0].saleStatus,"STOPPED");
  assert.deepEqual(body.products[1],active.products[1]);
  const data = {documentType:"LOCAL",tenantId:"007",isImmediate:false};
  const row = {outcome:"REPLACED",effectiveAt:body.effectiveAt,needsConfirmation:false,status:"PLANNED",
    body:body.body,summary:body.summary,rule:active.rule,products:body.products,
    changeKind:"GENERAL",reservationId:target.reservationId,previousVersionId:target.versionId,noticeAction:"REPLACE"};
  if (resource === "product-change-reviews") {
    const price = body.products[0].price;
    scenario.prices.push(price);
    const valid = price === before;
    if (valid) scenario.approved = body;
    send({data:{...data,lastChangeNo:changeNo,isSavable:valid,
      conflicts:valid ? [] : [{conflictType:"PRODUCT_CHANGE_CONFLICT",reservationId:target.reservationId}],
      results:[{...row,versionId:null,changeNo:null}]}});
  } else {
    assert.equal(scenario.saved,false);
    assert.deepEqual(body,scenario.approved);
    scenario.writes++;
    const saved = {...row,versionId:id(95),changeNo:changeNo+2};
    if (scenario.writes === 1) {
      assert.ok(req.headers["idempotency-key"]);
      scenario.key = req.headers["idempotency-key"];
      saved.products = [{...row.products[0],price:1000000},row.products[1]];
    } else {
      assert.equal(req.headers["idempotency-key"],scenario.key);
      scenario.saved = true;
    }
    send({data:{...data,lastChangeNo:changeNo+2,results:[saved]}});
  }
  return true;
}

function prices(before) {
  const changeNo = before === 1000 ? 2 : 4;
  const day = { productCode:"DAY",productName:"1일권",productType:"DAY",rideMinutes:60,validityDays:1,price:1000,saleStatus:"SELLING" };
  const week = { ...day,productCode:"WEEK",productName:"7일권",validityDays:7,price:5000 };
  const active = {versionId:id(91),tenantId:"007",summary:"시행 중인 정책",status:"ACTIVE",isCurrent:true,
    body:"운영 정책",changeNo:1,lastChangeNo:changeNo,changeKind:"INITIAL",effectiveAt:"2026-01-01T00:00:00+09:00",
    products:[day,week],rule:{chargeUnitMinutes:5,unitFee:100,graceMinutes:0,feeCap:null,theftHours:4,
      lossHours:24,refundDays:7,refundType:"NONE",monthlyOperatingHours:[]}};
  const target = {...active,versionId:id(93),summary:"인상 예약",status:"PLANNED",isCurrent:false,changeNo,
    reservationId:id(94),changeKind:"GENERAL",effectiveAt:new Date(Date.now()+40*86400000).toISOString(),
    products:[{...day,price:1500},week]};
  return {active,target,before,changeNo,prices:[],saved:false,writes:0};
}

async function checkPrice({browser,origin,errors,watchPage,workspaceLogin}) {
  // On mobile the server has two preceding price changes outside the visible page.
  for (const [width,before] of [[1440,1000],[390,1400]]) {
    scenario = prices(before);
    const context = await browser.newContext({baseURL:origin,viewport:{width,height:900}});
    try {
      const page = await watchPage(context,errors);
      await page.goto("/login");
      await workspaceLogin(page,origin,"town","TENANT_MASTER","/seoul","현장 운영");
      await page.goto("/seoul/policies?view=products");
      const button = name => page.getByRole("button",{name,exact:true});
      await button("예약별 확인").waitFor();
      await button("인상 예약").click();
      await button("이용권 · 예약 교체").click();
      const dialog = page.getByRole("dialog");
      const input = dialog.locator('[name="price"]').first();
      await input.waitFor();
      assert.equal(await input.inputValue(),"1500");
      await dialog.locator('[name="summary"]').fill("가격 인상 없이 판매 중지");
      await dialog.locator('[name="saleStatus"]').first().selectOption("STOPPED");
      await button("변경 검토").click();
      await dialog.getByText(/이전 구성과 충돌합니다/).waitFor();
      assert.equal(await button("검토 내용 저장").count(),0);
      await input.fill(String(before));
      await button("변경 검토").click();
      await button("검토 내용 저장").waitFor();
      assert.deepEqual(scenario.prices,[1500,before]);
      await button("검토 내용 저장").click();
      await dialog.getByText(/저장 결과를 확인할 수 없습니다.*목록과 버전 상세/).waitFor();
      assert.equal(await dialog.getByText(/저장 결과를 확인했습니다/).count(),0);
      assert.equal(scenario.writes,1);
      // Only an explicit retry may send the same idempotency key again.
      await button("검토 내용 저장").click();
      await dialog.getByText(/저장 결과를 확인했습니다/).waitFor();
      assert.equal(scenario.writes,2);
      assert.equal(scenario.saved,true);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await button("닫기").click();
      await button("예약별 확인").waitFor();
      await button("인상 예약").waitFor();
      console.log("PASS price / planned replacement / mismatched price rejected / manual replay and verified stop / " + width);
    } finally {
      await context.close();
      scenario = undefined;
    }
  }
}

module.exports = { handlePrice, checkPrice };
