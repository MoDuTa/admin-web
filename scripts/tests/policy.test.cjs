/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {requestFor}=require("../../src/lib/admin/commands.ts");
const {policyCommands,ruleChange,canSave,confirmedSave,validRule,validProducts,readProducts,schedule,localMinute}=require("../../src/lib/admin/policy.ts");
test("약관 GENERAL은 조회만, MASTER 저장에는 UUIDv7 필요",()=>{
  const read={sessionType:"NORMAL",roleCode:"CENTRAL_GENERAL"};
  const master={...read,roleCode:"CENTRAL_MASTER"};
  assert.equal(requestFor(policyCommands.termsList,read,{query:{status:"ACTIVE"}}).method,"GET");
  assert.throws(()=>requestFor(policyCommands.termsReview,read,{body:{}}),{status:403});
  assert.throws(()=>requestFor(policyCommands.termsSave,master,{body:{}}),{status:400});
  assert.throws(()=>requestFor(policyCommands.policyList,master,{}),{status:403});
});
test("운영 정책에서 0원과 상한 없음, 휴무와 24시간 전환을 구분",()=>{
  const rule={chargeUnitMinutes:5,unitFee:0,graceMinutes:0,feeCap:null,theftHours:4,lossHours:24,refundDays:null,refundType:null,monthlyOperatingHours:[{month:2,isClosed:true}]};
  const change=ruleChange({...rule,unitFee:"0",graceMinutes:"0",feeCap:"0",month3:"closed"},{rule},false);
  assert.deepEqual(change.directChangeMonths,[2,3]);
  assert.deepEqual(change.directChangeItems,["FEE_CAP","MONTHLY_OPERATING_HOURS"]);
  assert.deepEqual(change.rule.monthlyOperatingHours,[{month:3,isClosed:true}]);
  assert.equal(change.rule.feeCap,0);
});
test("200 응답도 충돌, 미확인, 누락 시 저장 불가",()=>{
  const review={isSavable:true,conflicts:[],results:[{needsConfirmation:false}]};
  assert.ok(canSave(review));
  for (const data of [{conflicts:[{}]},{results:[{needsConfirmation:true}]},{isSavable:false},{results:[]}])
    assert.equal(canSave({...review,...data}),false);
});

const id = "0193d4e7-1da0-7fa4-a501-f4c7b1632011";
const reservation = "0193d4e7-1da0-7fa4-a501-f4c7b1632012";
const key = "0193d4e7-1da0-7fa4-a501-f4c7b1632013";
const local = {sessionType:"NORMAL",roleCode:"TENANT_GENERAL",tenantId:"017"};
const central = {sessionType:"NORMAL",roleCode:"CENTRAL_MASTER",tenantId:null};
const initial = {action:"REGISTER",baseVersionId:null,baseChangeNo:null,body:"약관 원문",summary:"최초 약관",followUps:[]};
const base = {action:"REGISTER",baseVersionId:id,baseChangeNo:1,followUps:[]};
const fare = {chargeUnitMinutes:1,unitFee:0,graceMinutes:0,feeCap:null,theftHours:4,lossHours:72,
  refundDays:null,refundType:null,monthlyOperatingHours:[]};
const policy = {...base,body:"정책 원문",summary:"초과 요금",rule:fare,directChangeItems:["FARE"],directChangeMonths:[]};
const pass = {productCode:"PASS_1DAY", productName:"1일 이용권", productType:"DAY", price:0, rideMinutes:60, validityDays:1, saleStatus:"SELLING"};
const products = {...base,products:[pass]};
const at = {effectiveAt:"2027-01-30T11:20:00+09:00",changeKind:"GENERAL"};
const request = (name, profile, input) => requestFor(policyCommands[name],profile,input);
const rejects = (name,profile,input,status=400) => assert.throws(()=>request(name,profile,input),{status});

