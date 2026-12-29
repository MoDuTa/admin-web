/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { stationCommands, stationFields, transitions, stockLabel } = require("../../src/lib/admin/stations.ts");
const { requestFor } = require("../../src/lib/admin/commands.ts");
const { requestId } = require("../../src/lib/admin/client.ts");
const local = { roleCode: "TENANT_GENERAL", tenantId: "007", sessionType: "NORMAL" };
const master = { ...local, roleCode: "TENANT_MASTER" };
const central = { ...local, roleCode: "CENTRAL_GENERAL", tenantId: null };
const send = (name, args = {}, profile = local) => requestFor(stationCommands[name], profile, args);
const stationId = "007-" + requestId();
const params = { stationId };
const fields = { stationName: "한강", address: "서울", districtCode: "12345", adminDongCode: "1234567890",
  latitude: "37.54", longitude: "127.01", rackCount: "20", operatingHours: "24시간", closedDays: "" };

test("대여소는 소속 지역만 조회하고 등록 시 요청 키를 유지", () => {
  const query = { cursor: "a+b", size: 20, status: "OPERATING" };
  const spec = send("stationList", { query });
  assert.equal(spec.tenantId, "007");
  assert.equal(spec.path, "/admin/station/stations?cursor=a%2Bb&size=20&status=OPERATING");
  assert.throws(() => send("stationList", { tenantId: "001" }), { status: 403 });
  assert.throws(() => send("stationDetail", { params }, central), { status: 403 });
  const body = stationFields(fields);
  assert.equal(body.rackCount, 20);
  assert.equal(body.latitude, 37.54);
  assert.throws(() => send("stationCreate", { body }), { status: 400 });
  const key = requestId();
  assert.equal(send("stationCreate", { body, key }).key, key);
  assert.throws(() => stationFields({ ...fields, latitude: "" }));
  assert.throws(() => stationFields({ ...fields, rackCount: "0" }));
});

test("정보와 상태는 별도 변경, 주소 정정은 같은 지점 확인과 두 코드 및 현재 버전 필요", () => {
  const old = { ...stationFields(fields), stationVersion: 2 };
  const change = { ...fields, reason: "주소 확인", address: "변경 주소" };
  assert.throws(() => stationFields(change, old));
  const body = stationFields({ ...change, confirmedSameSite: "on" }, old);
  assert.deepEqual(body, { address: change.address, confirmedSameSite: true, districtCode: fields.districtCode,
    adminDongCode: fields.adminDongCode, expectedStationVersion: 2, reason: change.reason });
  const remove = stationFields({ ...fields, reason: "안내 삭제", operatingHours: "" }, old);
  assert.equal(remove.operatingHours, null);
  assert.equal(send("stationEdit", { params, body }).path, "/admin/station/stations/" + stationId);
  assert.throws(() => send("stationEdit", { params, body: { ...body, status: "PAUSED" } }), { status: 400 });
});

test("긴급 중지는 MASTER 전용, 설치 대기는 폐쇄만 가능하고 폐쇄 후 재개 불가", () => {
  const body = { emergencyPause: true, status: "PAUSED", reason: "운영 중지 확인", expectedStationVersion: 2 };
  assert.throws(() => send("stationEmergency", { params, body }), { status: 403 });
  assert.throws(() => send("stationStatus", { params, body }), { status: 400 });
  assert.equal(send("stationEmergency", { params, body }, master).method, "PATCH");
  assert.deepEqual(transitions.WAIT_INSTALL, ["CLOSED"]);
  assert.deepEqual(transitions.CLOSED, []);
});

