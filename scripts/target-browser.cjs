/* eslint-disable @typescript-eslint/no-require-imports */
// Local-only recovery scenarios. Leave the real list, BFF and storage paths intact.
const assert = require("node:assert/strict");
const { setTimeout: sleep } = require("node:timers/promises");
const { randomUUID } = require("node:crypto");

const accountId = "019adc55-9131-7542-8901-000000009999";
const base = "/api/admin/account/admins";
const detail = { accountId, name:"대상담당", loginId:"target.staff", tenantId:"007",
  roleCode:"TENANT_GENERAL", status:"ACTIVE", stateVersion:0, isChangeRequired:false, issuedAt:"2026-12-15T00:00:00Z" };
let scenario;

async function handleTarget({req,url,body,actor,send}) {
  if (!scenario || actor.name !== "peer") return false;
  const { action, requestId, modes } = scenario;
  const issue = action === "ISSUE_ADMIN";
  if (url.pathname === (issue ? base : base+"/"+accountId+"/reissues") && req.method === "POST") {
    assert.equal(body.changeRequestId ?? body.issueRequestId,requestId);
    if (!issue) assert.equal(body.action,action);
    assert.equal(++scenario.writes,1);
    send({code:"ACC_RESULT_UNCONFIRMED"},503);
    return true;
  }
  if (url.pathname === base+"/"+accountId && req.method === "GET") {
    const mode = modes.shift();
    assert.ok(mode);
    await sleep(180);
    if (mode === "missing") send({code:"ACC_ACCOUNT_NOT_FOUND"},404);
    else if (mode === "denied") send({code:"GWY_FORBIDDEN"},403);
    else if (mode === "foreign") send({data:{...detail,tenantId:"008",name:"타지역계정"}});
    else if (mode === "mismatch") send({data:{...detail,accountId:requestId,name:"잘못된계정"}});
    else send({data:detail});
    return true;
  }
  if (url.pathname === "/api/admin/account/staff-requests/"+requestId && req.method === "GET") {
    assert.equal(url.searchParams.get("action"),action);
    assert.equal(url.searchParams.get("targetAccountId"),issue ? null : accountId);
    if (modes.length) send({data:{result:"PROCESSING"}});
    else send({data:{result:"DONE",accountId,loginId:"target.staff",name:"대상담당"}});
    return true;
  }
  return false;
}

async function checkTarget({browser,origin,errors,watchPage,workspaceLogin}) {
  for (const width of [390,1440]) {
    const context = await browser.newContext({baseURL:origin,viewport:{width,height:844}});
    try {
      const page = await watchPage(context,errors,(path,status) =>
        path === "/internal/admin/run" && (status === 404 || status === 403) && scenario?.action === "REISSUE");
      await page.goto("/login");
      const profile = await workspaceLogin(page,origin,"peer","TENANT_MASTER","/seoul","현장 운영");
      const dialog = page.getByRole("dialog");
      const button = name => dialog.getByRole("button",{name,exact:true});
      for (const [action,title] of [["REPLACE","담당자 교체"],["REISSUE","임시 비밀번호 재발급"],["ISSUE_ADMIN","계정 발급"]]) {
        const issue = action === "ISSUE_ADMIN";
        const requestId = "019adc55-9131-7542-"+randomUUID().slice(19);
        const modes = issue ? [] : action === "REPLACE" ? ["ok"] : ["missing","denied","foreign","mismatch","ok"];
        scenario = {requestId,action,modes,writes:0};
        const input = issue ? {command:"adminStaffIssue",body:{issueRequestId:requestId,name:"발급대상"}}
          : {command:"adminStaffReissue",params:{accountId},body:{action,changeRequestId:requestId,
            reason:"변경 결과 확인",...(action === "REPLACE" && {newName:"새담당자"})}};
        const response = await context.request.post("/internal/admin/run",{
          headers:{Origin:origin,"X-Admin-Web":"1"},data:{...input,context:profile.context},
        });
        assert.equal(response.status(),503);
        await page.goto("/seoul/accounts");
        await page.getByRole("button",{name:"peer.staff"}).waitFor();
        await page.getByRole("button",{name:"미확인 요청 확인"}).click();
        await dialog.getByRole("heading",{name:title,exact:true}).waitFor();
        await dialog.getByText(requestId,{exact:false}).waitFor();
        if (issue) {
          assert.doesNotMatch(await dialog.innerText(),/처리 대상|target\.staff/);
        } else {
          await dialog.getByText("조회 중입니다.").waitFor();
          if (action === "REISSUE") {
            for (let i=0; i<4; i++) {
              await button("다시 시도").waitFor();
              assert.doesNotMatch(await dialog.innerText(),/타지역계정|잘못된계정|target\.staff|peer\.staff/);
              assert.equal(await button("같은 요청으로 다시 제출").count(),0);
              if (i === 0) {
                await button("처리 결과 확인").click();
                await dialog.getByText(/처리 중입니다/).waitFor();
              }
              await button("다시 시도").click();
              await dialog.getByText("조회 중입니다.").waitFor();
            }
          }
          await dialog.getByText("대상담당",{exact:true}).waitFor();
          await dialog.getByText("target.staff",{exact:true}).waitFor();
        }
        assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        await button("처리 결과 확인").click();
        await dialog.getByText(/처리가 완료됐습니다/).waitFor();
        await button("닫기").click();
        await page.getByRole("button",{name:"peer.staff"}).waitFor();
        await page.getByRole("button",{name:"담당자 계정 발급"}).click({trial:true});
        assert.equal(modes.length,0);
        assert.equal(scenario.writes,1);
      }
      console.log("PASS recovery target / replace, reissue, issue, 404, permission, tenant and ID mismatch / "+width+"px");
    } finally {
      scenario = undefined;
      await context.close();
    }
  }
}

module.exports = {handleTarget,checkTarget};
