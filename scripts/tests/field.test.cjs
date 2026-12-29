/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { fieldCommands, validMaintenanceCenter, centerInput, centerSaved, canMoveDriver, regionOptions, replaceRegions,
  sameRegions, validDepartures, singleAssignment, completedVisits, confirmedIntake, confirmedRepair } = require("../../src/lib/admin/field.ts");
const { requestFor } = require("../../src/lib/admin/commands.ts");
const { requestId } = require("../../src/lib/admin/client.ts");

const local = { roleCode:"TENANT_GENERAL", tenantId:"007", sessionType:"NORMAL" };
const centerId = requestId();
const driverId = requestId();
const key = requestId();
const input = {centerName:"센터 A",address:"중앙로 3",latitude:37.1234567,longitude:127};
const sample = { ...input, centerId, tenantId:"007", centerVersion:1, useStatus:"ENABLED" };
const driver = { driverId,centerId,accountStatus:"ACTIVE",lockStatus:"NORMAL",isWorking:false,normalLoad:0,brokenLoad:0 };
const params = {centerId};
const send = (name,args = {},profile = local) => requestFor(fieldCommands[name],profile,args);
const paths = {
  centerList:["GET","centers"], centerDetail:["GET","centers/"+centerId,{params}], areaList:["GET","admin-areas"],
  regionReplace:["PUT","centers/"+centerId+"/regions",{params,body:{regions:[]}}],
  fieldDrivers:["GET","drivers"], driverCenter:["PATCH","drivers/"+driverId+"/center",{params:{driverId},body:{centerId}}],
  departureTimes:["GET","departure-times"], departureReplace:["PUT","departure-times",{body:{departureTimes:["09:10"]}}],
  maintenanceCenters:["GET","maintenance-centers"], centerCreate:["POST","maintenance-centers",{body:input,key}],
  centerUpdate:["PATCH","maintenance-centers/"+centerId,{params,body:{expectedCenterVersion:1,centerName:"신규",changeReason:"이전"}}],
};

test("현장 11개 명령의 Gateway 메서드·소속·지자체 두 역할 검증",()=>{
  assert.deepEqual(Object.keys(fieldCommands).sort(),Object.keys(paths).sort());
  for (const [name,[method,path,args]] of Object.entries(paths)) {
    for (const roleCode of ["TENANT_GENERAL","TENANT_MASTER"]) {
      for (const tenantId of ["007","008"]) {
        const spec = send(name,args,{...local,tenantId,roleCode});
        assert.equal(spec.tenantId,tenantId);
        assert.equal(spec.method,method);
        assert.equal(spec.path,(path.startsWith("maintenance-") ? "/admin/bike/" : "/admin/field-ops/")+path);
      }
    }
    for (const roleCode of ["CENTRAL_MASTER","CENTRAL_GENERAL","ROOT","BILLING_OPERATOR","ACCOUNT_OPERATOR"])
      assert.throws(()=>send(name,args,{...local,roleCode,tenantId:null}),{status:403});
    assert.throws(()=>send(name,{...args,tenantId:"008"}),{status:403});
    assert.throws(()=>send(name,args,{...local,sessionType:"READY_CHECK_PENDING"}),{status:403});
    assert.throws(()=>send(name,args,{...local,sessionType:"FIRST_CHANGE_RESTRICTED"}),{status:403});
  }
});

test("정비센터 등록 번호와 좌표 범위, 소수 자릿수 및 등록 전용 필드",()=>{
  assert.equal(send("centerCreate",{key,body:input}).key,key);
  assert.throws(()=>send("centerCreate",{body:input}));
  for (const invalid of [{useStatus:"ENABLED"},{latitude:90.1},{longitude:181},{latitude:12.12345678},
    {latitude:"37.5"},{centerName:"  "},{longitude:null},{address:""}])
    assert.throws(()=>send("centerCreate",{key,body:{...input,...invalid}}),{status:400});
  assert.throws(()=>centerInput({...input,latitude:""}));
  assert.equal(centerSaved(sample,"007",input),true);
  for (const invalid of [{tenantId:"008"},{centerVersion:2},{centerId:"x"},{longitude:126},{centerName:"다른 이름"}])
    assert.equal(centerSaved({...sample,...invalid},"007",input),false);
});