test("비콘 상세와 점검 종료의 대상 번호 분리", () => {
  const { localBeacon } = require("../../src/lib/admin/stations.ts");
  const row = { stationId, stationName: "시험역", latitude: 37, longitude: 127, beacons: [{ beaconId: "007-B123", installedAt: "2026-12-28T00:30:00Z" }], openInspections: [] };
  assert.equal(localBeacon(row, "007"), true);
  assert.equal(localBeacon(row, "008"), false);
  assert.equal(localBeacon({ ...row, beacons: null }, "007"), false);
  assert.equal(localBeacon({ ...row, beacons: [{ beaconId: "002-B123" }] }, "007"), false);
  const inspectionId = requestId();
  assert.equal(send("beaconDetail", { params, query: { inspectionId } }).path,
    "/admin/station/stations/" + stationId + "/beacon-installations?inspectionId=" + inspectionId);
  const body = { resolution: "NO_ISSUE", memo: "현장 확인" };
  const close = send("inspectionClose", { params: { inspectionId }, body });
  assert.equal(close.path, "/admin/station/inspections/" + inspectionId + "/closures");
  assert.equal(close.method, "POST");
  assert.throws(() => send("inspectionClose", { params: { inspectionId }, body }, central), { status: 403 });
});

const { available, collectStations, confirmedClosure, confirmedStation, localBeacon, stationMarkers,
  validDetail, validStation } = require("../../src/lib/admin/stations.ts");
const stamp = "2026-12-28T00:30:00Z";
const site = { stationId, ...stationFields(fields), stationVersion: 2, status: "OPERATING",
  inventory: { status:"CURRENT", availableCount:24, appliedAt:stamp, stockChangedAt:stamp } };

test("대여소 명령 9개는 STN-04~10의 7개 경로만 허용, 커서·상태·관할과 입력 검증", () => {
  const entries = Object.values(stationCommands);
  assert.equal(entries.length,9);
  assert.equal(new Set(entries.map(c => c.method+" "+c.path)).size,7);
  for (const cmd of entries) {
    assert.equal(cmd.region,"own");
    assert.throws(() => requestFor(cmd,{...master,sessionType:"READY_CHECK_PENDING"},{}),{status:403});
    assert.throws(() => requestFor(cmd,central,{}),{status:403});
  }
  for (const query of [{size:101},{size:0},{size:1.1},{status:"ACTIVE"},{cursor:true},{keyword:"역"}])
    assert.throws(() => send("stationList",{query}),{status:400});
  assert.throws(() => send("stationDetail",{params:{stationId:"008-"+requestId()}}),{status:403});
  assert.throws(() => send("stationDetail",{params:{stationId:"007-missing"}}),{status:400});
  for (const invalid of [{latitude:91},{longitude:-181},{districtCode:"abc"},{adminDongCode:1234567890},
    {address:"  "},{stationName:" "},{rackCount:"10"},{inventory:0},{operatingHours:{}}])
    assert.throws(() => send("stationCreate",{body:{...stationFields(fields), ...invalid},key:requestId()}),{status:400});
});

test("상태 변경 버전·사유 및 주소 정정 시 현장 확인을 서버에서 재검사", () => {
  const change = {expectedStationVersion:2,reason:"확인"};
  for (const invalid of [{},{confirmedSameSite:true,stationName:"수정"},{districtCode:"11111"},
    {latitude:37.55,confirmedSameSite:true},{latitude:37.55,districtCode:"11111",adminDongCode:"1111100000"}])
    assert.throws(() => send("stationEdit",{params,body:{...change,...invalid}}),{status:400});
  for (const invalid of [{status:"WAIT_INSTALL"},{status:"CLOSED",reason:" "},{status:"PAUSED",expectedStationVersion:0}])
    assert.throws(() => send("stationStatus",{params,body:{...change,...invalid}}),{status:400});
  assert.throws(() => send("stationEmergency",{params,body:{...change,status:"CLOSED",emergencyPause:true}},master),{status:400});
});