test("POL-06~15 열 개 명령의 경로, 역할, 멱등 키와 관할을 제한한다",()=>{
  assert.equal(Object.keys(policyCommands).length,10);
  for(const [group,profile,body,path] of [
    ["terms",central,initial,"/central/policy/terms"],["policy",local,policy,"/admin/policy/policy"],
    ["product",local,products,"/admin/policy/product"],
  ]) {
    const review=request(group+"Review",profile,{body});
    const save=request(group+"Save",profile,{body,key});
    assert.equal(review.path,path+"-change-reviews");
    assert.equal(save.path,path+"-changes");
    assert.equal(review.method,"POST");
    assert.equal(save.method,"POST");
    assert.equal(review.key,undefined);
    assert.equal(save.key,key);
    assert.deepEqual(save.body,review.body);
    assert.equal(save.tenantId,undefined);
    rejects(group+"Save",profile,{body,key:"not-a-key"});
    for(const roleCode of ["ROOT","ACCOUNT_OPERATOR","BILLING_OPERATOR","CENTRAL_GENERAL",group==="terms"?"TENANT_GENERAL":"CENTRAL_MASTER"])
      rejects(group+"Save",{...profile,roleCode},{body,key},403);
    if(profile===local) {
      assert.equal(request(group+"Save",{...local,roleCode:"TENANT_MASTER"},{body,key}).method,"POST");
      rejects(group+"Save",local,{body:{...body,tenantId:"018"},key},403);
      rejects(group+"Review",local,{body,tenantId:"018"},403);
      rejects(group+"Review",{...local,sessionType:"READY_CHECK_PENDING"},{body},403);
    }
  }
});

test("버전 목록은 상태·크기·커서만 허용하고 상세는 UUIDv7만 사용한다",()=>{
  for(const [group,profile,path] of [["terms",central,"/central/policy/terms"],["policy",local,"/admin/policy/policy"]]) {
    assert.equal(request(group+"List",profile,{query:{status:"PAST",size:100,cursor:"a+b="}}).path,
      path+"-versions?status=PAST&size=100&cursor=a%2Bb%3D");
    for(const query of [{size:0},{size:101},{size:1.5},{status:"BAD"},{cursor:1},{sort:"asc"},{keyword:"예시"}])
      rejects(group+"List",profile,{query});
    assert.equal(request(group+"Detail",profile,{params:{versionId:id}}).path,path+"-versions/"+id);
    rejects(group+"Detail",profile,{params:{versionId:"not-a-version"}});
  }
});

test("최초 약관은 즉시 등록하고 이후 예약은 기준 변경 순서와 시행 시각을 요구한다",()=>{
  const planned={...initial,...base,...at};
  assert.equal(request("termsReview",central,{body:planned}).body,planned);
  for(const override of [{...at,baseVersionId:null},{baseChangeNo:0},{effectiveAt:null},{action:"ADD"},{body:" "},
    {followUps:[{reservationId:reservation}]},{followUps:[{reservationId:reservation,body:"가"},{reservationId:reservation,body:"나"}]}])
    rejects("termsReview",central,{body:{...planned,...override}});
  const followUps=[{reservationId:reservation,body:"후속 원문"}];
  assert.equal(request("termsSave",central,{body:{...planned,followUps},key}).body.followUps,followUps);
  rejects("termsReview",central,{body:{...initial,...at}});
});