test("정비센터 변경 필드와 기존 버전만 제출하고 응답의 버전 및 값 확인",()=>{
  const fields = {...input,latitude:String(input.latitude),longitude:"127",useStatus:"DISABLED",changeReason:"운영 중지"};
  const body = centerInput(fields,sample);
  assert.deepEqual(body,{useStatus:"DISABLED",changeReason:"운영 중지",expectedCenterVersion:1});
  assert.deepEqual(send("centerUpdate",{params,body}).body,body);
  for (const invalid of [{changeReason:" "},{expectedCenterVersion:0},{useStatus:"OTHER"},{centerId}])
    assert.throws(()=>send("centerUpdate",{params,body:{...body,...invalid}}));
  assert.throws(()=>centerInput({...fields,useStatus:"ENABLED"},sample),/수정한 항목/);
  assert.equal(centerSaved({...sample,useStatus:"DISABLED",centerVersion:2},"007",body,sample),true);
  assert.equal(centerSaved({...sample,centerVersion:2},"007",body,sample),false);
  assert.equal(centerSaved({...sample,useStatus:"DISABLED"},"007",body,sample),false);
});

test("센터별 사용 상태와 기사 활동 여부 및 커서 요청 제한",()=>{
  assert.equal(send("fieldDrivers",{query:{centerId,isWorking:false,cursor:"a/+=",size:50}}).path,
    "/admin/field-ops/drivers?centerId="+centerId+"&isWorking=false&cursor=a%2F%2B%3D&size=50");
  assert.equal(send("maintenanceCenters",{query:{size:100}}).path,"/admin/bike/maintenance-centers?size=100");
  for (const [name,query] of [["centerList",{cursor:"x"}],["fieldDrivers",{size:51}],["fieldDrivers",{centerId:"wrong"}],
    ["maintenanceCenters",{size:101}],["areaList",{isActive:"yes"}],["centerList",{useStatus:"all"}]])
    assert.throws(()=>send(name,{query}));
  assert.throws(()=>send("centerDetail",{params:{centerId:"ABC"}}));
});

const area = { districtCode:"99999", districtName:"도심구", adminDongCode:"1111122222", adminDongName:"도심동", isActive:true };
test("권역은 서버 기준표로 구·동을 연결하고 중복·타 센터·비활성은 제외",()=>{
  const table = regionOptions([area,{...area,adminDongCode:"1111122223",assignedCenterId:requestId()},
    {...area,adminDongCode:"1111122224",isActive:false}],centerId);
  assert.equal(table.get("99999").blocked,true);
  for (const code of ["99999","1111122223","1111122224"]) assert.throws(()=>replaceRegions(table,[code]));
  const own = regionOptions([{...area,assignedCenterId:centerId}],centerId);
  assert.throws(()=>replaceRegions(own,["99999","1111122222"]),/자치구/);
  assert.throws(()=>replaceRegions(own,["99999","99999"]),/중복/);
  assert.deepEqual(replaceRegions(own,["99999"]),{regions:[{regionCode:"99999",regionLevel:"DISTRICT"}]});
  assert.deepEqual(replaceRegions(own,[]),{regions:[]});
});

test("권역 전체 교체 시 동일 코드 중복과 단위 오류, 누락된 저장 결과 구분",()=>{
  const district = {regionCode:"99999",regionLevel:"DISTRICT"};
  const dong = {regionCode:"1111122222",regionLevel:"DONG"};
  for (const regions of [null,[district,district],[{...dong,admin:true}],[{...dong,regionLevel:"DISTRICT"}],[{}]])
    assert.throws(()=>send("regionReplace",{params,body:{regions}}));
  assert.equal(sameRegions([dong,district],[district,dong]),true);
  assert.equal(sameRegions([district,district],[district,dong]),false);
  assert.equal(sameRegions([dong],[]),false);
});