test("재고 0대, 초과 재고, 조회 실패, 지연과 폐쇄를 구분하며 타 지역을 표시하지 않음", () => {
  assert.ok(validStation(site,"007"));
  assert.equal(available(site.inventory),24);
  assert.equal(validDetail(site,"008",stationId),false);
  for (const status of ["READ_FAILED","DELAYED","CLOSED"]) {
    const inventory = {status,availableCount:null,appliedAt:null,stockChangedAt:null};
    assert.equal(available(inventory),null);
    assert.ok(validStation({...site,status:status==="CLOSED"?"CLOSED":"OPERATING",inventory},"007"));
    assert.doesNotMatch(stockLabel(inventory),/0대/);
  }
  assert.equal(stockLabel({...site.inventory,availableCount:0}),"0대");
  assert.equal(validStation({...site,inventory:{...site.inventory,availableCount:null}},"007"),false);
  assert.equal(validStation({...site,status:"CLOSED"},"007"),false);
  assert.equal(validStation({...site,longitude:200},"007"),false);
  assert.equal(validDetail({...site,rackCount:0},"007",stationId),false);
});

test("등록 및 변경 결과는 소속, 번호, 버전, 변경 내용, 성공 상태를 함께 확인", () => {
  const registered = {stationId,status:"WAIT_INSTALL",stationVersion:1};
  assert.ok(confirmedStation(201,registered,"007",{}));
  assert.equal(confirmedStation(200,registered,"007",{}),false);
  assert.equal(confirmedStation(201,registered,"008",{}),false);
  assert.equal(confirmedStation(201,{...registered,status:"OPERATING"},"007",{}),false);
  const body={stationName:"새 이름",latitude:37.12345678};
  const changed={...site,stationName:body.stationName,latitude:37.1234568,stationVersion:3};
  assert.ok(confirmedStation(200,changed,"007",body,site));
  for (const invalid of [{stationVersion:8},{stationId:"007-"+requestId()},{latitude:37.12345},{stationName:"다른 이름"}])
    assert.equal(confirmedStation(200,{...changed,...invalid},"007",body,site),false);
});

test("비콘과 종료 대상 번호·결과 일치, 교체 자동 처리 전용 코드와 잘못된 입력 차단", () => {
  const inspectionId=requestId();
  const fixture={...site,beacons:[],openInspections:[{inspectionId,evidenceSummary:"확인",receivedAt:stamp,status:"OPEN"}]};
  assert.ok(localBeacon(fixture,"007"));
  assert.equal(localBeacon({...fixture,openInspections:[{...fixture.openInspections[0],status:"CLOSED"}]},"007"),false);
  assert.throws(() => send("beaconList",{query:{status:"OPEN"}}));
  assert.throws(() => send("beaconDetail",{params,query:{inspectionId:"none"}}));
  for (const body of [{resolution:"NO_ISSUE",memo:" "},{resolution:"REPLACED",memo:"교체"}])
    assert.throws(() => send("inspectionClose",{params:{inspectionId},body}),{status:400});
  const result={inspectionId,status:"CLOSED",resolution:"OTHER",closedAt:stamp};
  assert.ok(confirmedClosure(200,result,inspectionId,"OTHER"));
  assert.equal(confirmedClosure(200,result,requestId(),"OTHER"),false);
  assert.equal(confirmedClosure(200,result,inspectionId,"NO_ISSUE"),false);
  assert.equal(confirmedClosure(202,result,inspectionId,"OTHER"),false);
});

const page=(data,nextCursor=null)=>({httpStatus:200,data,page:{nextCursor,size:100}});
const valid=row=>validStation(row,"007");
test("전체 대여소 조회는 마지막 null까지 커서를 유지하고 중복 지점은 최신 한 건만 표시", async () => {
  const other={...site,stationId:"007-"+requestId()};
  const seen=[], partial=[];
  const rows=await collectStations(async cursor=>{
    seen.push(cursor);
    return cursor===undefined?page([site],"a+b="):cursor==="a+b="?page([other],"c/d"):page([{...site,stationName:"수정"}]);
  },valid,new AbortController().signal,part=>partial.push(part.length));
  assert.deepEqual(seen,[undefined,"a+b=","c/d"]);
  assert.equal(partial[0],1);
  assert.deepEqual(rows,[{...site,stationName:"수정"},other]);
});

