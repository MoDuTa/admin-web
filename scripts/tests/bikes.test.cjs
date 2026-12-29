/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { bikeCommands: assetCommands, deviceFields, bikeRow, bikeDetail, rentalSummary } = require("../../src/lib/admin/bikes.ts");
const { requestFor } = require("../../src/lib/admin/commands.ts");
const { requestId } = require("../../src/lib/admin/client.ts");
const local = { roleCode: "TENANT_GENERAL", tenantId: "007", sessionType: "NORMAL" };
const central = { ...local, roleCode: "CENTRAL_GENERAL", tenantId: null };
const send = (name, args = {}, profile = local) => requestFor(assetCommands[name], profile, args);
const bikeNo = "007-000123";
test("중앙은 선택 지역의 운영 상태만 조회, 소속 관리자는 종류와 미해결 사유도 검색", () => {
  const spec = send("centralBikeList", { tenantId: "008", query: { bikeNo: "123", operationStatus: "ACTIVE" } }, central);
  assert.equal(spec.path, "/central/bike/bikes?bikeNo=123&operationStatus=ACTIVE");
  assert.equal(spec.tenantId, "008");
  assert.throws(() => send("centralBikeList", {}, central));
  assert.throws(() => send("centralBikeList", { tenantId: "007", query: { bikeType: "STANDARD" } }, central));
  assert.throws(() => send("centralBikeDetail", { tenantId: "007", params: { bikeRef: bikeNo } }), { status: 403 });
  assert.equal(send("bikeList", { query: { bikeType: "STANDARD", reasonType: "LTE_FAULT" } }).path,
    "/admin/bike/bikes?bikeType=STANDARD&reasonType=LTE_FAULT");
});

test("자전거 등록 멱등 키, 종류 수정 시 저장 코드와 한글 입력 구분", () => {
  const key = requestId();
  const registration = { body: { bikeType: "일반" }, key };
  assert.equal(send("bikeCreate", registration).key, key);
  assert.throws(() => send("bikeCreate", registration, central), { status: 403 });
  const change = { params: { bikeRef: bikeNo }, body: { expectedBikeType: "STANDARD", bikeType: "전기", changeReason: "오류 정정" } };
  assert.throws(() => send("bikeType", { ...change, body: { ...change.body, expectedBikeType: ["STANDARD"] } }));
  assert.equal(send("bikeType", change).path, "/admin/bike/bikes/" + bikeNo);
  assert.throws(() => send("bikeType", { ...change, body: { ...change.body, operationStatus: "ACTIVE" } }));
});

test("최초 연결, 교체, 사고 단말 영구 차단의 필수값과 허용 필드 분리", () => {
  const key = requestId();
  const bindingId = requestId();
  const device = { deviceId: "dev-1", devicePublicKey: Buffer.alloc(32, 1).toString("base64"), configured: "on" };
  assert.throws(() => deviceFields(null, { ...device, configured: "" }));
  assert.throws(() => deviceFields(null, { ...device, devicePublicKey: "a".repeat(43) + "=" }));
  const initial = deviceFields(null, device);
  assert.deepEqual(initial, { ...device, configured: true, changeKind: "INITIAL" });
  assert.throws(() => deviceFields(bindingId, device));
  const body = deviceFields(bindingId, { ...device, changeKind: "REPLACE", changeReason: "교체" });
  assert.equal(body.expectedBindingId, bindingId);
  const args = { key, params: { bikeNo }, body };
  assert.equal(send("bikeBind", args).path, "/admin/bike/bikes/" + bikeNo + "/device-bindings");
  assert.throws(() => send("bikeBlock", args));
  assert.equal(send("bikeBlock", { ...args, body: { bindingId, incidentKind: "LOST" } }).key, key);
});

test("다른 소속 및 잘못된 자전거 번호, 목록 검색 조건과 커서 경계 차단", () => {
  for (const ref of ["008-000001","007-000000","007-1","other"])
    assert.throws(() => send("bikeDetail",{params:{bikeRef:ref}}));
  for (const query of [{size:0},{size:101},{bikeType:"일반"},{reasonType:"OTHER"},{operationStatus:"RIDING"},
    {bikeNo:"foo"},{cursor:123},{size:1.5},{bikeNo:false}]) assert.throws(() => send("bikeList",{query}));
  assert.equal(send("bikeList",{query:{size:100,cursor:"a+b=="}}).path,"/admin/bike/bikes?size=100&cursor=a%2Bb%3D%3D");
});