test("요금, 환불 및 월별 운영시간의 중첩 필드도 저장 전에 검증한다",()=>{
  const hours={month:3,startTime:"21:00",endTime:"02:00"};
  const submit = slots => ({...policy,rule:{...fare,monthlyOperatingHours:slots},directChangeItems:["MONTHLY_OPERATING_HOURS"],directChangeMonths:[3]});
  for(const slots of [[hours],[{...hours,endTime:"24:00"}],[{month:3,isClosed:true}],[]])
    assert.equal(request("policyReview",local,{body:submit(slots)}).method,"POST");
  for(const slots of [[hours,hours],[{...hours,isClosed:true}],[{...hours,startTime:"24:00"}],
    [{...hours,endTime:"21:00"}],[{month:3,isClosed:false}],[{month:13,isClosed:true}]])
    rejects("policyReview",local,{body:submit(slots)});
  for(const wrong of [{refundDays:1},{refundType:"NONE"},{refundDays:1,refundType:"INVALID"},{lossHours:73},
    {unitFee:2147483648},{graceMinutes:-1},{chargeUnitMinutes:null},{foreign:true}])
    rejects("policySave",local,{key,body:{...policy,rule:{...fare,...wrong}}});
  rejects("policySave",local,{key,body:{...submit([hours]),directChangeMonths:[]}});
  rejects("policySave",local,{key,body:{...policy,directChangeItems:["PRODUCTS"]}});
});

test("상품 전체 구성은 정수 단위, 고유 코드, 판매 상태와 필수 필드를 확인한다",()=>{
  assert.ok(validProducts([pass]));
  for (const wrong of [{productCode:"a".repeat(41)},{productName:" "},{productName:"가".repeat(101)},
    {productType:"day"},{productType:"1_DAY"},{productType:"A".repeat(65)},{price:-1},{price:2.5},
    {rideMinutes:0},{validityDays:0},{saleStatus:"CLOSED"},{unknown:true}])
    rejects("productReview",local,{body:{...products,products:[{...pass,...wrong}]}});
  rejects("productSave",local,{key,body:{...products,products:[pass,pass]}});
  rejects("productReview",local,{body:{...products,...at}});
  const planned={...products,...at,body:"원문",summary:"가격 변경",action:"REPLACE",targetReservationId:reservation};
  assert.equal(request("productReview",local,{body:planned}).body,planned);
  const cancel={...base,action:"CANCEL",targetReservationId:reservation};
  assert.equal(request("productSave",local,{key,body:cancel}).body,cancel);
  rejects("productReview",local,{body:{...cancel,products:[]}});
});

test("상품 입력 순서와 0원은 유지하고 판매 중지와 동시 가격 변경은 거절한다",()=>{
  const form = new FormData();
  const append = p => Object.entries(p).forEach(([name,value])=>form.append(name,String(value)));
  append({...pass,saleStatus:"STOPPED"});
  assert.deepEqual(readProducts(form,[pass]),[{...pass,saleStatus:"STOPPED"}]);
  assert.throws(()=>readProducts(form,[{...pass,price:1}]),/판매를 중지/);
  append({...pass,productCode:"SECOND",price:3200});
  assert.equal(readProducts(form,[pass])[1].price,3200);
  append(pass);
  assert.throws(()=>readProducts(form,[pass]),/중복/);
});

test("예약에 추가할 때 원래 시행 시각의 초와 마이크로초를 보존한다",()=>{
  const original="2027-01-01T19:25:34.123456Z";
  assert.equal(localMinute(original),"2027-01-02T04:25");
  assert.equal(schedule(localMinute(original),original),"2027-01-02T04:25:34.123456+09:00");
  assert.equal(schedule("2027-01-02T05:30",original),"2027-01-02T05:30:00+09:00");
  assert.throws(()=>schedule("2027-02-30T05:30"));
  const result={isSavable:true,conflicts:[],results:[{needsConfirmation:true,reservationId:reservation}]};
  assert.equal(canSave(result),false);
  assert.ok(canSave(result,[reservation]));
});

test("첫 기본 정책의 빈 요금은 조회만 허용하고 이용권을 하나도 추가하지 않은 입력은 차단한다",()=>{
  const initialRule={...fare,chargeUnitMinutes:null,unitFee:null,graceMinutes:null};
  assert.ok(validRule(initialRule));
  assert.equal(validRule(initialRule,true),false);
  assert.equal(validRule({...initialRule,unitFee:0}),false);
  assert.equal(validRule({...fare,monthlyOperatingHours:[null]}),false);
  assert.throws(()=>readProducts(new FormData(),[]),/추가할 상품/);
  rejects("termsReview",central,{body:{...initial,...base,...at,effectiveAt:"2027-02-30T11:20:00+09:00"}});
});