test("미완료 목록, 잘못된 페이지, 외부 관할, 반복 커서 및 후속 페이지 장애는 전체 완료 처리 금지", async () => {
  for (const next of [{httpStatus:200,data:[]},page([],false),page([],"loop"),page([{...site,stationId:"008-"+requestId()}]),
    {...page([]),httpStatus:202}, {...page([]),page:{size:20,nextCursor:null}}, null]) {
    const partial=[];
    await assert.rejects(collectStations(async cursor=>{
      if (!cursor) return page([site],"loop");
      if (!next) throw new Error("중단");
      return next;
    },valid,new AbortController().signal,rows=>partial.push(rows)));
    assert.deepEqual(partial,[[site]]);
  }
});

test("화면 이탈 직후 늦게 수신된 페이지는 표시·후속 요청 금지", async () => {
  const abort=new AbortController();
  const rows=await collectStations(async ()=>{ abort.abort(); return page([site],"late"); },valid,abort.signal,()=>assert.fail());
  assert.equal(rows,undefined);
});

test("좌표 투영과 인접 지점 묶음으로 수만 건의 화면 마커 수를 제한", () => {
  const [left,right]=stationMarkers([site,{...site,longitude:130,latitude:38}],10);
  assert.ok(left.x<right.x && left.y>right.y);
  const many=Array.from({length:25000},(_,i)=>({...site,longitude:125+(i%100)/100,latitude:36+i/100000}));
  const cells=stationMarkers(many,10);
  assert.ok(cells.length<=50);
  assert.equal(cells.reduce((n,cell)=>n+cell.indexes.length,0),many.length);
  assert.deepEqual(stationMarkers([site,site],10),[{x:50,y:50,indexes:[0,1]}]);
});

test("대여소와 비콘의 잘못된 좌표, 배열로 온 상태·점검 번호를 정상 행으로 처리하지 않음", async () => {
  const inspection = {inspectionId:requestId(), evidenceSummary:"점검", receivedAt:stamp, status:"OPEN"};
  const beacon = {...site,beacons:[],openInspections:[inspection]};
  for (const invalid of [{latitude:null},{longitude:undefined},{latitude:"37.1"},{longitude:181}]) {
    assert.equal(validStation({...site,...invalid},"007"),false);
    assert.equal(localBeacon({...beacon,...invalid},"007"),false);
  }
  assert.equal(validStation({...site,status:["OPERATING"]},"007"),false);
  assert.equal(localBeacon({...beacon,openInspections:[{...inspection,inspectionId:[inspection.inspectionId]}]},"007"),false);
  await assert.rejects(collectStations(async () => page([{...site,status:["OPERATING"]}]),valid,
    new AbortController().signal,()=>assert.fail()));
});

test("대여소 정보·상태 변경 시 버전 1 증가, 좌표 반올림 후 변경이 없거나 재고만 바뀌면 버전 유지", () => {
  for (const body of [{stationName:"새 이름"},{status:"PAUSED"}]) {
    const changed = {...site,...body};
    assert.equal(confirmedStation(200,changed,"007",body,site),false);
    assert.ok(confirmedStation(200,{...changed,stationVersion:3},"007",body,site));
  }
  const rounded = {latitude:site.latitude + 0.00000001};
  const inventoryOnly = {...site,inventory:{...site.inventory,availableCount:8}};
  assert.ok(confirmedStation(200,inventoryOnly,"007",rounded,site));
  assert.equal(confirmedStation(200,{...inventoryOnly,stationVersion:3},"007",rounded,site),false);
});

test("지도 격자 경계 양쪽에 겹치는 지점도 한 마커에서 순서대로 선택 가능", () => {
  const rows = [126,128,126.9999999,127.0000001].map(longitude => ({...site,longitude}));
  assert.deepEqual(stationMarkers(rows,10).map(cell => cell.indexes),[[0],[1],[2,3]]);
});
