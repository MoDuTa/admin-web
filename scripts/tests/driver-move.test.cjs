/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { requestId } = require("../../src/lib/admin/client.ts");
const { requestFor } = require("../../src/lib/admin/commands.ts");
const { fieldCommands } = require("../../src/lib/admin/field.ts");
const { moveDriver } = require("../../src/lib/admin/driver-move.ts");

const profile = { context:"test", tenantId:"007", roleCode:"TENANT_GENERAL", sessionType:"NORMAL" };
const original = {driverId:requestId(),driverName:"이기사",centerId:requestId(),accountStatus:"ACTIVE",
  lockStatus:"NORMAL",isWorking:false,normalLoad:0,brokenLoad:0,extraCapacity:15};
const target = { centerId:requestId(),centerName:"강변센터",address:"강변로 2",useStatus:"ENABLED",
  latitude:37,longitude:127,regions:[],stations:[],drivers:[] };
const assigned = {driverId:original.driverId,centerId:target.centerId};
const page = (data, nextCursor=null) => ({ httpStatus:200,data,page:{size:50,nextCursor} });

function setup(t, pages, center=target, result=assigned) {
  const calls = [];
  const controller = new AbortController();
  t.mock.method(globalThis,"fetch",async (url, input) => {
    assert.equal(url,"/internal/admin/run");
    assert.equal(input.cache,"no-store");
    const { context, command, ...args } = JSON.parse(input.body);
    assert.equal(context,profile.context);
    const request = requestFor(fieldCommands[command],profile,args);
    calls.push(request);
    if (command==="centerDetail") return Response.json({httpStatus:200,data:center});
    if (command==="driverCenter") return Response.json({httpStatus:200,data:result});
    assert.equal(command,"fieldDrivers");
    const next = pages.shift();
    assert.ok(next,"unexpected driver page");
    return typeof next==="function" ? next() : Response.json(next);
  });
  const before = globalThis.window;
  globalThis.window = {dispatchEvent(){}};
  t.after(()=>{ if (before===undefined) delete globalThis.window; else globalThis.window=before; });
  return {calls,controller,move:(row=original)=>moveDriver(profile,row,target,controller.signal)};
}

test("기사 소속 변경 직전 센터와 필터 없는 목록에서 같은 이름의 다른 기사를 건너뛰고 커서 다음 쪽의 대상만 변경",async t=>{
  const other = {...original,driverId:requestId()};
  const {calls,move}=setup(t,[page([other],"cursor+/="),page([original])]);
  await move();
  assert.deepEqual(calls.map(c=>c.path),[
    "/admin/field-ops/centers/"+target.centerId,
    "/admin/field-ops/drivers?size=50",
    "/admin/field-ops/drivers?size=50&cursor=cursor%2B%2F%3D",
    "/admin/field-ops/drivers/"+original.driverId+"/center",
  ]);
  assert.deepEqual(calls.map(c=>c.method),["GET","GET","GET","PATCH"]);
  assert.ok(calls.every(c=>c.tenantId===profile.tenantId));
  assert.deepEqual(calls.at(-1).body,{centerId:target.centerId});
});

test("미배정 기사 최초 소속 저장 시 명시적인 null만 미배정으로 취급",async t=>{
  const row={...original,centerId:null};
  const {calls,move}=setup(t,[page([row])]);
  await move(row);
  assert.equal(calls.at(-1).method,"PATCH");
});

for (const [name,changes] of [
  ["다른 관리자가 이미 소속 변경",{centerId:requestId()}],
  ["다른 관리자가 같은 새 센터로 변경",{centerId:target.centerId}],
  ["업무 시작",{isWorking:true}],
  ["정상 적재 시작",{normalLoad:1,extraCapacity:14}],
  ["고장 적재 시작",{brokenLoad:1,extraCapacity:14}],
  ["기사 중지 처리",{accountStatus:"STOPPING"}],
  ["중지 잠금",{lockStatus:"STOP_PENDING"}],
  ["소속 누락",{centerId:undefined}],
  ["적재 응답 손상",{extraCapacity:14}],
]) test("저장 직전 "+name+" 시 PATCH 차단",async t=>{
  const {calls,move}=setup(t,[page([{...original,...changes}])]);
  await assert.rejects(move(),/기사/);
  assert.deepEqual(calls.map(c=>c.method),["GET","GET"]);
});

for (const [name,pages] of [
  ["대상 누락",[page([{...original,driverId:requestId()}])]],
  ["잘못된 성공 상태",[{...page([original]),httpStatus:201}]],
  ["페이지 누락",[{httpStatus:200,data:[original]}]],
  ["대상 중복",[page([original,original])]],
  ["커서 반복",[page([{...original,driverId:requestId()}],"next"),page([{...original,driverId:requestId()}],"next")]],
  ["조회 실패",[()=>Response.json({message:"일시 오류"},{status:503})]],
]) test("기사 재조회 "+name+" 시 PATCH 0건",async t=>{
  const {calls,move}=setup(t,pages);
  await assert.rejects(move(),/기사|일시 오류/);
  assert.equal(calls.filter(c=>c.method==="PATCH").length,0);
  assert.equal(pages.length,0);
});

test("센터 중지 또는 식별자 불일치 시 기사 변경 차단",async t=>{
  const center={...target,useStatus:"DISABLED"};
  const {calls,move}=setup(t,[],center);
  await assert.rejects(move(),/센터/);
  Object.assign(center,{useStatus:"ENABLED",centerId:requestId()});
  await assert.rejects(move(),/센터/);
  assert.deepEqual(calls.map(c=>c.method),["GET","GET"]);
});

test("화면 이탈 후 도착한 기사 응답으로 PATCH하지 않음",async t=>{
  const {calls,move,controller}=setup(t,[()=>{
    controller.abort();
    return Response.json(page([original]));
  }]);
  await assert.rejects(move());
  assert.deepEqual(calls.map(c=>c.method),["GET","GET"]);
});

test("다른 기사 저장 응답을 현재 기사 변경 완료로 표시하지 않음",async t=>{
  const {calls,move}=setup(t,[page([original])],target,{...assigned,driverId:requestId()});
  await assert.rejects(move(),/처리 결과/);
  assert.equal(calls.filter(c=>c.method==="PATCH").length,1);
});
