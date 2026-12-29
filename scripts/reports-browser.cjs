/* eslint-disable @typescript-eslint/no-require-imports */
// Local Gateway fixtures only. No Rental internal route is exposed.
const assert = require("node:assert/strict");
const stamp = "2026-12-21T13:00:00+09:00";
const uuid = n => "0193d4e7-1da0-7fa4-a501-" + String(n).padStart(12, "0");
const button = (scope, name) => scope.getByRole("button", {name,exact:true});
const work = new Map();
const submittedReply = "반납 보정을 요청했습니다.";
const newerReply = "다른 담당자가 확인한 최신 답변입니다.";
const correctionCases = [
  {id:4,kind:"fee"}, {id:5,kind:"theft"},
  {id:6,kind:"fee",reply:newerReply}, {id:7,kind:"fee",reply:submittedReply},
  {id:8,kind:"theft",reply:newerReply}, {id:9,kind:"theft",reply:submittedReply},
  {id:10,kind:"fixed",reply:newerReply},
];

function scenario(tenant) {
  const row = { reportId:uuid(1), version:1, status:"RECEIVED", reportType:"USAGE_RETURN",
    subType:"RETURN_ISSUE", finalDecision:null, receivedAt:stamp, bikeNo:tenant+"-000123",
    elapsedMinutes:15, isLongPending:false, hasReply:false, content:"반납 확인 요청입니다.",
    rentalId:tenant+"-"+uuid(10), rentRequestId:null, unlockTarget:null, lockedStationId:null,
    isTheftHold:false, publicReply:null, repliedAt:null, decisions:[], closure:null };
  return { rows:[
    row,
    {...row,reportId:uuid(2),subType:"UNLOCK_FAIL",unlockTarget:"TEMP_LOCK",rentalId:tenant+"-"+uuid(11)},
    {...row,reportId:uuid(3),reportType:"BREAKDOWN",subType:"OTHER",rentalId:null,content:"기타 고장입니다."},
  ], reads:new Map(), decisions:0, replies:0, filtered:false };
}