const fullRule = {...fare,refundDays:7,refundType:"NONE",monthlyOperatingHours:[
  {month:2,startTime:"08:00",endTime:"24:00"},{month:12,isClosed:true},
]};
const daily = {...pass,price:1000};
const weekly = {...pass,productCode:"WEEK",productName:"7일권",price:5000,validityDays:7};
const content = {body:"운영 정책 원문",summary:"요금 변경",rule:fullRule,products:[daily,weekly]};

const number = n => "0193d4e7-1da0-7fa4-a501-" + String(n).padStart(12,"0");
const planned = {status:"PLANNED",...at,needsConfirmation:false,changeNo:null,versionId:null};
const registration = {...planned,outcome:"REGISTERED",reservationId:null};
const replacement = {...planned,outcome:"REPLACED",reservationId:reservation,previousVersionId:number(1),
  effectiveAt:"2027-02-03T12:40:00+09:00"};
const unchanged = {...planned,outcome:"KEPT",reservationId:number(2),versionId:number(3)};
const reviewed = {documentType:"TERMS",tenantId:null,isImmediate:false,lastChangeNo:2,results:[registration,replacement]};
const registered = {...registration,reservationId:number(4),versionId:number(5),changeNo:3};
const replaced = {...replacement,versionId:number(6),changeNo:4};
const stored = {...reviewed,lastChangeNo:4,results:[registered,replaced]};

test("약관·정책·상품 저장은 검토한 시행 방식과 실제 저장 버전·변경 순서를 확인한다",()=>{
  const review={...reviewed,documentType:"LOCAL",tenantId:"017",results:[{...replacement,...content},{...unchanged,...content}]};
  const saved={...review,lastChangeNo:4};
  const changed={...replacement,...content,versionId:id,changeNo:4};
  const kept={...unchanged,...content};
  const result={...saved,results:[changed,kept]};
  assert.ok(confirmedSave(result,review));
  assert.ok(confirmedSave({...review,results:[kept]},{...review,results:[{...unchanged,...content}]}));
  for(const invalid of [{isImmediate:true},{lastChangeNo:5},{isSavable:true},{conflicts:[]},{results:[]},
    {results:[{...changed,versionId:null}]},{results:[{...changed,changeNo:null}]},
    {results:[{...changed,changeNo:2}],lastChangeNo:2},{results:[changed,changed]},
    {results:[{...kept,changeNo:4}]}]) {
    assert.equal(confirmedSave({...result,...invalid},review),false);
  }
});

test("신규 예약과 후속 교체는 응답 순서와 검토용 신규 번호에 관계없이 일대일로 대조한다",()=>{
  assert.ok(confirmedSave(stored,reviewed));
  const preview = {...registration,reservationId:number(7)};
  assert.ok(confirmedSave({...stored,results:[replaced,registered]}, {...reviewed,results:[preview,replacement]}));
  assert.equal(confirmedSave({...stored,results:[{...registered,reservationId:null},replaced]},reviewed),false);
});

test("누락·중복·무관한 예약이나 검토와 다른 처리 결과는 저장 성공으로 표시하지 않는다",()=>{
  assert.equal(confirmedSave({...stored,lastChangeNo:2,results:[unchanged]},reviewed),false);
  assert.equal(confirmedSave({...stored,lastChangeNo:3,results:[registered]},reviewed),false);
  for(const results of [
    [registered, replaced, unchanged], [registered,{...registered,changeNo:4,versionId:number(7)}],
    [registered,{...replaced,reservationId:number(9)}], [registered,{...replaced,outcome:"CANCELLED"}],
    [registered,{...replaced,previousVersionId:number(8)}], [registered,{...replaced,effectiveAt:at.effectiveAt}],
    [registered,{...replaced,changeNo:3}], [registered,{...replaced,changeNo:5}], [registered,{...replaced,versionId:registered.versionId}],
    [{...registered,reservationId:replacement.reservationId},replaced],
  ]) assert.equal(confirmedSave({...stored,results},reviewed),false);
  for(const results of [undefined,[],[registration,registration],[replacement,replacement],
    [{...registration,reservationId:replacement.reservationId},replacement]])
    assert.equal(confirmedSave(stored,{...reviewed,results}),false);
});