test("기사 소속 변경 시 활동·적재량·잠금 검사, 기사 계정 수정 필드 차단",()=>{
  assert.equal(canMoveDriver(driver),true);
  for (const invalid of [{isWorking:true},{normalLoad:1},{brokenLoad:1},{lockStatus:"STOPPING"},{accountStatus:"SUSPENDED"}])
    assert.equal(canMoveDriver({...driver,...invalid}),false);
  assert.throws(()=>send("driverCenter",{params:{driverId},body:{centerId,name:"이름"}}));
  assert.throws(()=>send("driverCenter",{params:{driverId},body:{centerId:null}}));
});

test("재배치 출발 시간 전체 교체는 한국 시간 HH:mm 형식, 빈 목록·중복 불허",()=>{
  const departureTimes = ["00:00","06:01","23:59"];
  assert.deepEqual(send("departureReplace",{body:{departureTimes}}).body,{departureTimes});
  for (const invalid of [[],["00:00","00:00"],["8:00"],["24:00"],["12:60"],["12:59:00"],[1230],null])
    assert.throws(()=>send("departureReplace",{body:{departureTimes:invalid}}));
});

test("출발 시간 미설정 응답과 손상된 응답을 구분하고 정렬 확인",()=>{
  const empty = {departureTimes:[],isConfigured:false,updatedAt:null,updatedBy:null};
  const ok = {departureTimes:["08:00","17:00"],isConfigured:true,updatedAt:new Date().toISOString(),updatedBy:driverId};
  assert.equal(validDepartures(empty),true);
  assert.equal(validDepartures(ok),true);
  for (const invalid of [{isConfigured:false},{departureTimes:["17:00","08:00"]},{updatedBy:null},{updatedAt:null},{departureTimes:[]}])
    assert.equal(validDepartures({...ok,...invalid}),false);
});

test("FOP-11 계약 모의 · 단일 작업과 같은 센터의 업무 중 기사만, 배정 순서 0 보존",()=>{
  const task = {centerId,taskId:requestId(),workType:"NORMAL_DEPLOY",assignSeq:0};
  const working = {...driver,isWorking:true};
  assert.deepEqual(singleAssignment(task,working),{taskId:task.taskId,driverId,expectedAssignSeq:0});
  assert.equal(singleAssignment(task,driver),null);
  assert.equal(singleAssignment(task,{...working,centerId:requestId()}),null);
  assert.equal(singleAssignment([task],working),null);
});

test("FOP-17 계약 모의 · 재배치 완료는 relocationVisitCount만 사용",()=>{
  const sample = {driverId,collectedQty:14,deployedQty:10,recoveredCount:1,centerIntakeCount:2};
  assert.equal(completedVisits(sample),null);
  assert.equal(completedVisits({...sample,relocationVisitCount:0}),0);
  assert.equal(completedVisits({...sample,relocationVisitCount:3}),3);
});

test("FOP-13 계약 모의 · 입고 처리 중, 센터·자전거 불일치는 완료 처리 불가",()=>{
  const intake = {intakeId:requestId(),centerId,bikeNo:"007-000123",completedAt:new Date().toISOString(),status:"CONFIRMED"};
  assert.equal(confirmedIntake(intake,intake.bikeNo,centerId),true);
  for (const changed of [{centerId:key},{bikeNo:"008-000123"},{completedAt:null},{status:"PROCESSING"},{status:"FAILED"}])
    assert.equal(confirmedIntake({...intake,...changed},intake.bikeNo,centerId),false);
});