test("자산 종류와 상태 응답, 단말 연결 번호 및 현재 연결 대상 일치 확인", () => {
  const bindingId=requestId();
  const binding={bindingId,deviceId:"D",keyState:"CURRENT",boundAt:"2026-12-29T00:00:00Z",expiresAt:null};
  const detail={bikeNo,tenantId:"007",operationStatus:"ACTIVE",bikeType:"ELECTRIC",reasons:[],
    blockableBindings:[binding],currentBindingId:bindingId,replaceableAt:null};
  assert.ok(bikeDetail(detail,"007",bikeNo,false));
  for(const part of [{currentBindingId:null},{blockableBindings:[binding,binding]},{tenantId:"008"},
    {operationStatus:"RENTED"},{bikeType:undefined},{reasons:[null]}])
    assert.equal(bikeDetail({...detail,...part},"007",bikeNo,false),false);
  assert.ok(bikeRow({bikeNo,operationStatus:"INSPECTION",reasons:["BREAKDOWN_REPORT"]},"007",true));
  assert.equal(bikeRow(detail,"008",false),false);
});

test("게이트웨이 전송 전 단말 설정 확인, 교체와 단독 차단, 재전송 키를 검증", () => {
  const device={deviceId:"D",devicePublicKey:Buffer.alloc(32,2).toString("base64"),changeKind:"INITIAL",configured:true};
  const key=requestId(), bindingId=requestId();
  for (const part of [{configured:false},{changeKind:"LOST"},{devicePublicKey:"test"},{deviceId:"D 1"},
    {deviceId:"a".repeat(41)},{expectedBindingId:bindingId}])
    assert.throws(()=>send("bikeBind",{params:{bikeNo},body:{...device,...part},key}));
  assert.throws(()=>send("bikeCreate",{body:{bikeType:"STANDARD"},key}));
  assert.throws(()=>send("bikeBind",{params:{bikeNo},body:device}));
  assert.throws(()=>send("bikeBlock",{params:{bikeNo},body:{bindingId,incidentKind:"REPLACE"},key}));
  assert.equal(send("bikeBind",{params:{bikeNo},body:device,key}).key,key);
});

test("RNT-15·16 준비 중에는 자산 상태나 마지막 좌표로 이용 상태·현재 대여소를 추정하지 않음", () => {
  assert.deepEqual(Object.values(rentalSummary()),Array(3).fill("연동 준비 중"));
  const view=rentalSummary({usageStatus:"RENTED",currentStationId:null,lastLatitude:36,lastLongitude:127},[]);
  assert.equal(view["현재 대여소"],"대여소 밖");
  assert.equal(view["대여 이용 상태"],"RENTED");
  assert.equal(view["최근 1년 상태·대여소 변경 이력"],"0건");
});

test("차단 대상의 연결 상태가 배열이면 단말 차단을 허용할 수 있는 상세로 표시하지 않음", () => {
  const binding={bindingId:requestId(),deviceId:"D1",keyState:"CURRENT",boundAt:"2026-12-29T00:00:00Z",expiresAt:null};
  const detail={bikeNo,tenantId:"007",operationStatus:"ACTIVE",bikeType:"STANDARD",reasons:[],
    currentBindingId:binding.bindingId,replaceableAt:null};
  const previous={...binding,bindingId:requestId(),deviceId:"D0",keyState:"PREVIOUS",expiresAt:"2026-12-29T01:00:00Z"};
  assert.ok(bikeDetail({...detail,blockableBindings:[binding,previous]},"007",bikeNo,false));
  assert.equal(bikeDetail({...detail,blockableBindings:[binding,{...previous,keyState:["PREVIOUS"]}]},"007",bikeNo,false),false);
});

const { bikeAttempt, validBlockReceipt, blockRejected, blockReflected } = require("../../src/lib/admin/bikes.ts");