function handleReports({req,url,body,send,actor}) {
  const match = /^\/api\/(admin|central)\/report\/(.*)$/.exec(url.pathname);
  if (!match) return false;
  const [,scope,path] = match;
  const tenant = req.headers["x-tenant-id"];
  const central = scope === "central";
  assert.ok(actor && !actor.ended);
  assert.equal(req.headers.cookie, undefined);
  assert.equal(req.headers["idempotency-key"], undefined);
  assert.equal(tenant, central ? "007" : actor.data.tenantId);
  if (path === "unprocessed-summary") {
    assert.ok(central && ["CENTRAL_GENERAL","CENTRAL_MASTER"].includes(actor.data.roleCode));
    send({data:{tenantId:tenant,receivedCount:3,inProgressCount:1,longPendingCount:1,countedAt:stamp}});
    return true;
  }
  if (central) assert.equal(actor.data.roleCode,"CENTRAL_MASTER");
  else assert.ok(["TENANT_MASTER","TENANT_GENERAL"].includes(actor.data.roleCode));
  if (!work.has(actor.name)) work.set(actor.name,scenario(tenant));
  const state = work.get(actor.name);
  const [,reportId,action] = path.split("/");
  if (path === "reports") {
    assert.equal(req.method,"GET");
    const bike = url.searchParams.get("bikeNo");
    if (bike) {
      assert.equal(bike,tenant+"-000123");
      state.filtered = true;
    }
    assert.equal(url.searchParams.has("relatedId"),false);
    const rows = state.rows.filter(row => ["bikeNo","status","reportType"].every(k =>
      !url.searchParams.has(k) || row[k] === url.searchParams.get(k)));
    send({data:rows,page:{size:10,nextCursor:null}});
    return true;
  }
  const report = state.rows.find(r => r.reportId === reportId);
  assert.ok(report);
  if (req.method === "GET") {
    state.reads.set(reportId,(state.reads.get(reportId) || 0)+1);
    if (state.olderDetail?.reportId === reportId) {
      send({data:state.olderDetail});
      delete state.olderDetail;
      return true;
    }
    send({data:report});
    return true;
  }
  assert.ok(state.reads.get(reportId)>=2,"must re-read before each write");
  state.reads.set(reportId,0);
  assert.equal(body.version,report.version);
  if (actor.name === "town" && action === "decisions" && report.reportType === "BREAKDOWN")
    state.olderDetail = structuredClone(report);
  report.version++;
  if (action === "reply") {
    assert.equal(req.method,"PUT");
    assert.deepEqual(Object.keys(body).sort(),["publicReply","version"]);
    const changeKind = report.hasReply ? "EDIT" : "NEW";
    Object.assign(report,{hasReply:true,publicReply:body.publicReply,repliedAt:stamp});
    send({data:{reportId,status:report.status,version:report.version,publicReply:report.publicReply,
      replySeq:++state.replies,changeKind,repliedAt:stamp}});
    return true;
  }
  assert.equal(req.method,"POST");
  assert.equal(action,"decisions");
  state.decisions++;
  const decision = { decisionId:uuid(100+state.decisions),decision:body.decision,decidedAt:stamp,
    decisionStatus:"ACCEPTED",rentalResult:null,rejectCode:null,resultDetail:null };
  let status = 200;
  if (report.reportType === "BREAKDOWN") {
    assert.deepEqual(body,{version:report.version-1,decision:"RECOVERY_NEEDED"});
    report.status = "IN_PROGRESS";
  } else {
    assert.equal(body.decision,"CORRECTION");
    assert.equal(body.handlingMethod,"RETURN_CORRECTION");
    const station = tenant+"-"+uuid(20);
    assert.equal(body.returnStationId,station);
    Object.assign(decision,{handlingMethod:body.handlingMethod,returnStationId:station});
    assert.ok(!("endedAt" in body) && !("feeAmount" in body));
    const fixture = correctionCases.find(item => uuid(item.id) === reportId);
    if (fixture) {
      assert.equal(body.publicReply,fixture.reply ? submittedReply : undefined);
      if (fixture.reply) {
        report.publicReply = fixture.reply;
        report.repliedAt = fixture.reply === newerReply ? "2026-12-21T13:01:00+09:00" : stamp;
      }
    }
    if (report.unlockTarget === "TEMP_LOCK") {
      assert.equal(body.siteCheckedAt,"2026-12-22T14:00+09:00");
      decision.decisionStatus = "PENDING";
      report.status = "IN_PROGRESS";
      status = 202;
    } else if (fixture?.kind === "fee") {
      report.status = "CLOSED";
      Object.assign(decision,{rentalResult:"FIX_ACCEPTED",resultDetail:{fee:{feeRevision:2,isFeeChanged:true}}});
    } else if (fixture?.kind === "theft") {
      report.status = "CLOSED";
      Object.assign(decision,{rentalResult:"FIXED",resultDetail:{
        rental:{rentalId:report.rentalId,endedAt:stamp,status:"ENDED",endReason:"THEFT_CONVERTED",returnStationId:null},
      }});
    } else if (!report.decisions.length && !fixture) {
      Object.assign(decision,{decisionStatus:"REJECTED",rentalResult:"REJECTED",rejectCode:"STATION_NOT_FOUND"});
    } else {
      report.status = "CLOSED";
      Object.assign(decision,{rentalResult:"FIXED",resultDetail:{
        rental:{rentalId:report.rentalId,endedAt:stamp,status:"ENDED",returnStationId:station},
        fee:{feeAmount:1200,feeRevision:2},
      }});
    }
  }
  if (decision.decisionStatus === "ACCEPTED") report.finalDecision = body.decision;
  report.decisions = [decision,...report.decisions];
  send({data:{reportId,status:report.status,version:report.version,finalDecision:report.finalDecision,
    publicReply:report.publicReply,repliedAt:report.repliedAt,...decision}},status);
  return true;
}

