/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const {requestFor,uuid7} = require("../../src/lib/admin/commands.ts");
const {requestId} = require("../../src/lib/admin/client.ts");
const user = {roleCode:"TENANT_GENERAL",tenantId:"012",sessionType:"NORMAL"};
const spec = {roles:["TENANT_GENERAL"],method:"GET",path:"/admin/test/:item",region:"own",query:["name"]};
const params = {item:"abc"};
test("분리된 요청 경로, 세션 지자체, 조회 조건, UUIDv7",()=>{
  const req = requestFor(spec,user,{params,query:{name:"x&tenantId=025"}});
  assert.equal(req.path,"/admin/test/abc?name=x%26tenantId%3D025");
  assert.equal(req.tenantId,"012");
  assert.match(requestId(),uuid7);
});
test("다른 지역, 제한 세션, 다른 역할, 허용되지 않은 필드와 경로 차단",()=>{
  for(const args of [{params,tenantId:"010"},{params,body:{targetTenantId:"022"}},{params,query:{token:"x"}},{params:{item:"../me"}},{params,body:{}}])
    assert.throws(()=>requestFor(spec,user,args));
  for(const profile of [{...user,roleCode:"ROOT"},{...user,sessionType:"READY_CHECK_PENDING"}])
    assert.throws(()=>requestFor(spec,profile,{params}));
});
const {menusFor} = require("../../src/lib/admin/navigation.ts");
test("메뉴와 직접 주소는 역할별 동일 목록으로 검사",()=>{
  const paths = roleCode => menusFor({...user,roleCode}).map(menu=>menu.path);
  assert.ok(paths("TENANT_MASTER").includes("/seoul/drivers"));
  assert.ok(!paths("TENANT_GENERAL").includes("/seoul/drivers"));
  assert.ok(!paths("ROOT").includes("/national/accounts"));
  assert.ok(!paths("ACCOUNT_OPERATOR").includes("/platform/accounts"));
  assert.ok(!paths("CENTRAL_GENERAL").includes("/seoul/stations"));
  assert.deepEqual(menusFor({...user,sessionType:"FIRST_CHANGE_RESTRICTED"}),[]);
});