test("BIK-09 계약 모의 · 같은 제출의 HTTP 200 COMPLETED만 정비 완료",()=>{
  const repair = {submissionId:key,status:"COMPLETED"};
  assert.equal(confirmedRepair(200,repair,key),true);
  assert.equal(confirmedRepair(200,repair,requestId()),false);
  for (const status of ["PROCESSING","VERIFYING","COMPLETED","PARTIAL","REJECTED"])
    assert.equal(confirmedRepair(202,{...repair,status},key),false);
  for (const status of ["PARTIAL","REJECTED"]) assert.equal(confirmedRepair(200,{...repair,status},key),false);
});

test("PRD-02 예측 단계는 같은 지점의 서버 판정만 사용하고 누락·제외·예측 불가를 구분",()=>{
  const { forecastStatus } = require("../../src/lib/admin/field.ts");
  const stationId = "007-"+requestId();
  const row = {stationId,isTarget:true,stockCount:0,saturationLevel:"NORMAL",recommendedQty:null};
  assert.equal(forecastStatus(stationId),"AI 예측 연동 준비 중");
  assert.equal(forecastStatus("008-"+requestId(),row),"AI 예측 연동 준비 중");
  assert.equal(forecastStatus(stationId,row),"적정");
  assert.equal(forecastStatus(stationId,{...row,isTarget:false,saturationLevel:null}),"예측 대상 제외");
  for (const [saturationLevel,label] of [["SHORTAGE","부족"],["SATURATED","포화"],["UNAVAILABLE","예측 불가"]])
    assert.equal(forecastStatus(stationId,{...row,saturationLevel}),label);
});

test("FOP-07 기존 재고 기준과 보류를 AI 수거·배치로 표시하지 않음",()=>{
  const { relocationRule } = require("../../src/lib/admin/field.ts");
  const station = {stationId:"007-"+requestId(),direction:"DEPLOY",availableCount:0,appliedRule:"AI_TARGET"};
  assert.equal(relocationRule(station),"AI 배치");
  assert.equal(relocationRule({...station,direction:"COLLECT"}),"AI 수거");
  assert.equal(relocationRule({...station,direction:null}),"목표 미확인");
  assert.equal(relocationRule({...station,appliedRule:"LEGACY_RULE"}),"기존 재고 기준");
  assert.equal(relocationRule({...station,appliedRule:"HOLD"}),"판단 보류");
});

test("FOP-09 마지막 위치는 대여소 밖의 시각이 확인된 좌표만 사용",()=>{
  const { lastOutsidePosition } = require("../../src/lib/admin/field.ts");
  const row={locationType:"OUTSIDE",stationId:"007-"+requestId(),lastLatitude:37.56,lastLongitude:127.06,
    locationCheckedAt:"2026-12-29T09:00:00+09:00"};
  assert.deepEqual(lastOutsidePosition(row),{latitude:37.56,longitude:127.06,checkedAt:row.locationCheckedAt});
  for (const changes of [{locationType:"STATION"},{lastLatitude:null},{lastLongitude:181},{locationCheckedAt:null}])
    assert.equal(lastOutsidePosition({...row,...changes}),null);
});

test("FOP-01 센터 중복과 잘못된 집계는 관할 현황·기사 소속 변경에 쓰지 않음",()=>{
  const { validCenters } = require("../../src/lib/admin/field.ts");
  const center = {...sample,driverCount:1,workingDriverCount:1,normalLoad:3,brokenLoad:4,
    loadCapacity:15,stationCount:4,regionCount:2};
  assert.equal(validCenters([center]),true);
  assert.equal(validCenters([]),true);
  assert.equal(validCenters([center,center]),false);
  for (const changed of [{centerId:""},{useStatus:"UNKNOWN"},{centerName:null},{workingDriverCount:-1},{regionCount:"0"}])
    assert.equal(validCenters([{...center,...changed}]),false);
});