test("취소·유지·재계산은 기존 예약과 버전 번호를 모두 보존한다",()=>{
  for(const outcome of ["CANCELLED","KEPT","RECALCULATED"]) {
    const row = {...unchanged,...content,outcome,status:outcome==="CANCELLED"?"CANCELLED":"PLANNED"};
    const review = {...reviewed,documentType:"LOCAL",tenantId:"017",results:[row]};
    const changeNo = outcome==="KEPT"?null:3;
    const saved = {...review,lastChangeNo:changeNo??2,results:[{...row,changeNo}]};
    assert.ok(confirmedSave(saved,review));
    assert.equal(confirmedSave({...saved,results:[{...row,changeNo,versionId:number(9)}]},review),false);
  }
});

test("즉시 시행 신규 버전의 서버 시각은 달라질 수 있고 후속 예약은 원래 시행 시각을 지킨다",()=>{
  const direct = {...registration,status:"ACTIVE"};
  const review = {...reviewed,isImmediate:true,results:[direct,unchanged]};
  const created = {...direct,effectiveAt:"2027-01-30T11:20:30+09:00",changeNo:3,versionId:id};
  const saved = {...review,lastChangeNo:3,results:[created,unchanged]};
  assert.ok(confirmedSave(saved,review));
  assert.equal(confirmedSave({...saved,results:[created,{...unchanged,effectiveAt:created.effectiveAt}]},review),false);
  assert.equal(confirmedSave({...saved,results:[{...created,reservationId:reservation},unchanged]},review),false);
});

const { followUpIds } = require("../../src/lib/admin/policy.ts");

test("시행일이 바뀌면 초안은 유지하되 새 검토에서 선택된 예약만 다시 전송한다",()=>{
  const drafts = [{reservationId:reservation,body:"15일 초안",effectiveAt:"2027-02-18T12:00:00+09:00"},
    {reservationId:number(2),body:"25일 초안"}];
  const later = drafts.map(row=>({...row,needsConfirmation:true}));
  const selected = review => {
    const active = followUpIds(review,[]);
    return drafts.filter(row=>active.has(row.reservationId));
  };
  for (const documentType of ["TERMS","LOCAL"]) {
    assert.deepEqual(selected({documentType,results:later}),drafts);
    assert.deepEqual(selected(undefined),[]);
    assert.deepEqual(selected({documentType,results:[later[1]]}),[drafts[1]]);
    assert.deepEqual(selected({documentType,results:later}),drafts);
    assert.equal(drafts[0].effectiveAt,"2027-02-18T12:00:00+09:00");
  }
});

test("고지 기간 충돌이 남은 기확인 예약은 유지하고 검토 대상에서 빠진 예약은 제외한다",()=>{
  const conflicts=[{conflictType:"NOTICE_PERIOD_SHORT",reservationId:reservation},
    {conflictType:"FOLLOW_UP_UNCONFIRMED",reservationId:number(2)}];
  const sent=[reservation,number(2)];
  const review={...reviewed,isSavable:false,conflicts};
  assert.deepEqual([...followUpIds(review,sent)],[reservation]);
  assert.equal(canSave(review,sent),false);
  assert.equal(canSave({...review,isSavable:true,conflicts:[]},sent),false);
  assert.equal(canSave({...review,isSavable:true,conflicts:[]},[reservation]),true);
});

