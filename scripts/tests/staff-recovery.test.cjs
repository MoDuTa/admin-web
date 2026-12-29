/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { requestId } = require("../../src/lib/admin/client.ts");
const { login } = require("../../src/lib/admin/session.ts");
const { staffRequest, staffReceipt } = require("../../src/lib/admin/accounts.ts");
const { staffRecovery, runWithReceipt } = require("../../src/lib/admin/staff-recovery.ts");
const { snapshot, staffSlot } = require("../../src/lib/admin/session-store.ts");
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
    const slot = staffSlot((await snapshot(id)).value.staffOwner,"adminStaff");
    return {send,recover,slot,check:(spec,result,run)=>send(spec.check,run ?? (async()=>reply(result))),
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

function issued(driverId) {
  return {httpStatus:200,data:{driverId,loginId:"driver.test",result:"ISSUED",
    temporaryPassword:"fixture",temporaryExpiresAt:"2027-01-01T00:00:00Z"}};
}

async function pendingWrite(user,a,accountId) {
  const started=Promise.withResolvers(), gate=Promise.withResolvers();
  const writing=user.send(a,async()=>{
    started.resolve();
    await gate.promise;
    return issued(accountId);
  });
  await started.promise;
  return {writing,finish:gate.resolve};
}

test("다른 탭의 완료 확인 뒤에는 원 번호만 원래 기한까지 남기고 조회·재제출을 전송 전에 차단",async t=>{
  const {a,user,actor,key,make,accountId,state,advance,who}=await setup(t);
  await user.check(a,"NOT_RECEIVED");
  const other=await actor();
  await other.send(a,async()=>issued(accountId));
  const until=(await other.slot.read()).value.entries[0].until;
  advance(40000);
  await other.recover({confirm:key});
  const ledger=(await user.slot.read()).value;
  assert.deepEqual(ledger,{entries:[],ended:[{requestId:key,until}],until});
  await assert.rejects(user.lost(a),{code:"ADMIN_STAFF_ENDED"});
  await assert.rejects(user.check(a,"NOT_RECEIVED",async()=>assert.fail("late lookup")),{code:"ADMIN_STAFF_ENDED"});
  assert.equal(state.writes,1);
  for (const isolated of [await actor(requestId()),await actor(who,"008")])
    await assert.rejects(isolated.lost(a),{status:503});
  const fresh=make();
  await assert.rejects(user.lost(fresh),{status:503});
  assert.equal((await user.recover()).pending.requestId,fresh.args.body.issueRequestId);
});

test("완료 번호가 섞인 복구 기록에서 각 기한이 지난 번호만 정리하고 마지막 키를 만료",async t=>{
  const {a,user,actor,key,make,advance}=await setup(t);
  await user.check(a,"DONE");
  await user.recover({confirm:key});
  advance(60000);
  const b=make();
  await assert.rejects(user.lost(b),{status:503});
  advance(24*3600000-60000);
  const next=await actor();
  await next.check(b,"DONE");
  await next.recover({confirm:b.args.body.issueRequestId});
  const ledger=(await next.slot.read()).value;
  assert.deepEqual(ledger.ended,[{requestId:b.args.body.issueRequestId,until:Date.now()+60000}]);
  advance(60000);
  assert.equal(await next.slot.read(),undefined);
  await assert.rejects(next.lost(make()),{status:503});
});

test("진행 중 업무가 60초를 넘어도 소유권만 갱신하고 마지막 결과 저장 뒤 갱신을 중단",async t=>{
  const {user,actor,a,key,advance,accountId}=await setup(t);
  const other=await actor();
  await user.check(a,"NOT_RECEIVED");
  t.mock.timers.enable({apis:["setTimeout"]});
  const tick=async ms=>{
    advance(ms);
    t.mock.timers.tick(ms);
    await new Promise(resolve=>setImmediate(resolve));
  };
  const {writing,finish}=await pendingWrite(user,a,accountId);
  const initial=(await user.slot.read()).value;
  try {
    for (let i=0;i<4;i++) await tick(20000);
    const renewed=(await user.slot.read()).value;
    assert.ok(renewed.entries[0].busyUntil>Date.now());
    assert.equal(renewed.until,initial.until);
    await assert.rejects(other.check(a,"NOT_RECEIVED",async()=>assert.fail("active lookup")),{code:"ADMIN_STAFF_PENDING"});
    await assert.rejects(other.lost(a),{status:409});
  } finally { finish(); await writing; }
  await user.recover({confirm:key});
  const done=await user.slot.read();
  await tick(60000);
  assert.equal((await user.slot.read()).raw,done.raw);
});

test("서버 일시 정지로 기한이 지나 미접수 조회가 먼저 끝나도 같은 제출의 확정 성공을 복원",async t=>{
  const {user,actor,a,key,advance,accountId}=await setup(t);
  await user.check(a,"NOT_RECEIVED");
  const other=await actor();
  const {writing,finish}=await pendingWrite(user,a,accountId);
  advance(61000); // Process was suspended. No timer ticks.
  await other.check(a,"NOT_RECEIVED");
  finish();
  assert.equal((await writing).httpStatus,200);
  assert.ok(!(await user.recover()).absent);
  await user.recover({confirm:key});
  await assert.rejects(other.lost(a),{code:"ADMIN_STAFF_ENDED"});
});

test("같은 제출의 성공이 먼저 기록되면 이미 시작한 늦은 미접수 조회는 완료를 되돌리지 못함",async t=>{
  const {user,actor,a,key,advance,accountId,reply}=await setup(t);
  const other=await actor();
  await user.check(a,"NOT_RECEIVED");
  const {writing,finish}=await pendingWrite(user,a,accountId);
  advance(61000);
  const started=Promise.withResolvers(),gate=Promise.withResolvers();
  const lookup=other.check(a,"NOT_RECEIVED",async()=>{started.resolve();await gate.promise;return reply();});
  await started.promise;
  finish();
  try {
    assert.equal((await writing).httpStatus,200);
    await user.recover({confirm:key});
  } finally { gate.resolve(); }
  await assert.rejects(lookup,{code:"ADMIN_STAFF_PENDING"});
  await assert.rejects(other.lost(a),{code:"ADMIN_STAFF_ENDED"});
});

test("갱신이 끊겨 복구 후 같은 번호를 새로 제출하면 이전 제출의 지연 성공은 새 상태를 덮지 않음",async t=>{
  const {user,actor,a,key,advance,accountId}=await setup(t);
  const other=await actor();
  await user.check(a,"NOT_RECEIVED");
  const {writing,finish}=await pendingWrite(user,a,accountId);
  advance(61000);
  await other.check(a,"NOT_RECEIVED");
  await assert.rejects(other.lost(a),{status:503});
  const before=await other.slot.read();
  finish();
  await assert.rejects(writing,{code:"ADMIN_STAFF_PENDING"});
  assert.equal((await other.slot.read()).raw,before.raw);
  await assert.rejects(other.recover({confirm:key}),{status:409});
});

test("저장소 장애로 완료 기록에 실패하면 확정 처리하지 않고 접수 결과 재확인",async t=>{
  const {user,a,key,accountId,advance}=await setup(t);
  await user.check(a,"NOT_RECEIVED");
  const {writing,finish}=await pendingWrite(user,a,accountId);
  process.env.ADMIN_SESSION_REDIS_HOST="incomplete";
  try {
    finish();
    await assert.rejects(writing,{status:503});
  } finally { delete process.env.ADMIN_SESSION_REDIS_HOST; }
  await assert.rejects(user.recover({confirm:key}),{status:409});
  advance(61000);
  await user.check(a,"DONE");
  await user.recover({confirm:key});
});

test("같은 대상의 교체·재발급은 완료 번호만 차단하고 새 번호는 정상 처리",async t=>{
  const {a,user,actor,make,key,state}=await setup(t);
  await user.check(a,"DONE");
  await user.recover({confirm:key});
  const next=await actor();
  for (const action of ["Replace","Reissue"]) {
    const change=make("adminStaff",action);
    await assert.rejects(user.lost(change),{status:503});
    await user.check(change,"NOT_RECEIVED");
    await next.check(change,"DONE");
    assert.equal((await user.check(change,"PROCESSING")).data.result,"PROCESSING");
    assert.equal((await user.slot.read()).value.entries[0].state,"done");
    await assert.rejects(user.check(change,"NOT_RECEIVED"),{code:"ADMIN_RESPONSE"});
    await next.recover({confirm:change.args.body.changeRequestId});
    await assert.rejects(user.lost(change),{code:"ADMIN_STAFF_ENDED"});
    assert.deepEqual(await user.recover(),{pending:null});
  }
  assert.equal(state.writes,3);
  const done=(await user.slot.read()).value;
  assert.equal(done.ended.length,3);
  for (const marker of done.ended) assert.deepEqual(Object.keys(marker).sort(),["requestId","until"]);
});

test("미접수 종료가 확정된 후 이전 제출의 지연 성공은 복구 기록을 되살리지 않는다",async t=>{
  const {a,user,actor,key,advance,accountId}=await setup(t);
  const other=await actor();
  await user.check(a,"NOT_RECEIVED");
  const {writing,finish}=await pendingWrite(user,a,accountId);
  advance(61000);
  await other.check(a,"NOT_RECEIVED");
  await other.recover({end:key});
  const before=await other.slot.read();
  finish();
  await assert.rejects(writing,{code:"ADMIN_STAFF_PENDING"});
  assert.equal((await other.slot.read()).raw,before.raw);
  assert.deepEqual(await user.recover(),{pending:null});
  await assert.rejects(user.lost(a),{code:"ADMIN_STAFF_ENDED"});
});
