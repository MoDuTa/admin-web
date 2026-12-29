/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { requestId } = require("../../src/lib/admin/client.ts");
const { login } = require("../../src/lib/admin/session.ts");
const { staffRequest, staffReceipt } = require("../../src/lib/admin/accounts.ts");
const { staffRecovery, runWithReceipt } = require("../../src/lib/admin/staff-recovery.ts");
const { ApiError } = require("../../src/lib/admin/gateway.ts");

async function setup(t) {
  const origin = "http://127.0.0.1:3000";
  const prior = process.env;
  process.env = {...prior, ADMIN_WEB_LOCAL_MODE:"true", ADMIN_WEB_ORIGIN:origin, MODUTA_GATEWAY_URL:"http://127.0.0.1:8080"};
  for (const k of Object.keys(process.env)) if (k.startsWith("ADMIN_SESSION_")) delete process.env[k];
  t.after(()=>{process.env=prior;});
  let now = Date.now();
  t.mock.method(Date,"now",()=>now);
  const state = {tenant:"007", reads:0, writes:0, result:"NOT_RECEIVED"};
  const accountId = requestId();
  const reply = (result=state.result) => ({httpStatus:200,data:{result,...(result==="DONE" && {accountId,loginId:"issued"})}});
  t.mock.method(global,"fetch",async url=>{
    if (url.endsWith("/logins/admin")) return Response.json({data:{
      roleCode:"TENANT_MASTER",tenantId:state.tenant,sessionType:"NORMAL",isChangeRequired:false,isReadyPending:false,
      accessToken:"fixture-access",refreshToken:"fixture-refresh",accessExpiresAt:new Date(now+600000).toISOString(),
      sessionAbsoluteExpiresAt:new Date(now+3600000).toISOString(),
    }});
    assert.ok(url.includes("/admin/account/staff-requests/"));
    state.reads++;
    if (state.pause) await state.pause;
    return state.fail ? Response.json({code:"ACC_RESULT_UNCONFIRMED"},{status:503}) : Response.json(reply());
  });
  const who = requestId();
  async function actor(loginId=who,tenant="007") {
    state.tenant = tenant;
    const {id,profile} = await login("",{loginId,password:"fixture"});
    const send = (spec,run)=>runWithReceipt(id,profile,spec.command,spec.args,run);
    const recover = (extra={})=>staffRecovery(id,profile,{group:"adminStaff",...extra});
    return {send,recover,check:(spec,result,run)=>send(spec.check,run ?? (async()=>reply(result))),
      lost:spec=>send(spec,async()=>{state.writes++;throw new ApiError(503,"ACC_RESULT_UNCONFIRMED");})};
  }
  const fields = {name:"테스트",phone:"01000000000",reason:"요청 사유입니다"};
  const make = (group="driver",action="Issue",targetId=accountId) =>
    staffRequest(group,action,action==="Issue"?undefined:group==="driver"?{driverId:targetId}:{accountId:targetId},fields,requestId());
  const a = make();
  const key = a.args.body.issueRequestId;
  const user = await actor();
  await assert.rejects(user.lost(a),{status:503});
  return {state,accountId,user,actor,who,a,key,make,advance:ms=>{now+=ms;},reply};
}

test("미접수 기사를 보존하면서 별도 관리자 발급·확인, 원 요청 번호와 원문으로만 재제출",async t=>{
  const {user,a,key,make,state} = await setup(t);
  const b = make("adminStaff");
  await assert.rejects(user.lost(b),{status:409});
  await user.check(a,"NOT_RECEIVED");
  await assert.rejects(user.lost(b),{status:503});
  await user.check(b,"DONE");
  await user.recover({confirm:b.args.body.issueRequestId});
  const restored = await user.recover();
  assert.equal(restored.pending.requestId,key);
  assert.deepEqual(staffReceipt(restored.pending),a.check);
  await assert.rejects(user.lost(make()),{status:409});
  await assert.rejects(user.lost({...a,args:{...a.args,body:{...a.args.body,name:"다른이름"}}}),{code:"ADMIN_STAFF_INPUT"});
  await assert.rejects(user.lost(a),{status:503});
  assert.equal(state.writes,3);
});

