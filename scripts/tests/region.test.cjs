/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { gateway } = require("../../src/lib/admin/gateway.ts");
const { requestFor } = require("../../src/lib/admin/commands.ts");
const { registry } = require("../../src/lib/admin/registry.ts");
const { RegionalRequests } = require("../../src/lib/admin/region.ts");
const { call, RequestError } = require("../../src/lib/admin/client.ts");
const { collectStations } = require("../../src/lib/admin/stations.ts");

const tenant = {context:"local",sessionType:"NORMAL",roleCode:"TENANT_GENERAL",tenantId:"001"};
const central = {...tenant,tenantId:null,context:"central",roleCode:"CENTRAL_MASTER"};
const failure = (status,code) => new RequestError("test",code,status);

function gatewayFixture(t, status, code) {
  const keys = {ADMIN_WEB_LOCAL_MODE:"false", MODUTA_GATEWAY_URL:"http://gateway.central:8080"};
  for (const [key,value] of Object.entries(keys)) {
    const old = process.env[key];
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
    process.env[key] = value;
  }
  return t.mock.method(globalThis,"fetch",async () => Response.json(
    code ? {code,requestId:"local-check",message:"업무 대상을 찾을 수 없습니다."} : {data:[]}, {status}));
}

test("ACTIVE 지역의 목록은 단 한 번 지역 경로에 전달",async t=>{
  const stub = gatewayFixture(t,200);
  const result = await gateway(requestFor(registry.stationList,tenant,{}));
  assert.equal(result.httpStatus,200);
  const [url,args] = stub.mock.calls[0].arguments;
  assert.equal(url,"http://gateway.central:8080/api/admin/station/stations");
  assert.equal(args.headers.get("X-Tenant-ID"),"001");
  assert.equal(stub.mock.callCount(),1);
});

for (const [status,code,pattern,stop] of [
  [404,"GWY_TENANT_NOT_FOUND",/지자체를 찾을 수 없습니다/,true],
  [410,"GWY_TENANT_REMOVED",/소속 지자체의 운영 상태/,true],
  [404,"GWY_ROUTE_NOT_FOUND",/업무 경로/,false],
  [404,"STN_STATION_NOT_FOUND",/업무 대상을/,false],
  [403,"GWY_FORBIDDEN",/접근 권한/,false],
  [403,"GWY_TENANT_MISMATCH",/지자체와 업무 대상/,false],
  [403,"GWY_READY_CHECK_PENDING",/준비 확인/,false],
  [503,"GWY_UPSTREAM_UNAVAILABLE",/일시적/,false],
  [504,"GWY_UPSTREAM_TIMEOUT",/응답이 지연/,false],
  [410,"OTHER_GONE",/업무 대상을/,false],
  [503,"GWY_TENANT_REMOVED",/처리할 수 없습니다/,false],
]) test("지역 상태와 일반 오류 구분 "+status+" "+code,async t=>{
  const stub = gatewayFixture(t,status,code);
  const stopped = [];
  const region = new RegionalRequests("001",false,message=>stopped.push(message));
  const read = () => region.run(false,undefined,()=>gateway(requestFor(registry.stationList,tenant,{})));
  await assert.rejects(read(),{status,code,message:pattern,requestId:"local-check"});
  assert.equal(stopped.length,stop?1:0);
  if (stop) {
    assert.doesNotMatch(stopped[0],/다른 지자체|로그인|철거/);
    await assert.rejects(read(),{name:"AbortError"});
  } else assert.equal(await region.run(false,undefined,async()=>1),1);
  assert.equal(stub.mock.callCount(),1);
});

test("행안부 신고 인계도 지역 경로, 410에서 시민용 경로로 전환하지 않음",async t=>{
  const stub = gatewayFixture(t,410,"GWY_TENANT_REMOVED");
  await assert.rejects(gateway(requestFor(registry.endedReportList,central,{tenantId:"001"})),{message:/다른 지자체/});
  assert.equal(stub.mock.callCount(),1);
  const [url,options]=stub.mock.calls[0].arguments;
  assert.equal(url,"http://gateway.central:8080/api/central/report/reports");
  assert.equal(options.headers.get("X-Tenant-ID"),"001");
});

