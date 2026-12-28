/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { login, authorized, logout, change, localProfile: current, sessionProfile } = require("../../src/lib/admin/session.ts");
const { home } = require("../../src/lib/admin/access.ts");
for (const name of Object.keys(process.env)) if (name.startsWith("ADMIN_SESSION_")) delete process.env[name];
process.env.ADMIN_WEB_LOCAL_MODE="true";
process.env.ADMIN_WEB_ORIGIN="http://127.0.0.1:3000";
process.env.MODUTA_GATEWAY_URL = "http://127.0.0.1:8080";
const input = { loginId: "test", password: "fake", roleCode: "ROOT" };
const normal = { accessToken:"access", refreshToken:"refresh", sessionType:"NORMAL",
  roleCode:"TENANT_GENERAL", tenantId:"002", isChangeRequired:false, isReadyPending:false,
  accessExpiresAt:new Date(Date.now()+60000).toISOString(), sessionAbsoluteExpiresAt:new Date(Date.now()+86400000).toISOString() };
const first = { ...normal, sessionType:"FIRST_CHANGE_RESTRICTED", isChangeRequired:true, roleCode:"TENANT_MASTER" };
const api = { path:"/admin/station/stations", method:"GET", tenantId:"002" };
function mock(t, ...responses) {
  const calls = [];
  t.mock.method(global, "fetch", async (url, options) => {
    calls.push({url, ...options, body: options.body && JSON.parse(options.body)});
    const data = responses.shift();
    assert.ok(data, "unexpected request");
    return data instanceof Response ? data : Response.json({data});
  });
  return calls;
}
const expired = () => Response.json({ code:"GWY_TOKEN_EXPIRED" }, {status:401});
test("ACC-09 sends only credentials, never exposes tokens or trusts client role/tenant", async t => {
  const calls = mock(t, normal);
  const {id,profile} = await login("", input);
  assert.deepEqual(calls[0].body,{loginId:"test",password:"fake"});
  assert.equal(calls[0].url,"http://127.0.0.1:8080/api/account/logins/admin");
  assert.equal(home(profile),"/seoul");
  assert.equal(JSON.stringify(profile).includes("Token"),false);
  await assert.rejects(authorized(id,profile.context,{...api,tenantId:"001"}),{status:403});
  await assert.rejects(authorized(id,"old-tab",api),{status:409});
  assert.equal(calls.length,1);
});
test("ACC-09 rejects failures, missing tenant, citizen and inconsistent session", async t => {
  mock(t, Response.json({code:"GWY_RATE_LIMITED"},{status:429,headers:{"retry-after":"15"}}),
    {...normal,tenantId:null},{...normal,roleCode:"CITIZEN"},{...first,isChangeRequired:false});
  await assert.rejects(login("",input),{status:429,retryAfter:15});
  for(const status of [502,403,502]) await assert.rejects(login("",input),{status});
});
test("ACC-11 coalesces expiration and retries once with new bearer",async t=>{
  const calls=mock(t,normal,expired(),expired(),{...normal,accessToken:"new",refreshToken:"next"},[],[]);
  const {id,profile}=await login("",input);
  await Promise.all([1,2].map(()=>authorized(id,profile.context,api)));
  assert.deepEqual(calls[3].body,{refreshToken:"refresh"});
  assert.equal(calls[4].headers.get("Authorization"),"Bearer new");
  assert.equal(calls[5].headers.get("X-Tenant-ID"),"002");
  assert.equal(calls.length,6);
});
test("ACC-11 lost response invalidates session without replay", async t=>{
  const calls=mock(t,normal,expired(),new Response("bad"));
  const {id,profile}=await login("",input);
  await assert.rejects(authorized(id,profile.context,api),{status:401});
  await assert.rejects(sessionProfile(id,profile.context),{status:401});
  assert.equal(calls.length,3);
});
test("ACC-12 retries only logout with same credential, clears local state on failure",async t=>{
  const err=()=>new Response("down",{status:503});
  const calls=mock(t,normal,err(),err());
  const {id,profile}=await login("",input);
  await assert.rejects(logout(id,profile.context),{status:503});
  assert.equal(await current(id),undefined);
  assert.deepEqual(calls[1].body,{accessToken:"access"});
  assert.deepEqual(calls[1].body,calls[2].body);
});
test("ACC-20 requires restricted session and new credentials, pending never gets admin access", async t=>{
  const calls=mock(t,first,{result:"CHANGED",session:{...normal,roleCode:first.roleCode,sessionType:"READY_CHECK_PENDING",isReadyPending:true}});
  const {id,profile}=await login("",input);
  assert.equal(home(profile),"/first-password");
  await assert.rejects(authorized(id,profile.context,api),{status:403});
  const body={currentPassword:"test",newPassword:"Example!2027"};
  const next=await change(id,{context:profile.context,...body});
  assert.equal(await current(id),undefined);
  assert.equal(home(next.profile),"/ready");
  assert.deepEqual(calls[1].body,body);
  assert.equal(calls[1].method,"PUT");
  await assert.rejects(authorized(next.id,next.profile.context,api),{status:403});
});
test("ACC-20 changed without session requires login",async t=>{
  mock(t,first,{result:"CHANGED_LOGIN_REQUIRED"});
  const {id,profile}=await login("",input);
  assert.equal(await change(id,{context:profile.context,currentPassword:"test",newPassword:"Newtime!1"}),null);
  assert.equal(await current(id),undefined);
});

