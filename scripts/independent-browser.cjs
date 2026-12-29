/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { setTimeout: sleep } = require("node:timers/promises");

const base = "/api/admin/account/";
const id = () => "019adc55-9131-7542-" + randomUUID().slice(19);
let scenario;

function handleIndependent({req,url,body,actor,send}) {
  if (!scenario || actor.name !== "peer") return false;
  if (req.method === "POST" && url.pathname === base+"drivers") {
    assert.equal(body.issueRequestId,scenario.key);
    assert.equal(++scenario.drivers,1);
    send({code:"ACC_RESULT_UNCONFIRMED"},503);
  } else if (req.method === "GET" && url.pathname === base+"staff-requests/"+scenario.key) {
    assert.deepEqual(Object.fromEntries(url.searchParams),{action:"ISSUE_DRIVER"});
    scenario.reads++;
    send({data:scenario.done ? {result:"DONE",accountId:id(),loginId:"late.driver"} : {result:"NOT_RECEIVED"}});
  } else if (req.method === "POST" && url.pathname === base+"admins") {
    assert.equal(body.name,"별도담당");
    assert.notEqual(body.issueRequestId,scenario.key);
    assert.equal(++scenario.admins,1);
    send({data:{result:"ISSUED",accountId:id(),loginId:"independent.staff",name:body.name,
      temporaryPassword:"Temp!Test123",temporaryExpiresAt:"2027-01-01T00:00:00Z"}});
  } else return false;
  return true;
}

async function checkIndependent({browser,origin,errors,watchPage,workspaceLogin}) {
  for (const width of [390,1440]) {
    const context = await browser.newContext({baseURL:origin,viewport:{width,height:844}});
    try {
      const page = await watchPage(context,errors,()=>false);
      await page.goto("/login");
      const profile = await workspaceLogin(page,origin,"peer","TENANT_MASTER","/seoul","현장 운영");
      const dialog = page.getByRole("dialog");
      const button = name => page.getByRole("button",{name,exact:true});
      const close = async () => {
        await button("닫기").click();
        await button("peer.staff").waitFor();
      };
      const key = id();
      scenario = {key,drivers:0,admins:0,reads:0,done:false};
      const response = await context.request.post("/internal/admin/run",{
        headers:{Origin:origin,"X-Admin-Web":"1"},data:{context:profile.context,command:"driverIssue",
          body:{issueRequestId:key,name:"신규기사",phone:"01000000000"}},
      });
      assert.equal(response.status(),503);
      const submitted = Date.now();
      await page.goto("/seoul/accounts");
      await button("peer.staff").waitFor();
      const open = button("미확인 요청 확인");
      await open.waitFor();
      const issue = button("담당자 계정 발급");
      assert.ok(await issue.isDisabled());
      await open.click();
      await button("처리 결과 확인").click();
      await dialog.getByLabel("이름").fill("작성중기사");
      await button("미접수 요청 종료").click();
      await dialog.getByText(/서버 요청을 취소하는 기능이 아니/).waitFor();
      assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await button("계속 보관").click();
      assert.equal(await dialog.getByLabel("이름").inputValue(),"작성중기사");
      await close();
      await issue.click();
      await dialog.getByLabel("이름").fill("별도담당");
      await button("계정 발급").click();
      await button("임시 비밀번호 보기").waitFor();
      await close();
      await open.click();
      await dialog.getByText(key,{exact:false}).waitFor();
      scenario.done = width === 390;
      await button("처리 결과 확인").click();
      if (scenario.done) {
        await dialog.getByText(/처리가 완료됐습니다/).waitFor();
        assert.equal(scenario.reads,2);
      } else {
        await button("미접수 요청 종료").click();
        // Exercise the real BFF deadline and its extra Account read.
        await sleep(Math.max(0,60100-(Date.now()-submitted)));
        await button("다시 조회하고 종료").click();
        await dialog.getByText(/복구를 종료했습니다/).waitFor();
        assert.equal(scenario.reads,3);
      }
      await close();
      await issue.click({trial:true});
      assert.equal(await open.count(),0);
      assert.equal(scenario.drivers,1);
      assert.equal(scenario.admins,1);
      console.log("PASS independent staff task / retained driver receipt / "+(scenario.done?"late completion":"explicit retirement after recheck")+" / "+width+"px");
    } finally {
      scenario = undefined;
      await context.close();
    }
  }
}
module.exports = {handleIndependent,checkIndependent};