test("서로 다른 대상의 교체·재발급은 분리하고 동일 대상은 변경 종류가 달라도 차단",async t=>{
  const {user,a,make,state} = await setup(t);
  await user.check(a,"NOT_RECEIVED");
  const b=make("adminStaff","Replace");
  await assert.rejects(user.lost(b),{status:503});
  await user.check(b,"NOT_RECEIVED");
  await assert.rejects(user.lost(make("adminStaff","Reissue")),{status:409});
  const c=make("adminStaff","Reissue",requestId());
  await assert.rejects(user.lost(c),{status:503});
  await user.check(c,"PROCESSING");
  await assert.rejects(user.lost(c),{status:409});
  assert.equal(state.writes,3);
});

test("60초 경과만으로 종료 불가, 재조회 장애·처리 중은 번호 유지, 늦은 완료 우선",async t=>{
  const {user,a,key,advance,state} = await setup(t);
  const close = () => user.recover({end:key});
  await user.check(a,"NOT_RECEIVED");
  await assert.rejects(close(),{code:"ADMIN_STAFF_WAIT"});
  advance(61000);
  state.fail=true;
  await assert.rejects(close(),{status:503});
  await assert.rejects(user.lost(a),{status:409});
  assert.equal((await user.recover()).pending.requestId,key);
  state.fail=false;
  await user.check(a,"NOT_RECEIVED");
  state.result="PROCESSING";
  await assert.rejects(close(),{status:409});
  await assert.rejects(user.lost(a),{status:409});
  await user.check(a,"DONE");
  await assert.rejects(close(),{status:409});
  await user.recover({confirm:key});
  assert.equal((await user.recover()).pending,null);
  assert.equal(state.reads,2);
});

test("처음 입력을 잊은 경우 두 번째 미접수 응답으로 복구 종료, 이전 탭 재전송 차단",async t=>{
  const {user,a,key,advance,state,actor,who} = await setup(t);
  advance(61000);
  await assert.rejects(user.recover({end:key}),{status:409});
  await user.check(a,"NOT_RECEIVED");
  for (const other of [await actor(requestId()), await actor(who,"008")]) {
    assert.equal((await other.recover()).pending,null);
    await assert.rejects(other.recover({end:key}),{status:409});
  }
  const next = await actor();
  assert.equal((await next.recover({end:key})).pending,null);
  assert.equal(state.reads,1);
  await assert.rejects(user.lost(a),{status:409});
  await assert.rejects(user.recover({end:key}),{status:409});
  assert.equal(state.writes,1);
});

test("진행 중인 재조회와 종료 경합에서 뒤늦은 완료를 덮어쓰지 않음",async t=>{
  const {user,a,key,advance,state,reply} = await setup(t);
  await user.check(a,"NOT_RECEIVED");
  advance(61000);
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  const checking = user.check(a,"DONE",async()=>{ started.resolve();await gate.promise;return reply("DONE"); });
  await started.promise;
  try {
    await assert.rejects(user.recover({end:key}),{status:409});
    await assert.rejects(user.lost(a),{status:409});
  } finally { gate.resolve(); }
  await checking;
  await user.recover({confirm:key});
  assert.equal(state.writes,1);
});

test("기존 재발급 재제출 중 다른 재발급과 충돌하면 원 요청을 재조회할 수 있다",async t=>{
  const {user,a,make} = await setup(t);
  await user.check(a,"NOT_RECEIVED");
  const change=make("adminStaff","Reissue");
  await assert.rejects(user.lost(change),{status:503});
  await user.check(change,"NOT_RECEIVED");
  await assert.rejects(user.send(change,async()=>{ throw new ApiError(409,"ACC_REISSUE_IN_PROGRESS"); }),{status:409});
  const history=await user.recover();
  const key=change.args.body.changeRequestId;
  assert.equal(history.pending.requestId,key);
  assert.ok(!history.absent.includes(key));
  await assert.rejects(user.lost(change),{status:409});
  await user.check(change,"DONE");
  await user.recover({confirm:key});
  assert.equal((await user.recover()).pending.requestId,a.args.body.issueRequestId);
});