test("응답에 타 지자체 식별자가 섞이면 목록 전체를 차단",async t=>{
  mock(t,normal,[{tenantId:"002"},{tenantId:"003"}],[{stationId:"001-test"}]);
  const {id,profile}=await login("",input);
  for(let i=0;i<2;i++) await assert.rejects(authorized(id,profile.context,api),{status:403});
});
test("ACC-12 access 만료 시 refresh 한 개만 보내고 NOT_CURRENT는 종료 미확인",async t=>{
  const calls=mock(t,normal,{result:"NOT_CURRENT"});
  const {id,profile}=await login("",input);
  t.mock.method(Date,"now",()=>Date.parse(normal.accessExpiresAt)+1);
  await assert.rejects(logout(id,profile.context), {status:502,code:"ADMIN_LOGOUT_UNCONFIRMED"});
  assert.deepEqual(calls[1].body,{refreshToken:"refresh"});
  assert.equal(await current(id),undefined);
});
test("절대 만료 시 갱신이나 보호 요청 없이 세션 폐기",async t=>{
  const calls=mock(t,normal);
  const {id,profile}=await login("",input);
  t.mock.method(Date,"now",()=>profile.expiresAt);
  await assert.rejects(authorized(id,profile.context,api),{status:401});
  assert.equal(calls.length,1);
});
test("GWY_SESSION_ENDED는 재발급하지 않으며 반복 만료에도 한 번만 교체",async t=>{
  const calls=mock(t,normal,Response.json({code:"GWY_SESSION_ENDED"},{status:401}),
    normal,expired(),{...normal,accessToken:"two",refreshToken:"next"},expired());
  for(let i=0;i<2;i++){
    const {id,profile}=await login("",input);
    await assert.rejects(authorized(id,profile.context,api),{status:401});
    assert.equal(await current(id),undefined);
  }
  assert.equal(calls.filter(c=>c.url.endsWith("token-refreshes")).length,1);
});
test("인증 요청이 네트워크 오류로 실패하면 성공 처리하지 않음",async t=>{
  t.mock.method(global,"fetch",async()=>{ throw Error("offline"); });
  await assert.rejects(login("",input),{status:502,code:"ADMIN_NETWORK"});
});