test("차단 결과 미확인 중 분실 A → 탈취 B는 차단하고 분실 A 재확인에 최초 키 재사용", () => {
  const body={bindingId:requestId(),incidentKind:"LOST"};
  const build=(prior,input=body) => bikeAttempt(prior,local,"bikeBlock",input,{bikeNo},requestId);
  const first=build();
  assert.equal(send("bikeBlock",{params:{bikeNo},body,key:first.key}).key,first.key);
  assert.equal(build(first).key,first.key);
  assert.throws(()=>build(first,{...body,incidentKind:"STOLEN"}),/차단 결과/);
  assert.equal(build(first,{...body}).key,first.key);
  assert.notEqual(build(undefined,{...body,incidentKind:"STOLEN"}).key,first.key);
});

test("미확인 차단 키는 다른 자전거·단말·소속·세션과 공유하지 않음", () => {
  const body={bindingId:requestId(),incidentKind:"LOST"};
  const build=(prior,p=local,no=bikeNo,input=body) => bikeAttempt(prior,p,"bikeBlock",input,{bikeNo:no},requestId);
  const first=build();
  for (const [p,no,input] of [[local,"007-000122",body],[local,bikeNo,{...body,bindingId:requestId()}],
    [{...local,tenantId:"008"},"008-000123",body],[{...local,context:"second"},bikeNo,body]]) {
    assert.throws(()=>build(first,p,no,input),/차단 결과/);
    assert.notEqual(build(undefined,p,no,input).key,first.key);
  }
  assert.throws(()=>bikeAttempt(first,local,"bikeBind",{}, {bikeNo},requestId),/차단 결과/);
});

test("자전거 신규 등록 및 연결은 같은 입력 재시도에만 기존 키를 사용", () => {
  for (const [command,body,params] of [["bikeCreate",{bikeType:"일반"},undefined],
    ["bikeBind",{deviceId:"D1",configured:true,changeKind:"INITIAL",devicePublicKey:Buffer.alloc(32,1).toString("base64")},{bikeNo}]]) {
    const build=(previous,input) => bikeAttempt(previous,local,command,input,params,requestId);
    const first=build(undefined,body);
    assert.equal(send(command,{params,body,key:first.key}).key,first.key);
    assert.equal(build(first,body).key,first.key);
    assert.notEqual(build(first,command==="bikeCreate"?{bikeType:"전기"}:{...body,deviceId:"D2"}).key,first.key);
  }
});

test("BIK-20 차단 확정은 대상·사고 구분·시각을 대조하고 계약상 거절과 미확인 구분", () => {
  const body={bindingId:requestId(),incidentKind:"LOST"};
  const data={...body,incidentAt:"2026-12-29T00:00:00Z"};
  assert.ok(validBlockReceipt(data,body));
  for(const invalid of [{incidentAt:null},{incidentAt:"bad"},{bindingId:requestId()},{incidentKind:"STOLEN"}])
    assert.equal(validBlockReceipt({...data,...invalid},body),false);
  for(const [status,code] of [[400,"BIK_INVALID_REQUEST"],[403,"BIK_ACCESS_DENIED"],[404,"BIK_NOT_FOUND"],
    [409,"BIK_BINDING_CONFLICT"],[409,"BIK_KEY_CONFLICT"]]) assert.ok(blockRejected(status,code));
  for(const [status,code] of [[0,"NETWORK"],[504,"GWY_UPSTREAM_TIMEOUT"],[503,"BIK_BINDING_CONFLICT"],
    [403,"GWY_TENANT_MISMATCH"],[409,"ADMIN_CONTEXT"]]) assert.equal(blockRejected(status,code),false);
});

test("최신 상세에서 차단한 현재·이전 연결 재노출을 거절하고 남아 있는 보류·새 연결은 표시", () => {
  const current={bindingId:requestId(),keyState:"CURRENT"},previous={bindingId:requestId(),keyState:"PREVIOUS"};
  const stale={currentBindingId:current.bindingId,blockableBindings:[current,previous]};
  assert.equal(blockReflected(stale,current.bindingId),false);
  assert.equal(blockReflected(stale,previous.bindingId),false);
  assert.ok(blockReflected({...stale,blockableBindings:[current]},previous.bindingId));
  assert.ok(blockReflected({currentBindingId:null,blockableBindings:[{...previous,keyState:"HELD"}]},current.bindingId));
  assert.ok(blockReflected({...stale,blockableBindings:[current]},requestId()));
});