async function checkReports({browser,origin,errors,watchPage,workspaceLogin}) {
  for (const [name,role,width] of [["town","TENANT_MASTER",1440],["other","TENANT_GENERAL",390],
    ["master","CENTRAL_MASTER",1440],["central","CENTRAL_GENERAL",390]]) {
    const context = await browser.newContext({baseURL:origin,viewport:{width,height:860}});
    const central = role.startsWith("CENTRAL");
    const tenant = name === "other" ? "008" : "007";
    const state = scenario(tenant);
    work.set(name,state);
    try {
      const page = await watchPage(context,errors);
      page.on("dialog",dialog => dialog.accept());
      await page.goto("/login");
      await workspaceLogin(page,origin,name,role,central ? "/national" : "/seoul",central ? "전국 운영 현황" : "현장 운영");
      if (central) {
        await page.goto("/national/reports");
        await page.getByLabel("지자체 번호").fill(tenant);
        await button(page,"현황 조회").click();
        await page.getByText("지자체 007 미처리 현황").waitFor();
        const list = button(page,"운영 종료 지자체 신고 조회");
        if (name === "central") {
          assert.equal(await list.count(),0);
          assert.equal(await page.locator(".live table").count(),0);
          console.log("PASS reports / central general summary only / 390px");
          continue;
        }
        await list.click();
      } else {
        await page.goto("/seoul/reports?bikeNo="+tenant+"-000123&relatedId="+uuid(999));
      }
      const dialog = page.getByRole("dialog");
      const decision = dialog.locator('select[name="decision"]');
      const submit = async () => {
        await button(dialog,"처리 결정 제출").click();
        await dialog.getByRole("button",{name:"상세 새로고침"}).waitFor();
      };
      const correction = async () => {
        await decision.selectOption("CORRECTION");
        await dialog.locator('select[name="handlingMethod"]').selectOption("RETURN_CORRECTION");
        await dialog.getByLabel("반납 대여소 번호").fill(tenant+"-"+uuid(20));
      };
      await button(page,"기타 고장").click();
      if (!central) assert.ok(state.filtered);
      await dialog.getByText("기타 고장입니다.").waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      for (const reply of ["답변을 드립니다.","수정된 공개 답변입니다."]) {
        await dialog.locator('textarea[name="publicReply"]').fill(reply);
        await button(dialog,"공개 답변 저장").click();
        await dialog.locator("p").filter({hasText:reply}).waitFor();
        await dialog.getByText("공개 답변을 저장했습니다.").waitFor();
      }
      assert.equal(state.replies,2);
      await decision.selectOption("RECOVERY_NEEDED");
      if (name === "town") {
        await button(dialog,"처리 결정 제출").click();
        await dialog.getByText("조회 결과를 확인할 수 없습니다. 다시 조회해 주세요.").waitFor();
        assert.equal(await decision.count(),0);
        await button(dialog,"다시 시도").click();
      } else await submit();
      await dialog.getByText("회수 필요로 전환했습니다.").waitFor();
      await dialog.getByText("기타 고장 · 처리 중").waitFor();
      assert.equal(state.decisions,1);
      await button(dialog,"닫기").click();
      await button(page,"반납 확인 실패").click();
      await correction();
      await submit();
      await dialog.getByText(/처리가 거절됐습니다.*STATION_NOT_FOUND/).waitFor();
      await dialog.getByText("반납 확인 실패 · 접수").waitFor();
      await correction();
      await submit();
      await dialog.getByText("보정이 완료됐습니다.").waitFor();
      await dialog.getByText("1,200원 · 2차").waitFor();
      assert.equal(await dialog.locator('option[value="CORRECTION"]').count(),0);
      if (central) assert.equal(await button(dialog,"공개 답변 저장").count(),0);
      await button(dialog,"닫기").click();
      await button(page,"잠금 해제 실패").click();
      await correction();
      assert.ok(await dialog.locator('input[name="siteCheckedAt"]').evaluate(e => e.required));
      await dialog.locator('input[name="siteCheckedAt"]').fill("2026-12-22T14:00");
      await submit();
      await dialog.getByText(/처리 결과 확인 중입니다/).waitFor();
      const pendingMessage = dialog.getByText(/서버.*자동.*약 20분.*상세 새로고침/);
      await pendingMessage.waitFor();
      await dialog.getByText("이용·반납 보정 · 결과 확인 중").waitFor();
      assert.equal(await dialog.locator('option[value="CORRECTION"]').count(),0);
      await button(dialog,"상세 새로고침").click();
      await dialog.getByText("이용·반납 보정 · 결과 확인 중").waitFor();
      assert.equal(state.decisions,4);
      assert.equal(await dialog.locator('option[value="CORRECTION"]').count(),0);
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth+1));
      console.log("PASS reports / OTHER, public reply edit, recheck, correction 200 rejected and accepted, 202 pending / "+role+" / "+width+"px");

      // The reply is a separate write. Its receipt must not replace the pending station.
      if (name === "town") {
        await dialog.locator('textarea[name="publicReply"]').fill("대여 결과를 확인 중입니다.");
        await button(dialog,"공개 답변 저장").click();
        await dialog.getByText("공개 답변을 저장했습니다.").waitFor();
        await pendingMessage.waitFor();
      }
      const row = state.rows[1];
      const entry = row.decisions[0];
      const original = entry.returnStationId;
      const different = tenant+"-"+uuid(21);
      Object.assign(row,{version:row.version+1,status:"CLOSED",finalDecision:"CORRECTION"});
      Object.assign(entry,{decisionStatus:"ACCEPTED",rentalResult:"FIXED",returnStationId:different,
        resultDetail:{rental:{status:"ENDED",rentalId:row.rentalId,returnStationId:different,endedAt:stamp}}});
      await button(dialog,"상세 새로고침").click();
      const mismatch = dialog.getByRole("alert").filter({hasText:/요청한 반납 대여소/});
      await mismatch.waitFor();
      const comparison = dialog.getByRole("group",{name:"반납 대여소 비교"});
      const checkStations = async () => {
        assert.deepEqual(await comparison.locator("dd").allTextContents(),
          [row.reportId, entry.decisionId, original, different, different]);
        assert.equal(await dialog.locator("form").count(),0);
        assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth+1));
      };
      await checkStations();
      assert.equal(await decision.count(),0);
      assert.equal(await dialog.getByText(/보정이 완료|보정 · 수락/).count(),0);
      await button(dialog,"닫기").click();
      await button(page,"기타 고장").click();
      await dialog.getByText("기타 고장입니다.").waitFor();
      assert.equal(await mismatch.count(),0);
      assert.equal(await comparison.count(),0);
      await button(dialog,"닫기").click();
      await button(page,"잠금 해제 실패").click();
      await mismatch.waitFor();
      await checkStations();
      assert.equal(state.decisions,4);
      entry.returnStationId = original;
      if (name === "other") {
        // Rental may report its original station on rejection.
        Object.assign(row,{status:"RECEIVED",finalDecision:null});
        Object.assign(entry,{decisionStatus:"REJECTED",rentalResult:"REJECTED",rejectCode:"ALREADY_RESOLVED"});
      } else entry.resultDetail.rental.returnStationId = original;
      await button(dialog,"다시 시도").click();
      await dialog.getByText(name === "other" ? /이미 처리된 요청입니다.*ALREADY_RESOLVED/ : "이용·반납 보정 · 수락").waitFor();
      assert.equal(await pendingMessage.count(),0);
      assert.equal(await mismatch.count(),0);
      assert.equal(await comparison.count(),0);
      assert.equal(await dialog.locator('option[value="CORRECTION"]').count(),name === "other" ? 1 : 0);
      assert.equal(state.decisions,4);
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth+1));
      await button(dialog,"닫기").click();

      // Separate reports so that neither exception can inherit a previous decision or receipt.
      for (const {id,kind,reply:expectedReply} of correctionCases) {
        const label = kind === "fee" ? /정정 접수 · 반납처 미확인/ : /도난 전환 · 반납처 미기록/;
        const next = {...scenario(tenant).rows[0],reportId:uuid(id),rentalId:tenant+"-"+uuid(10+id),
          elapsedMinutes:30+id,hasReply:true,publicReply:"확인 중입니다.",repliedAt:stamp};
        state.rows = [next];
        await button(page,"새로고침").click();
        const target = page.getByRole("row").filter({hasText:next.elapsedMinutes+"분"});
        await button(target,"반납 확인 실패").click();
        await correction();
        if (expectedReply) await dialog.locator('textarea[name="publicReply"]').fill(submittedReply);
        const before = state.decisions;
        await submit();
        const checkClosed = async (changed = false) => {
          await dialog.getByText("반납 확인 실패 · 종료").waitFor();
          await dialog.getByRole("heading",{name:"결정 이력"}).waitFor();
          if (kind !== "fixed") {
            await dialog.getByText(label).waitFor();
            assert.equal(await dialog.locator("strong").filter({hasText:label}).count(),1);
            assert.equal(await dialog.getByText(/보정이 완료/).count(),0);
          }
          const warnings = dialog.getByRole("alert").filter({hasText:/최신 공개 답변/});
          assert.equal(await warnings.count(),changed ? 1 : 0);
          assert.equal(await dialog.getByText(/최신 공개 답변/).count(),changed ? 1 : 0);
          if (expectedReply) {
            assert.equal(await dialog.locator("p").filter({hasText:expectedReply}).count(),1);
            if (expectedReply === newerReply)
              assert.equal(await dialog.getByText(submittedReply,{exact:true}).count(),0);
          }
          assert.equal(await dialog.locator('option[value="CORRECTION"]').count(),0);
          assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth+1));
          assert.equal(await button(dialog,"공개 답변 저장").count(),central ? 0 : 1);
          assert.equal(state.decisions,before+1);
        };
        await checkClosed(expectedReply === newerReply);
        if (expectedReply) {
          await button(dialog,"상세 새로고침").click();
          await checkClosed();
        }
        await button(dialog,"닫기").click();
        await button(target,"반납 확인 실패").click();
        await checkClosed();
        if (!central && id === 4) {
          const reply = "요금 정정이 접수됐습니다.";
          const replies = state.replies;
          await dialog.locator('textarea[name="publicReply"]').fill(reply);
          await button(dialog,"공개 답변 저장").click();
          await dialog.getByText("공개 답변을 저장했습니다.").waitFor();
          await dialog.locator("p").filter({hasText:reply}).waitFor();
          assert.equal(state.replies,replies+1);
          await checkClosed();
        }
        await button(dialog,"닫기").click();
        if (name === "town") {
          await page.reload();
          await button(target,"반납 확인 실패").click();
          await checkClosed();
          await button(dialog,"닫기").click();
        }
      }
      console.log("PASS reports / D-RPT-26 reply changed, unchanged, omitted, refresh and reopen / "+role+" / "+width+"px");
      console.log("PASS reports / pending station mismatch, reopen, manual refresh, "+entry.decisionStatus+", fee-only, theft conversion / "+role+" / "+width+"px");
    } finally {
      await context.close();
      work.delete(name);
    }
  }
}
module.exports = {handleReports,checkReports};