test("운영 정책의 후속 시각 조정 충돌은 확인 대상을 유지하고 저장은 막는다",()=>{
  const review={documentType:"LOCAL",conflicts:[{conflictType:"FOLLOW_UP_UNCONFIRMED",reservationId:reservation}],
    isSavable:false,results:[{...replacement,needsConfirmation:true}]};
  assert.deepEqual([...followUpIds(review,[reservation])],[reservation]);
  assert.equal(canSave(review,[reservation]),false);
});

function productForm(price, saleStatus="STOPPED") {
  const form = new FormData();
  for (const [name,value] of Object.entries({...pass,price,saleStatus})) form.append(name, String(value));
  return form;
}

test("POL-14 인상 예약을 판매 중지로 교체할 때 인상가 1,500원을 시행 직전 가격으로 쓰지 않는다",()=>{
  const active=[{...pass,price:1000}], planned=[{...pass,price:1500}];
  const replacement=readProducts(productForm(1000),planned,null);
  assert.equal(replacement[0].price,1000);
  assert.deepEqual(readProducts(productForm(1000),planned,active),replacement);
  assert.throws(()=>readProducts(productForm(1500),planned,active),/판매를 중지/);
  const body={...base,...at,action:"REPLACE",targetReservationId:reservation,summary:"판매 중지",body:"본문",products:replacement};
  assert.deepEqual(request("productReview",local,{body}).body,request("productSave",local,{key,body}).body);
});

test("POL-14 선행 예약이 여럿이면 현재가·선택한 예약가로 차단하지 않고 검토 충돌 시 저장을 막는다",()=>{
  const planned=[{...pass,price:1500}];
  for (const price of [1000,1200,1400,1500]) {
    const submitted=readProducts(productForm(price),planned,null);
    assert.equal(submitted[0].price,price);
  }
  assert.equal(canSave({isSavable:false,conflicts:[{conflictType:"PRODUCT_CHANGE_CONFLICT"}],results:[]}),false);
});

test("POL-14 판매 중인 상품의 신규 인상 예약과 기존 인상 예약 교체를 구분한다",()=>{
  for (const [action,price] of [["REGISTER",1500],["REPLACE",1200]]) {
    const rows=readProducts(productForm(price,"SELLING"),[{...pass,price:1000}],null);
    const body={...base,...at,action,summary:"인상",body:"본문",products:rows,
      ...(action==="REPLACE" && {targetReservationId:reservation})};
    const review=request("productReview",local,{body});
    assert.equal(review.body.products[0].price,price);
    assert.equal(review.body.targetReservationId,action==="REPLACE"?reservation:undefined);
    assert.deepEqual(request("productSave",local,{key,body}).body,review.body);
  }
});

function localSave(delta,preview=content) {
  const review = {...reviewed,documentType:"LOCAL",tenantId:"017",results:[{...registration,...preview}]};
  const saved = {...review,lastChangeNo:3,results:[{...registered,...content,...delta}]};
  return confirmedSave(saved,review);
}

test("상품 검토가 1,000원이고 저장 응답이 1,000,000원이면 완료로 인정하지 않는다",()=>{
  assert.equal(localSave({products:[{...daily,price:1000000},weekly]}),false);
});

test("상품 코드로 대조하되 이름·종류·이용시간·유효기간·판매 상태와 자료형도 일치해야 한다",()=>{
  for(const delta of [{productCode:"OTHER"},{productName:"다른 상품"},{productType:"MONTH"},
    {rideMinutes:10},{validityDays:10},{saleStatus:"STOPPED"},{price:"1000"},{validityDays:true}]) {
    assert.equal(localSave({products:[{...daily,...delta},weekly]}),false);
  }
  assert.ok(localSave({products:[weekly,daily]}));
});

test("상품 구성의 누락·추가·중복은 검토와 저장 어느 쪽에 있어도 거절한다",()=>{
  for(const products of [null,undefined,{},[daily],[weekly,weekly],[daily,weekly,{...daily,productCode:"OTHER"}]]) {
    assert.equal(localSave({products}),false);
    assert.equal(localSave({}, {...content,products}),false);
  }
  assert.equal(localSave({products:[daily,daily]}, {...content,products:[daily,daily]}),false);
});