test("시계상 Access 만료와 세션 확인만으로 ACC-11을 호출하지 않음",async t=>{
  const calls=mock(t,normal,{isValid:true},[]);
  const {id,profile}=await login("",input);
  t.mock.method(Date,"now",()=>Date.parse(normal.accessExpiresAt)+1);
  assert.deepEqual(await sessionProfile(id,profile.context),profile);
  await authorized(id,profile.context,api);
  assert.equal(calls.length,3);
  assert.equal(calls[1].url, "http://127.0.0.1:8080/api/me/gateway/sessions/current");
  assert.equal(calls[1].headers.get("Authorization"),"Bearer access");
  assert.equal(calls[2].headers.get("Authorization"),"Bearer access");
});
test("401 외의 만료 코드, 일반 403, 503은 ACC-11을 호출하지 않음", async t=>{
  const cases=[[403,"GWY_TOKEN_EXPIRED"],[403,"GWY_READY_CHECK_PENDING"],[503,"GWY_UPSTREAM_UNAVAILABLE"]];
  const calls=mock(t,normal,...cases.map(([status,code])=>Response.json({code},{status})));
  const {id,profile}=await login("",input);
  for(const [status,code] of cases) await assert.rejects(authorized(id,profile.context,api),{status,code});
  assert.equal(calls.length,4);
});
test("이미 교체된 Access에 대한 뒤늦은 만료와 교체 도중 합류한 요청이 갱신 한 번을 공유",async t=>{
  const slow = Promise.withResolvers();
  const swap = Promise.withResolvers();
  const started = Promise.withResolvers();
  let oldCalls=0, rotations=0, completed=0;
  t.mock.method(global,"fetch",async (url,options)=>{
    if(url.endsWith("logins/admin")) return Response.json({data:normal});
    if(url.endsWith("token-refreshes")){
      rotations++;
      started.resolve();
      await swap.promise;
      return Response.json({data:{...normal,accessToken:"rotated",refreshToken:"next"}});
    }
    if(options.headers.get("Authorization")==="Bearer access") {
      if(++oldCalls===1) await slow.promise;
      return expired();
    }
    completed++;
    return Response.json({data:[]});
  });
  const {id,profile}=await login("",input);
  const send=()=>authorized(id,profile.context,api);
  const late=send(), immediate=send();
  await started.promise;
  const joining=send();
  swap.resolve();
  await Promise.all([immediate,joining]);
  slow.resolve();
  await late;
  assert.deepEqual({oldCalls,rotations,completed},{oldCalls:2,rotations:1,completed:3});
});
test("준비 확인 대기 중에는 비밀번호 변경과 일반 업무를 모두 금지",async t=>{
  const calls=mock(t,{...normal,roleCode:"TENANT_MASTER",sessionType:"READY_CHECK_PENDING",isReadyPending:true});
  const {id,profile}=await login("",input);
  assert.equal(home(profile),"/ready");
  await assert.rejects(change(id,{context:profile.context,currentPassword:"test",newPassword:"Newpass!1"}),{status:403});
  await assert.rejects(authorized(id,profile.context,api),{status:403});
  assert.equal(calls.length,1);
});
test("Gateway 외부 접두어 중복 금지, 관리자 명령에 시민 전용 경로 없음",async t=>{
  const {registry}=require("../../src/lib/admin/registry.ts");
  const {gateway}=require("../../src/lib/admin/gateway.ts");
  const calls=mock(t);
  for(const {path} of Object.values(registry)) assert.match(path,/^\/(admin|central|ops)\//);
  await assert.rejects(gateway({path:"/api/account/logins/admin",method:"POST"}),{status:400});
  assert.equal(calls.length,0);
});

test("세션 저장소 버전 충돌과 지연 응답이 종료된 세션을 복원하지 않음",async t=>{
  const {snapshot,replace}=require("../../src/lib/admin/session-store.ts");
  mock(t,normal,{result:"ENDED"});
  const {id,profile}=await login("",input);
  const before=await snapshot(id);
  assert.ok(before.raw && !before.raw.includes('"access"') && !before.raw.includes(profile.context));
  assert.equal(await replace(id,before,before.value),true);
  assert.equal(await replace(id,before,before.value),false);
  const old=await snapshot(id);
  await logout(id,profile.context);
  assert.equal(await replace(id,old,old.value),false);
  assert.equal(await current(id),undefined);
});
test("공유 저장소 설정 오류 시 메모리 세션을 사용하지 않음",async t=>{
  mock(t,normal);
  const {id}=await login("",input);
  try {
    process.env.ADMIN_SESSION_REDIS_URL="http://localhost";
    await assert.rejects(current(id),{status:503,code:"ADMIN_SESSION_CONFIG"});
  } finally {
    delete process.env.ADMIN_SESSION_REDIS_URL;
  }
});
test("ACC-11 도중 로그아웃하면 새 자격으로 종료하며 이후 요청을 차단",async t=>{
  const started=Promise.withResolvers(), finish=Promise.withResolvers();
  const ended=[];
  t.mock.method(global,"fetch",async(url,options)=>{
    if(url.endsWith("logins/admin")) return Response.json({data:normal});
    if(url.endsWith("token-refreshes")){
      started.resolve();
      await finish.promise;
      return Response.json({data:{...normal,accessToken:"rotated",refreshToken:"next"}});
    }
    if(url.endsWith("logouts")){
      ended.push(JSON.parse(options.body));
      return Response.json({data:{result:"ENDED"}});
    }
    if(options.headers.get("Authorization")==="Bearer access") return expired();
    return Response.json({data:[]});
  });
  const {id,profile}=await login("",input);
  const work=authorized(id,profile.context,api);
  await started.promise;
  const end=logout(id,profile.context);
  finish.resolve();
  await Promise.all([work,end]);
  assert.deepEqual(ended,[{accessToken:"rotated"}]);
  assert.equal(await current(id),undefined);
});
test("동일한 임시 비밀번호 변경 요청을 동시에 받아도 한 번만 제출", async t=>{
  const calls=mock(t,first,{result:"CHANGED_LOGIN_REQUIRED"});
  const {id,profile}=await login("",input);
  const submit=()=>change(id,{context:profile.context,currentPassword:"test",newPassword:"NewPass!1"});
  const results=await Promise.allSettled([submit(),submit()]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  assert.equal(results.find(r=>r.status==="rejected").reason.code,"ADMIN_BUSY");
  assert.equal(calls.length,2);
});