test("STN-04 전체 지도 도중 410에서 커서 진행과 추가 상세 요청을 중단",async()=>{
  const region = new RegionalRequests("001",false,()=>{});
  const cursors=[], seen=[];
  const load = cursor => region.run(false,undefined,async()=>{
    cursors.push(cursor);
    if (cursor) throw failure(410,"GWY_TENANT_REMOVED");
    return {httpStatus:200,data:[{stationId:"A"}],page:{size:100,nextCursor:"two"}};
  });
  await assert.rejects(collectStations(load,()=>true,new AbortController().signal,rows=>seen.push(rows.length)),
    {status:410,code:"GWY_TENANT_REMOVED"});
  assert.deepEqual(seen,[1]);
  await assert.rejects(load(),{name:"AbortError"});
  assert.deepEqual(cursors,[undefined,"two"]);
});

test("차단과 겹친 쓰기는 미확인으로 안내하고 뒤늦은 성공을 버림",async()=>{
  const notices=[];
  const region=new RegionalRequests("001",false,msg=>notices.push(msg));
  const pending=Promise.withResolvers();
  const write=region.run(true,undefined,()=>pending.promise);
  await assert.rejects(region.run(false,undefined,async()=>{throw failure(404,"GWY_TENANT_NOT_FOUND");}),{status:404});
  pending.resolve({data:{saved:true}});
  await assert.rejects(write,{name:"AbortError"});
  assert.equal(notices.length,1);
  assert.match(notices[0],/변경 결과를 확인할 수 없습니다/);
  await assert.rejects(region.run(true,undefined,()=>assert.fail("재전송")),{name:"AbortError"});
});

test("지자체 선택 변경 후 늦게 도착한 오류와 성공은 새 화면에 영향을 주지 않음",async()=>{
  const old = new RegionalRequests("001",true,()=>assert.fail("이전 지역 오류 노출"));
  const close=old.mount();
  const success=Promise.withResolvers(), lost=Promise.withResolvers();
  const reads=[old.run(false,undefined,()=>success.promise),old.run(false,undefined,()=>lost.promise)];
  close();
  const current=new RegionalRequests("002",true,()=>assert.fail("다른 지역 차단"));
  lost.reject(failure(410,"GWY_TENANT_REMOVED"));
  success.resolve({data:"old"});
  await Promise.all(reads.map(read=>assert.rejects(read,{name:"AbortError"})));
  assert.equal(await current.run(false,undefined,async()=>"new"),"new");
});

test("개별 조회 취소는 같은 지역을 차단하지 않으며 지역 오류가 로그인을 종료하지 않음",async t=>{
  const saved = global.window;
  const events=[];
  global.window = {dispatchEvent:event=>events.push(event.type),location:{replace:()=>assert.fail("로그인 이동")}};
  t.after(()=>{if(saved===undefined) delete global.window; else global.window=saved;});
  const stopped=[];
  const region=new RegionalRequests("001",true,msg=>stopped.push(msg));
  const profile={...central,region};
  const first = new AbortController();
  first.abort();
  const stub=t.mock.method(globalThis,"fetch",async (url,options)=>{
    const args=JSON.parse(options.body);
    assert.equal(url,"/internal/admin/run");
    assert.equal(args.context,central.context);
    assert.equal(args.region,undefined);
    if (args.command==="centralBikeList") return Response.json({code:"GWY_TENANT_REMOVED"},{status:410});
    return Response.json({data:[],httpStatus:200});
  });
  await assert.rejects(call(profile,"centralBikeList",{tenantId:"001"},first.signal),{name:"AbortError"});
  await assert.rejects(call(profile,"centralBikeList",{tenantId:"002"}),{status:403});
  await assert.rejects(call(profile,"centralBikeList",{tenantId:"001"}),{status:410});
  await assert.rejects(call(profile,"reportSummary",{tenantId:"001"}),{name:"AbortError"});
  assert.deepEqual(events,[]);
  assert.equal(stopped.length,1);
  assert.match(stopped[0],/다른 지자체/);
  assert.deepEqual((await call(central,"centralStaffList")).data,[]);
  assert.deepEqual(events,["moduta-verified"]);
  assert.equal(stub.mock.callCount(),2);
});
