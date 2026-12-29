/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { requestFor } = require("../../src/lib/admin/commands.ts");
const { reportCommands, validDetail, validRow, validReportPage, sameTarget, reflectsReceipt, stationComparison, matchesRental, rejectReason } = require("../../src/lib/admin/reports.ts");
const local = { roleCode: "TENANT_GENERAL", tenantId: "002", sessionType: "NORMAL" };
const central = { ...local, roleCode: "CENTRAL_MASTER", tenantId: null };
const send = (name, args = {}, profile = local) => requestFor(reportCommands[name], profile, args);
const { reportBody: bodyForTenant, reportOutcome, optionsFor, correctionMethods } = require("../../src/lib/admin/reports.ts");
const reportBody = (report, fields) => bodyForTenant(report, fields, "002");
const stationId = "002-0193d4e7-1da0-7fa4-a501-f4c7b1632020";
const reportId = "0193d4e7-1da0-7fa4-a501-f4c7b1632002";
const report = { reportId, reportType: "USAGE_RETURN", subType: "RETURN_ISSUE", version: 11, status: "RECEIVED", decisions: [] };
const params = { reportId };
const reply = { decision: "REPLY", publicReply: " 접수했습니다. " };
const tempLock = { ...report, subType: "UNLOCK_FAIL", unlockTarget: "TEMP_LOCK" };

test("RPT-04~07 지자체 필터·상세·결정·답변 요청은 세션 소속만 허용", () => {
  const query = { status: "RECEIVED", reportType: "USAGE_RETURN", isLongPending: true, size: 10 };
  const list = send("reportList", { query });
  assert.equal(list.path, "/admin/report/reports?status=RECEIVED&reportType=USAGE_RETURN&isLongPending=true&size=10");
  assert.equal(list.tenantId, "002");
  assert.throws(() => send("reportDetail", { params, tenantId: "003" }), { status: 403 });
  assert.throws(() => send("reportDetail", { params }, central), { status: 403 });
  assert.equal(send("reportDetail", { params }).path, "/admin/report/reports/" + reportId);
  const body = reportBody(report, reply);
  assert.deepEqual(body, { version: 11, publicReply: "접수했습니다." });
  assert.equal(send("reportReply", { params, body }).method, "PUT");
  const request = send("reportDecision", { params, body: reportBody(report, { ...reply, decision: "NO_ISSUE" }) });
  assert.equal(request.path, "/admin/report/reports/" + reportId + "/decisions");
  assert.equal(request.method, "POST");
  assert.throws(() => send("reportReply", { params, body: request.body }), { status: 400 });
});

test("RPT-06 반납 실패·임시잠금·대여 시작별 보정 방식 및 한국 시각 검증", () => {
  const correction = { decision: "CORRECTION", handlingMethod: "RETURN_CORRECTION", returnStationId: stationId };
  assert.throws(() => bodyForTenant(report, correction, "003"));
  assert.deepEqual(reportBody(report, correction), { version: 11, ...correction });
  assert.throws(() => reportBody(report, { ...correction, returnStationId: "" }));
  assert.throws(() => reportBody(report, { ...correction, handlingMethod: "END_AND_INSPECT" }));
  assert.throws(() => reportBody(tempLock, correction));
  assert.throws(() => reportBody(tempLock, { ...correction, siteCheckedAt: "2999-01-01T11:30" }));
  const body = reportBody(tempLock, { ...correction, siteCheckedAt: "2020-01-01T11:30" });
  assert.equal(body.siteCheckedAt, "2020-01-01T11:30+09:00");
  assert.deepEqual(correctionMethods(tempLock), ["END_AND_INSPECT", "RETURN_CORRECTION"]);
  assert.deepEqual(correctionMethods({ ...tempLock, unlockTarget: "RENT_REQUEST" }), ["END_NO_CHARGE", "RETURN_CORRECTION"]);
});