test("운영 규칙의 요금·환불·도난·분실과 월별 운영시간 변경을 확인한다",()=>{
  const [feb,dec] = fullRule.monthlyOperatingHours;
  for(const delta of [{chargeUnitMinutes:2},{unitFee:2},{graceMinutes:5},{feeCap:0},{lossHours:24},
    {theftHours:5},{refundDays:8},{refundType:"PRORATED"},{monthlyOperatingHours:[dec,feb]},
    {monthlyOperatingHours:[{...feb,startTime:"07:00"},dec]},{monthlyOperatingHours:[feb]},
    {monthlyOperatingHours:[feb,{month:12,startTime:"00:00",endTime:"24:00"}]}]) {
    assert.equal(localSave({rule:{...fullRule,...delta}}),false);
  }
  assert.ok(localSave({rule:{...fare,
    refundType:"NONE",refundDays:7,monthlyOperatingHours:fullRule.monthlyOperatingHours}}));
});

test("검토 및 저장 응답 모두에서 운영 정책의 본문·요약·규칙·상품을 검증한다",()=>{
  for(const delta of [{body:"운영 정책 원문 "},{summary:"변경"},{rule:null},{products:null},{body:1},{summary:undefined}])
    assert.equal(localSave(delta),false);
  for(const delta of [{body:undefined},{rule:null},{products:undefined},{summary:1}])
    assert.equal(localSave(delta,{...content,...delta}),false);
});

test("약관 원문 또는 요약만 달라진 응답과 후속 예약 원문 변경도 거절한다",()=>{
  const text = {body:"서비스 약관",summary:"개정"};
  const review = {...reviewed,results:[{...registration,...text},{...replacement,...text}]};
  const save = (a,b) => confirmedSave({...stored,results:[{...registered,...text,...a},{...replaced,...text,...b}]},review);
  assert.ok(save({},{}));
  assert.equal(save({body:"서비스 약관 "},{}),false);
  assert.equal(save({summary:"다른 요약"},{}),false);
  assert.equal(save({},{body:"다른 약관"}),false);
  assert.equal(save({},{summary:undefined}),false);
});

test("신규 예약 번호와 즉시 적용 시각은 달라져도 동일한 운영 정책 내용만 승인한다",()=>{
  assert.ok(localSave({}));
  const direct = {...registration,...content,status:"ACTIVE"};
  const review = {...reviewed,documentType:"LOCAL",tenantId:"017",isImmediate:true,results:[direct]};
  const created = {...direct,effectiveAt:"2027-01-31T03:04:05+09:00",changeNo:3,versionId:id};
  assert.ok(confirmedSave({...review,lastChangeNo:3,results:[created]},review));
  assert.equal(confirmedSave({...review,lastChangeNo:3,results:[{...created,summary:"다른 요약"}]},review),false);
});

test("약관 응답에 본문이 없을 때 POL-07의 버전·예약과 검토한 전체 원문·요약을 재확인한다",()=>{
  const {confirmedTermsText} = require("../../src/lib/admin/policy.ts");
  for (const row of [registered,replaced,{...unchanged,outcome:"CANCELLED"},{...registered,reservationId:null}]) {
    const detail = {versionId:row.versionId,reservationId:row.reservationId,body:"기존 약관과 추가 내용",summary:"변경"};
    const match = delta => confirmedTermsText(row,{...detail,...delta},detail.body,detail.summary);
    assert.ok(match({}));
    for (const delta of [{body:"추가 내용"},{summary:"불일치"},{summary:null},{versionId:number(18)},{reservationId:number(19)}])
      assert.equal(match(delta),false);
    assert.equal(confirmedTermsText({...row,body:"다른 원문"},detail,detail.body,detail.summary),false);
  }
});