test("FOP-02 타 지점과 손상된 기사·권역·대여소 응답은 편집 전에 차단",()=>{
  const { validCenterDetail } = require("../../src/lib/admin/field.ts");
  const detail = {...sample,regions:[{regionCode:area.adminDongCode,regionLevel:"DONG",districtCode:area.districtCode}],
    drivers:[{driverId,driverName:"김기사",isWorking:false}],
    stations:[{stationId:"007-"+requestId(),status:"OPERATING",isTransferPending:false}]};
  assert.equal(validCenterDetail(detail,centerId,"007"),true);
  assert.equal(validCenterDetail(detail,centerId,"008"),false);
  for (const changed of [{centerId:requestId()},{drivers:[null]},{regions:[null]},{regions:[{}]},{stations:[{}]},
    {regions:[detail.regions[0],detail.regions[0]]}])
    assert.equal(validCenterDetail({...detail,...changed},centerId,"007"),false);
});

test("FOP-03 잘못된 활성 행정구역 또는 중복 행을 빈 권역 해제로 해석하지 않음",()=>{
  const { validActiveAreas } = require("../../src/lib/admin/field.ts");
  const row = {...area,assignedCenterId:null,assignedLevel:null};
  assert.equal(validActiveAreas([row]),true);
  assert.equal(validActiveAreas([{...row,assignedCenterId:centerId,assignedLevel:"DISTRICT"}]),true);
  assert.equal(validActiveAreas([row,row]),false);
  for (const changed of [{isActive:null},{assignedLevel:"DONG"},{assignedCenterId:centerId},{districtCode:"9999"},{adminDongName:""}])
    assert.equal(validActiveAreas([{...row,...changed}]),false);
});

const addressEdit = {centerName:input.centerName,address:"중앙로 5",latitude:String(input.latitude),
  longitude:"127",useStatus:"ENABLED",changeReason:"주소 변경"};

test("원장 상태가 누락되면 첫 옵션 ENABLED로 주소 변경을 제출하지 않음",()=>{
  const incomplete = {...sample};
  delete incomplete.useStatus;
  assert.throws(()=>centerInput(addressEdit,incomplete),/원장/);
  assert.equal(centerSaved({...sample,address:addressEdit.address,centerVersion:2},"007",
    {address:addressEdit.address,useStatus:"ENABLED"},incomplete),false);
});

test("정비센터 원장 행은 식별자·소속·명칭·주소·좌표·상태·버전을 모두 확인",()=>{
  assert.ok(validMaintenanceCenter(sample,"007"));
  assert.equal(validMaintenanceCenter(sample,"008"),false);
  for (const field of Object.keys(sample)) {
    const incomplete = {...sample};
    delete incomplete[field];
    assert.equal(validMaintenanceCenter(incomplete,"007"),false,field);
    assert.throws(()=>centerInput(addressEdit,incomplete),/원장/);
  }
  for (const changed of [{useStatus:"PAUSED"},{centerVersion:0},{centerId:"x"},{centerName:"  "},
    {address:{}},{latitude:91},{longitude:12.12345678},{centerVersion:1.2},{centerVersion:"1"}]) {
    const row = {...sample,...changed};
    assert.equal(validMaintenanceCenter(row,"007"),false);
    assert.throws(()=>centerInput(addressEdit,row),/원장/);
  }
});

test("사용 중지 센터에서 주소만 바꾸면 상태를 보내지 않고 응답의 중지 상태를 확인",()=>{
  const previous = {...sample,useStatus:"DISABLED"};
  const body = centerInput({...addressEdit,useStatus:"DISABLED"},previous);
  assert.deepEqual(send("centerUpdate",{params,body}).body,
    {address:addressEdit.address,expectedCenterVersion:1,changeReason:addressEdit.changeReason});
  const updated = {...previous,address:body.address,centerVersion:2};
  assert.ok(centerSaved(updated,"007",body,previous));
  assert.equal(centerSaved({...updated,useStatus:"ENABLED"},"007",body,previous),false);
  assert.deepEqual(centerInput(addressEdit),{...input,address:addressEdit.address});
});