test("RPT-06 신고 유형별 결정 제한과 필수값, 처리 중 재결정 차단", () => {
  const loss = { ...report, reportType: "LOSS", bikeNo: "002-000123" };
  assert.deepEqual(optionsFor(loss), ["RECOVERY_NEEDED", "SITE_CHECK", "NO_ISSUE"]);
  assert.deepEqual(optionsFor({ ...loss, decisions: [{ decisionStatus: "PENDING" }] }), []);
  assert.deepEqual(optionsFor({ ...loss, status: "CLOSED" }), []);
  assert.deepEqual(optionsFor({ ...report, reportType: "INQUIRY" }), ["ANSWERED", "NO_ISSUE"]);
  assert.throws(() => reportBody(report, { decision: "RECOVERY_NEEDED" }));
  assert.throws(() => reportBody(report, { decision: "NO_ISSUE", publicReply: "  " }));
  assert.throws(() => reportBody(report, { decision: "REPLY", publicReply: "가".repeat(501) }));
  const site = { decision: "SITE_CHECK", siteResult: "RELOCATED", siteCheckedAt: "2020-01-01T11:30" };
  assert.throws(() => reportBody(loss, site));
  assert.equal(reportBody(loss, { ...site, siteStationId: stationId }).siteStationId, stationId);
  assert.throws(() => reportBody(loss, { ...site, siteStationId: stationId, siteCheckedAt: "" }));
});

test("RPT-08~12 종료 지역 개별 처리는 중앙 MASTER만, GENERAL은 집계만 가능", () => {
  const tenantId = "003";
  const general = { ...central, roleCode: "CENTRAL_GENERAL" };
  const args = { tenantId, params };
  assert.equal(send("endedReportList", {tenantId}, central).path, "/central/report/reports");
  assert.equal(send("endedReportDetail", args, central).tenantId, "003");
  assert.equal(send("endedReportDecision", { ...args, body: { version: 1, decision: "RECOVERY_NEEDED" } }, central).method, "POST");
  assert.equal(send("endedReportReply", { ...args, body: reportBody(report, reply) }, central).path, "/central/report/reports/" + reportId + "/reply");
  for (const command of ["endedReportList", "endedReportDetail", "endedReportDecision", "endedReportReply"]) {
    assert.throws(() => send(command, args, general), { status: 403 });
    assert.throws(() => send(command, args, local), { status: 403 });
  }
  assert.equal(send("reportSummary", { tenantId }, general).path, "/central/report/unprocessed-summary");
  assert.throws(() => send("reportSummary", { tenantId: "000" }, central), { status: 400 });
  assert.throws(() => send("reportSummary", {}, general), { status: 400 });
});

const stamp = "2026-12-20T12:00:00+09:00";
const detail = { ...report, bikeNo:"002-000025", rentalId:"002-0193d4e7-1da0-7fa4-a501-f4c7b1632077",
  receivedAt:stamp, elapsedMinutes:11, hasReply:false, isLongPending:false, finalDecision:null };
const correction = { decision:"CORRECTION", version:11, handlingMethod:"RETURN_CORRECTION", returnStationId:stationId };
const accepted = { reportId, version:13, decisionId:"0193d4e7-1da0-7fa4-a501-f4c7b1632005",
  decidedAt:stamp, decisionStatus:"ACCEPTED", finalDecision:"CORRECTION", status:"CLOSED", rentalResult:"FIXED",
  resultDetail:{rental:{rentalId:detail.rentalId,status:"ENDED",returnStationId:stationId}} };
const result = (status,data) => reportOutcome(detail, correction, status, data, "002");

test("RPT-04~12 아홉 명령은 내부 API가 없고 비대상 역할과 제한 세션을 차단", () => {
  assert.equal(Object.keys(reportCommands).length,9);
  for(const [key, command] of Object.entries(reportCommands)) {
    assert.match(command.path, /^\/(central|admin)\/report\//);
    for(const roleCode of ["ROOT","BILLING_OPERATOR","ACCOUNT_OPERATOR"])
      assert.throws(()=>send(key, {}, {...local, roleCode}), {status:403});
    for(const sessionType of ["READY_CHECK_PENDING","FIRST_CHANGE_RESTRICTED"])
      assert.throws(()=>send(key, {}, {...local,sessionType,roleCode:command.roles[0]}), {status:403});
  }
});

test("RPT-04 조회 기간·페이지 크기·커서·고장 OTHER·지자체별 자전거 대조", () => {
  const row = {...detail,reportType:"BREAKDOWN",subType:"OTHER"};
  assert.ok(validRow(row,"002"));
  assert.equal(validRow(row,"003"),false);
  assert.equal(validRow({...row,subType:"UNKNOWN"},"002"),false);
  assert.match(send("reportList",{query:{bikeNo:row.bikeNo,size:50,cursor:"next+/="}}).path,/bikeNo=002-000025&size=50&cursor=next%2B%2F%3D$/);
  assert.throws(()=>send("reportList",{query:{bikeNo:"003-000001"}}),{status:403});
  for (const query of [{reportType:"ADMIN"},{status:"ACCEPTED"},{receivedFrom:"2026-02-30"},{receivedTo:"2025-10-01",receivedFrom:"2026-01-01"},
    {size:51},{size:0},{bikeNo:"002-123"},{relatedId:reportId},{isLongPending:"yes"}])
    assert.throws(()=>send("reportList",{query}),{status:400});
  assert.throws(()=>send("reportDetail",{params:{reportId:"unknown"}}),{status:400});
});

test("RPT-05·09 최신 상세가 이전 버전 또는 대여·요청·결정 상태와 다르면 쓰기 중단", () => {
  assert.ok(validDetail(detail,reportId,"002"));
  assert.ok(sameTarget(detail,{...detail,elapsedMinutes:19},"002"));
  for (const patch of [{version:12},{status:"IN_PROGRESS"},{bikeNo:"002-000026"},{reportId:accepted.decisionId},
    {rentalId:stationId},{rentRequestId:detail.rentalId,rentalId:null},{decisions:[{...accepted,decision:"CORRECTION"}]}])
    assert.equal(sameTarget(detail,{...detail,...patch},"002"),false);
  for (const patch of [{rentalId:"003-"+reportId},{lockedStationId:"003-"+reportId},{content:{}},{decisions:[null]}])
    assert.equal(validDetail({...detail,...patch},reportId,"002"),false);
});

test("RNT-14 예정 계약은 같은 대여·자전거만 대조하고 잠금·종료 증거는 없어도 됨", () => {
  const rental = {rentalId:detail.rentalId,bikeNo:detail.bikeNo,status:"RIDING",lastLock:null,hasSessionEndEvidence:null,correctionEnd:null};
  assert.equal(matchesRental(detail,rental),true);
  assert.equal(matchesRental(detail,{...rental,bikeNo:"002-000026"}),false);
  assert.equal(matchesRental(detail,{...rental,rentalId:"003-"+reportId}),false);
  assert.equal(matchesRental({...detail,rentalId:null,rentRequestId:detail.rentalId},rental),false);
});

test("RPT-06·10 처리 방식과 조건부 입력을 서버 명령에서도 검증하고 요금·종료 시각 거절", () => {
  assert.deepEqual(send("reportDecision",{params,body:correction}).body,correction);
  for (const patch of [{version:0},{returnStationId:undefined},{siteResult:"NO_CHANGE"},{handlingMethod:"CLOSE_ONLY"},
    {memo:"A".repeat(301)},{publicReply:" "},{siteCheckedAt:"2099-01-01T01:00+09:00"},{feeAmount:0},{endedAt:stamp}])
    assert.throws(()=>send("reportDecision",{params,body:{...correction,...patch}}),{status:400});
  assert.throws(()=>send("reportDecision",{params,body:{...correction,returnStationId:"003-"+reportId}}),{status:403});
  assert.throws(()=>send("reportDecision",{params,body:{version:1,decision:"ANSWERED"}}),{status:400});
});

test("RPT-06·10 HTTP 200 수락은 보정 완료와 정정 접수를 구분하고 모순된 결과 거절", () => {
  assert.match(result(200,accepted).text,/완료/);
  assert.match(result(200,{...accepted,rentalResult:"FIX_ACCEPTED"}).text,/접수/);
  for(const patch of [{reportId:accepted.decisionId},{decisionId:null},{version:11},{decisionStatus:"PENDING"},
    {status:"IN_PROGRESS"},{rejectCode:"ERROR"},{rentalResult:null},{finalDecision:"NO_ISSUE"},
    {resultDetail:{rental:{rentalId:"003-"+reportId,status:"ENDED"}}}])
    assert.throws(()=>result(200,{...accepted,...patch}));
  assert.throws(()=>result(202,accepted));
  assert.throws(()=>result(201,accepted));
});

test("RPT-06·10 HTTP 200 거절 사유와 202 결정 이력 확인 중인 신고 재결정 차단", () => {
  const pending = {...accepted,decisionStatus:"PENDING",finalDecision:null,status:"IN_PROGRESS",rentalResult:null,resultDetail:null};
  assert.equal(result(202,pending).pendingId,accepted.decisionId);
  assert.equal(result(202,pending).warning,true);
  assert.throws(()=>result(200,pending));
  assert.deepEqual(optionsFor({...report,decisions:[pending]}),[]);
  const rejected = {...pending,decisionStatus:"REJECTED",status:"RECEIVED",rentalResult:"REJECTED",rejectCode:"STATION_NOT_FOUND"};
  assert.equal(result(200,rejected).warning,true);
  assert.match(result(200,rejected).text,/대여소/);
  assert.throws(()=>result(202,rejected));
  assert.throws(()=>result(200,{...rejected,rejectCode:null}));
  assert.match(rejectReason("RENTAL_IN_USE"),/이용 중/);
  assert.ok(optionsFor({...report,decisions:[rejected]}).includes("CORRECTION"));
});

test("RPT-07·11 공개 답변 원문·버전·변경 구분 확인과 동일 답변 유지", () => {
  const body = {version:11,publicReply:"처리하고 있습니다."};
  const data = {...body,reportId,version:12,repliedAt:stamp,replySeq:1,changeKind:"NEW",status:"RECEIVED"};
  const check = (r,d) => reportOutcome(r,body,200,d,"002");
  assert.equal(check(detail,data).warning,false);
  assert.throws(()=>check(detail,{...data,publicReply:"다른 답변"}));
  assert.throws(()=>check(detail,{...data,changeKind:"EDIT"}));
  const prior = {...detail,hasReply:true,publicReply:body.publicReply};
  assert.match(check(prior,{...data,version:11,changeKind:null}).text,/같습니다/);
  assert.equal(check({...prior,publicReply:"이전 답변"},{...data,replySeq:2,changeKind:"EDIT"}).warning,false);
});

test("RPT-06 서비스 통합 테스트의 부분 resultDetail은 누락된 금액이나 번호를 보충하지 않는다", () => {
  const fee = {feeRevision:2,isFeeChanged:true};
  assert.match(result(200,{...accepted,rentalResult:"FIX_ACCEPTED",resultDetail:{fee}}).text,/접수/);
  const rejected = {...accepted,decisionStatus:"REJECTED",status:"RECEIVED",rentalResult:"REJECTED",
    finalDecision:null,rejectCode:"RENTAL_IN_USE",resultDetail:{rental:{status:"IN_USE"}}};
  assert.match(result(200,rejected).text,/이용 중/);
  assert.throws(()=>result(200,{...accepted,resultDetail:{fee:{...fee,feeAmount:"0"}}}));
  assert.throws(()=>reportOutcome({...detail,decisions:[rejected]},correction,200,accepted,"002"));
});

test("RPT-06·10 같은 지역이라도 요청과 다른 대여소의 반납 보정을 완료로 표시하지 않음", () => {
  const rental = { rentalId:detail.rentalId, status:"ENDED", returnStationId:stationId };
  const fixed = { ...accepted, resultDetail:{ rental } };
  assert.match(result(200,fixed).text,/완료/);
  for (const returnStationId of ["002-"+reportId,"002-"+accepted.decisionId])
    assert.throws(()=>result(200,{...fixed,resultDetail:{rental:{...rental,returnStationId}}}));
  const rejected = {...fixed,decisionStatus:"REJECTED",status:"RECEIVED",finalDecision:null,rentalResult:"REJECTED",
    rejectCode:"ALREADY_RESOLVED",resultDetail:{rental:{...rental,returnStationId:"002-"+reportId}}};
  assert.equal(result(200,rejected).warning,true);
});

test("RPT-06·10 즉시 처리한 문의 결정의 시민 공개 답변은 제출 내용과 대조", () => {
  const inquiry = {...detail,reportType:"INQUIRY",subType:null,rentalId:null};
  const body = {version:11,decision:"ANSWERED",publicReply:"신고를 처리했습니다."};
  const response = {...accepted,finalDecision:"ANSWERED",rentalResult:null,resultDetail:null,publicReply:body.publicReply,repliedAt:stamp};
  assert.equal(reportOutcome(inquiry,body,200,response,"002").warning,false);
  for (const patch of [{publicReply:"이전 답변"},{publicReply:null},{publicReply:undefined},{repliedAt:null}])
    assert.throws(()=>reportOutcome(inquiry,body,200,{...response,...patch},"002"));
});

test("D-RPT-26 대여 확인 도중 바뀐 최신 답변은 보정 수락과 별도로 안내", () => {
  const body = {...correction,publicReply:"신고를 처리했습니다."};
  const response = {...accepted,publicReply:"최신 답변",repliedAt:stamp};
  const outcome = reportOutcome(detail,body,200,response,"002");
  assert.equal(outcome.warning,true);
  assert.match(outcome.text,/보정이 완료.*최신 공개 답변/);
  assert.equal(reportOutcome(detail,body,200,{...response,publicReply:body.publicReply},"002").warning,false);
});

test("RPT-05·09 결정 전 신고 내용과 도난 보류, 현장 확인 위치의 변경 확인", () => {
  const prior = {...detail,content:"확인을 요청합니다.",isTheftHold:true,locationLat:37,locationLng:127};
  for (const changed of [{content:"변경"}, {isTheftHold:false}, {locationLat:36}, {locationLng:126}])
    assert.equal(sameTarget(prior,{...prior,...changed},"002"),false);
  assert.ok(sameTarget(prior,{...prior,elapsedMinutes:14400,isLongPending:true},"002"));
});

test("RPT-05·09 처리 직후 오래된 상세·결정 이력 누락과 상태 불일치를 구분", () => {
  const receipt = result(200,accepted).receipt;
  const decision = {...accepted,decision:"CORRECTION",handlingMethod:"RETURN_CORRECTION",returnStationId:stationId};
  const updated = {...detail,version:13,decisions:[decision]};
  assert.equal(reflectsReceipt(updated,receipt),true);
  for (const patch of [{version:12},{decisions:[]},{decisions:[{...decision,decisionId:reportId}]},
    {decisions:[{...decision,decisionStatus:"REJECTED"}]}])
    assert.equal(reflectsReceipt({...updated,...patch},receipt),false);
  assert.equal(validDetail({...updated,decisions:[decision,decision]},reportId,"002"),false);
  const pending = {...accepted,decisionStatus:"PENDING",finalDecision:null,status:"IN_PROGRESS",rentalResult:null,resultDetail:null};
  const waiting = result(202,pending).receipt;
  assert.equal(reflectsReceipt(detail,waiting),false);
  for (const decisionStatus of ["PENDING","ACCEPTED","REJECTED"])
    assert.equal(reflectsReceipt({...updated,decisions:[{...decision,decisionStatus}]},waiting),true);
  const body = {version:11,publicReply:"답변입니다."};
  const data = {...body,reportId,version:12,repliedAt:stamp,replySeq:1,changeKind:"NEW",status:"RECEIVED"};
  const saved = reportOutcome(detail,body,200,data,"002").receipt;
  assert.equal(reflectsReceipt(detail,saved),false);
  assert.equal(reflectsReceipt({...detail,...data},saved),true);
});

test("RPT-04·08 중복 신고와 검색 조건에 맞지 않는 결과 차단, 한국 날짜 경계 포함", () => {
  const filters = {status:"RECEIVED",reportType:"USAGE_RETURN",bikeNo:detail.bikeNo,isLongPending:"true",
    receivedFrom:"2026-12-20",receivedTo:"2026-12-20"};
  const row = {...detail,isLongPending:true};
  const valid = rows => validReportPage(rows,"002",filters);
  assert.ok(valid([{...row,receivedAt:"2026-12-19T15:00:00Z"}]));
  assert.ok(valid([{...row,receivedAt:"2026-12-20T14:59:59.999999Z"}]));
  assert.equal(valid([row,row]),false);
  for (const patch of [{status:"CLOSED"},{reportType:"BREAKDOWN",subType:"OTHER"},{bikeNo:"002-000026"},
    {isLongPending:false},{receivedAt:"2026-12-19T14:59:59.999999Z"},{receivedAt:"2026-12-20T15:00:00Z"}])
    assert.equal(valid([{...row,...patch}]),false);
});

const pendingDecision = {
  reportId, version:12, decisionId:accepted.decisionId, decidedAt:stamp,
  status:"IN_PROGRESS", finalDecision:null, decisionStatus:"PENDING", rentalResult:null,
};
const otherStation = "002-"+reportId;
function correctionHistory(historyStation, resultStation) {
  return { ...detail, version:13, status:"CLOSED", finalDecision:"CORRECTION", decisions:[{
    decisionId:accepted.decisionId, decision:"CORRECTION", decisionStatus:"ACCEPTED", decidedAt:stamp,
    handlingMethod:"RETURN_CORRECTION", returnStationId:historyStation, rentalResult:"FIXED",
    resultDetail:{rental:{status:"ENDED",rentalId:detail.rentalId,returnStationId:resultStation}},
  }] };
}

test("RPT-06·10 반납 보정 202 이후 최초 반납처와 일치하는 결정만 확인", () => {
  const receipt = result(202,pendingDecision).receipt;
  const settled = correctionHistory(stationId, stationId);
  assert.ok(validDetail(settled,reportId,"002"));
  assert.ok(reflectsReceipt(settled,receipt));
  assert.equal(receipt.returnStationId,stationId);
  assert.equal(receipt.reportId,reportId);
  assert.equal(receipt.decisionId,accepted.decisionId);
  assert.equal(receipt.handlingMethod,correction.handlingMethod);
});

test("RPT-05·09 같은 결정 번호라도 이력과 결과가 모두 다른 반납처면 최초 요청과 불일치", () => {
  const changed = correctionHistory(otherStation,otherStation);
  assert.ok(validDetail(changed,reportId,"002"));
  assert.equal(reflectsReceipt(changed,result(202,pendingDecision).receipt),false);
  assert.equal(reflectsReceipt(changed,result(200,accepted).receipt),false);
});

test("RPT-05·09 반납처 이력과 수락 결과의 불일치·누락은 완료 처리 금지", () => {
  const receipt = result(202,pendingDecision).receipt;
  for (const [history,outcome] of [[stationId,otherStation],[otherStation,stationId],[null,stationId],
    [stationId,null],[undefined,stationId],[stationId,undefined],[null,null]]) {
    const changed = correctionHistory(history,outcome);
    assert.equal(validDetail(changed,reportId,"002"),false);
    assert.equal(reflectsReceipt(changed,receipt),false);
  }
  const absent = correctionHistory(stationId,stationId);
  absent.decisions[0].resultDetail = null;
  assert.equal(validDetail(absent,reportId,"002"),false);
  assert.equal(reflectsReceipt(absent,receipt),false);
});

test("RPT-05·09 반납처가 같아도 신고·결정·유형·처리 방식이 다르면 재확인", () => {
  const receipt = result(202,pendingDecision).receipt;
  const settled = correctionHistory(stationId,stationId);
  assert.equal(reflectsReceipt({...settled,reportId:accepted.decisionId},receipt),false);
  for (const patch of [{decisionId:reportId},{decision:"SITE_CHECK"},{handlingMethod:"END_NO_CHARGE"},{handlingMethod:null}])
    assert.equal(reflectsReceipt({...settled,decisions:[{...settled.decisions[0],...patch}]},receipt),false);
});

test("RPT-05·09 대기 중 대여 결과는 없어도 요청 이력의 반납처는 일치해야 함", () => {
  const receipt = result(202,pendingDecision).receipt;
  const waiting = { ...detail, ...pendingDecision, decisions:[{...pendingDecision, ...correction, resultDetail:null}] };
  assert.ok(validDetail(waiting,reportId,"002"));
  assert.ok(reflectsReceipt(waiting,receipt));
  assert.deepEqual(optionsFor(waiting),[]);
  for (const returnStationId of [otherStation, null])
    assert.equal(reflectsReceipt({...waiting,decisions:[{...waiting.decisions[0],returnStationId}]},receipt),false);
});

test("RPT-05·09 보정 거절은 대여의 기존 반납처가 달라도 사유와 새 결정 가능 상태를 유지", () => {
  const settled = correctionHistory(stationId,otherStation);
  const rejected = {...settled.decisions[0],decisionStatus:"REJECTED",rentalResult:"REJECTED",rejectCode:"ALREADY_RESOLVED"};
  const next = {...settled,status:"RECEIVED",finalDecision:null,decisions:[rejected]};
  assert.ok(validDetail(next,reportId,"002"));
  assert.ok(reflectsReceipt(next,result(202,pendingDecision).receipt));
  assert.ok(reflectsReceipt(next,result(200,{...next,...rejected}).receipt));
  assert.ok(optionsFor(next).includes("CORRECTION"));
});

test("RPT-06·10 반납처 확인이 불가능한 즉시 수락은 보정 완료로 안내하지 않음", () => {
  for (const resultDetail of [null,{}, {rental:{status:"ENDED",returnStationId:null}}])
    assert.throws(()=>result(200,{...accepted,resultDetail}),error =>
      error.receipt?.returnStationId === stationId && !reflectsReceipt(correctionHistory(otherStation,otherStation),error.receipt));
  const feeOnly = result(200,{...accepted,rentalResult:"FIX_ACCEPTED",resultDetail:{fee:{feeRevision:2}}});
  assert.equal(feeOnly.warning,true);
  assert.match(feeOnly.text,/반납 대여소/);
  assert.doesNotMatch(feeOnly.text,/완료/);
});

test("RPT-06·10 대기 중 자동 재확인 예상 시각과 수동 조회 안내는 수락·거절 후 제거", () => {
  const pending = result(202,pendingDecision);
  assert.match(pending.text,/서버.*자동.*약 20분/);
  assert.match(pending.text,/상세 새로고침/);
  assert.doesNotMatch(pending.text,/최대|이내|보장/);
  const rejected = {...pendingDecision,status:"RECEIVED",decisionStatus:"REJECTED",rentalResult:"REJECTED",rejectCode:"STATION_NOT_FOUND"};
  for (const response of [accepted,rejected]) assert.doesNotMatch(result(200,response).text,/20분|확인 중/);
});

test("RPT-05·09 반납 보정 이외의 처리에는 반납 대여소를 요구하지 않음", () => {
  const body = {version:11,decision:"CORRECTION",handlingMethod:"END_AND_INSPECT"};
  const receipt = reportOutcome({...detail,...tempLock},body,202,pendingDecision,"002").receipt;
  const settled = {...detail,...tempLock,version:13,decisions:[{...accepted,...body,returnStationId:null,resultDetail:null}]};
  assert.ok(validDetail(settled,reportId,"002"));
  assert.ok(reflectsReceipt(settled,receipt));
});

test("RPT-05·09 불일치 시 최초 요청과 이력·대여 결과를 읽기 전용으로 구분", () => {
  const receipt = result(202,pendingDecision).receipt;
  for (const [history,rental] of [[otherStation,otherStation],[stationId,otherStation],[otherStation,stationId],
    [stationId,null],[null,stationId]]) {
    const row = correctionHistory(history,rental);
    row.decisions[0].memo = "비교에서 제외";
    assert.deepEqual(stationComparison(row,reportId,"002",receipt),{
      reportId, decisionId:accepted.decisionId, requested:stationId, history, rental,
    });
    assert.equal(reflectsReceipt(row,receipt),false);
  }
  const row = correctionHistory(stationId,stationId);
  assert.equal(stationComparison(row,reportId,"002",receipt),undefined);
  Object.assign(row.decisions[0],{decisionStatus:"REJECTED",resultDetail:{rental:{status:"ENDED",returnStationId:otherStation}}});
  assert.equal(stationComparison(row,reportId,"002",receipt),undefined);
});

test("RPT-05·09 관할·신고·버전·결정이 불확실하면 대조 정보 비공개", () => {
  const receipt = result(202,pendingDecision).receipt;
  const row = correctionHistory(otherStation,otherStation);
  const [entry] = row.decisions;
  for (const patch of [{decisionId:reportId},{version:14},{reportId:accepted.decisionId},{decision:"SITE_CHECK"},
    {handlingMethod:"END_NO_CHARGE"},{decisionStatus:"REJECTED"},{returnStationId:"003-"+reportId}])
    assert.equal(stationComparison(row,reportId,"002",{...receipt,...patch}),undefined);
  assert.equal(stationComparison(row,accepted.decisionId,"002",receipt),undefined);
  assert.equal(stationComparison(row,reportId,"002"),undefined);
  for (const changed of [{...row,decisions:[entry,entry]}, {...row,decisions:null},
    correctionHistory("003-"+reportId,otherStation),correctionHistory(otherStation,"003-"+reportId),
    correctionHistory("invalid",otherStation),correctionHistory(otherStation,"invalid")])
    assert.equal(stationComparison(changed,reportId,"002",receipt),undefined);
});

const feeReceipt = {rentalResult:"FIX_ACCEPTED",resultDetail:{fee:{feeRevision:2,isFeeChanged:true}}};
const theftRental = {...accepted.resultDetail.rental,endReason:"THEFT_CONVERTED",returnStationId:null};
const theftReceipt = {rentalResult:"FIXED",resultDetail:{rental:theftRental}};
function returnHistory(response) {
  const row = correctionHistory(stationId,stationId);
  Object.assign(row.decisions[0],response);
  return row;
}

for (const [name,response] of [["요금 차수만 있는 정정 접수",feeReceipt],["반납처 없는 도난 전환",theftReceipt]]) {
  test("RPT-05·09 "+name+" 이후 202 재조회와 재진입에서 상세·답변 유지", () => {
    const row = returnHistory(response);
    const pending = result(202,pendingDecision).receipt;
    assert.ok(validDetail(row,reportId,"002"));
    assert.ok(sameTarget(row,row,"002"));
    assert.ok(reflectsReceipt(row));
    assert.ok(reflectsReceipt(row,pending));
    assert.equal(stationComparison(row,reportId,"002",pending),undefined);
    assert.deepEqual(optionsFor(row),[]);
    assert.deepEqual(reportBody(row,reply),{version:row.version,publicReply:"접수했습니다."});
    row.decisions[0].returnStationId = otherStation;
    assert.equal(reflectsReceipt(row,pending),false);
    row.decisions[0].returnStationId = null;
    assert.equal(validDetail(row,reportId,"002"),false);
    assert.equal(reflectsReceipt(row,pending),false);
  });

  test("RPT-06·10 "+name+" 즉시 수락은 반납처 확정과 구분", () => {
    const saved = result(200,{...accepted,...response});
    assert.ok(saved.warning);
    assert.match(saved.text,response === feeReceipt ? /정정 접수.*반납 대여소/ : /도난 전환/);
    assert.doesNotMatch(saved.text,/보정이 완료/);
    assert.ok(reflectsReceipt(returnHistory(response),saved.receipt));
    assert.equal(saved.receipt.returnStationId,stationId);
  });
}

test("RPT-05·09 도난 이외 종료·수락 결과 누락·잘못된 차수는 예외로 인정하지 않음", () => {
  const pending = result(202,pendingDecision).receipt;
  for (const response of [
    ...[{endReason:"ADMIN_RETURN"},{endReason:null},{returnStationId:undefined},
      {returnStationId:otherStation},{status:"IN_USE"}].map(patch =>
      ({rentalResult:"FIXED",resultDetail:{rental:{...theftRental,...patch}}})),
    {rentalResult:"FIXED",resultDetail:feeReceipt.resultDetail},
    {rentalResult:"FIX_ACCEPTED",resultDetail:null},
    {rentalResult:"FIX_ACCEPTED",resultDetail:{fee:{feeRevision:0}}},
    {rentalResult:"FIX_ACCEPTED",resultDetail:{...feeReceipt.resultDetail,rental:{status:"ENDED",returnStationId:otherStation}}},
  ]) {
    const row = returnHistory(response);
    assert.equal(validDetail(row,reportId,"002"),false);
    assert.equal(reflectsReceipt(row,pending),false);
    assert.throws(()=>result(200,{...accepted,...response}));
  }
});

for (const [kind,exception,note] of [
  ["FIX_ACCEPTED",feeReceipt,/정정 접수 · 반납처 미확인/],
  ["THEFT_CONVERTED",theftReceipt,/도난 전환 · 반납처 미기록/],
]) {
  const submitted = {...correction,publicReply:"보정을 요청했습니다."};
  const response = {...accepted,...exception,publicReply:submitted.publicReply,repliedAt:stamp};
  const save = (body,patch = {}) => reportOutcome(detail,body,200,{...response,...patch},"002");

  test("D-RPT-26 "+kind+" 최신 답변이 달라지면 반납처 안내와 변경 경고를 분리", () => {
    const saved = save(submitted,{publicReply:"다른 관리자의 최신 답변"});
    assert.match(saved.text,note);
    assert.doesNotMatch(saved.text,/최신 공개 답변/);
    assert.match(saved.replyWarning,/최신 공개 답변/);
    assert.ok(reflectsReceipt(returnHistory(exception),saved.receipt));
    assert.deepEqual(saved.receipt,save(correction).receipt);
  });

  test("D-RPT-26 "+kind+" 제출 답변과 시각이 확인되면 반납처 안내만 유지", () => {
    const saved = save(submitted);
    assert.match(saved.text,note);
    assert.equal(saved.replyWarning,undefined);
    assert.doesNotMatch(saved.text,/최신 공개 답변/);
  });

  test("D-RPT-26 "+kind+" 미제출 시 서버에 기존 공개 답변이 있어도 경고 없음", () => {
    const saved = save(correction,{publicReply:"기존 공개 답변"});
    assert.match(saved.text,note);
    assert.equal(saved.replyWarning,undefined);
    assert.doesNotMatch(saved.text,/최신 공개 답변/);
  });

  test("D-RPT-26 "+kind+" 응답 답변 누락 또는 시각 누락·오류는 재확인 안내", () => {
    for (const patch of [{publicReply:null},{publicReply:undefined},{repliedAt:null},{repliedAt:undefined},{repliedAt:"invalid"}]) {
      const saved = save(submitted,patch);
      assert.match(saved.text,note);
      assert.match(saved.replyWarning,/최신 공개 답변/);
    }
  });
}

test("D-RPT-26 변경 경고가 반납처 불일치와 잘못된 결정 응답을 가리지 않음", () => {
  const body = {...correction,publicReply:"보정을 요청했습니다."};
  const response = {...accepted,publicReply:"다른 관리자의 최신 답변",repliedAt:stamp};
  const rental = {...theftRental,returnStationId:otherStation};
  assert.throws(()=>reportOutcome(detail,body,200,{...response,resultDetail:{rental}},"002"),
    error => error.receipt?.returnStationId === stationId);
  assert.throws(()=>reportOutcome(detail,body,200,{...response,...feeReceipt,decisionId:null},"002"));
});
