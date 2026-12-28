/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { login, authorized, checkReady, logout, localProfile: current, refreshLockMs } = require("../../src/lib/admin/session.ts");
const { GATEWAY_TIMEOUT_MS } = require("../../src/lib/admin/gateway.ts");
const { checkSessionConfig, snapshot, replace } = require("../../src/lib/admin/session-store.ts");

function setup(t) {
  const old = process.env;
  t.after(() => { process.env = old; });
  process.env = { ADMIN_WEB_LOCAL_MODE: "true", ADMIN_WEB_ORIGIN: "http://127.0.0.1:3000",
    MODUTA_GATEWAY_URL: "http://127.0.0.1:8080" };
  const profile = { roleCode: "TENANT_MASTER", tenantId: "002", sessionType: "READY_CHECK_PENDING",
    isChangeRequired: false, isReadyPending: true, accessToken:"stub", refreshToken:"stub1",
    accessExpiresAt: new Date(Date.now()+60000).toISOString(),
    sessionAbsoluteExpiresAt: new Date(Date.now()+120000).toISOString() };
  const calls = [], reply = [() => Response.json({data:profile})];
  t.mock.method(global, "fetch", async (url, options) => {
    calls.push({ url, options });
    return reply.shift()();
  });
  return { profile, calls, reply };
}
const signIn = () => login("", {loginId:"sample",password:"fixture"});
const pending = () => Response.json({code:"GWY_READY_CHECK_PENDING"},{status:403});
const expired = () => Response.json({code:"GWY_TOKEN_EXPIRED"},{status:401});
const ready = () => Response.json({data:{tenantId:"002"}});
const work = {method:"GET",path:"/admin/tenant/tenants/002"};

test("대기 세션은 소속 상세 확인만 허용하고 403 뒤 200이면 절대 만료와 컨텍스트를 유지한다",async t=>{
  const {calls,reply}=setup(t);
  reply.push(pending,ready,ready);
  const {id,profile}=await signIn();
  await assert.rejects(authorized(id,profile.context,work),{status:403});
  await assert.rejects(checkReady(id,"other"),{status:409});
  await assert.rejects(checkReady(id,profile.context),{status:403,code:"GWY_READY_CHECK_PENDING"});
  assert.equal((await current(id)).sessionType,"READY_CHECK_PENDING");
  assert.deepEqual(await checkReady(id,profile.context),{ready:true});
  assert.deepEqual(await current(id),{...profile,sessionType:"NORMAL"});
  await checkReady(id,profile.context);
  assert.equal(calls.length,3);
  for (const {url,options} of calls.slice(1)) {
    assert.equal(url,"http://127.0.0.1:8080/api/admin/tenant/tenants/002");
    assert.equal(options.method,"GET");
    assert.equal(options.cache,"no-store");
    assert.equal(options.headers.has("X-Tenant-ID"),false);
  }
  await authorized(id,profile.context,work);
});

test("일반 거절·5xx·누락·다른 소속·202는 준비 승격 불가, 세션 종료는 즉시 삭제",async t=>{
  const {reply}=setup(t);
  reply.push(()=>Response.json({code:"TNT_TENANT_SCOPE_DENIED"},{status:403}),
    ()=>Response.json({},{status:503}),()=>Response.json({data:{}}),()=>Response.json({data:{tenantId:"001"}}),
    ()=>Response.json({data:{tenantId:"002"}},{status:202}),()=>Response.json({code:"GWY_SESSION_ENDED"},{status:401}));
  const {id,profile}=await signIn();
  for(const code of ["TNT_TENANT_SCOPE_DENIED","ADMIN_HTTP","ADMIN_RESPONSE","GWY_TENANT_MISMATCH","ADMIN_RESPONSE"]) {
    await assert.rejects(checkReady(id,profile.context),{code});
    assert.equal((await current(id)).sessionType,"READY_CHECK_PENDING");
  }
  await assert.rejects(checkReady(id,profile.context),{status:401});
  assert.equal(await current(id),undefined);
});

test("대기 중 실제 401 만료만 교체, ACC-11이 NORMAL이어도 상세 200까지 제한",async t=>{
  const {calls,reply,profile:initial}=setup(t);
  reply.push(expired,()=>Response.json({data:{...initial,sessionType:"NORMAL",refreshToken:"stub2"}}),pending,ready);
  const {id,profile}=await signIn();
  await assert.rejects(checkReady(id,profile.context),{code:"GWY_READY_CHECK_PENDING"});
  await assert.rejects(authorized(id,profile.context,work),{status:403});
  await checkReady(id,profile.context);
  assert.equal((await current(id)).sessionType,"NORMAL");
  assert.equal(calls.filter(c=>c.url.endsWith("token-refreshes")).length,1);
});

test("대기 조회 도중 로그아웃하면 늦은 200이 세션을 복원하지 않는다",async t=>{
  const {calls,reply}=setup(t);
  const delayed=Promise.withResolvers(), started=Promise.withResolvers();
  reply.push(()=>{started.resolve();return delayed.promise;},()=>Response.json({data:{result:"ENDED"}}));
  const {id,profile}=await signIn();
  const inflight=checkReady(id,profile.context);
  await started.promise;
  await logout(id,profile.context);
  delayed.resolve(ready());
  await assert.rejects(inflight,{status:401});
  assert.equal(await current(id),undefined);
  assert.ok(calls[2].url.endsWith("/api/account/logouts"));
});

test("갱신 잠금이 만료되면 늦은 성공·새 로그인과 경합해도 같은 토큰을 다시 보내지 않는다",async t=>{
  const {calls,reply,profile:initial}=setup(t);
  const delayed=Promise.withResolvers(), started=Promise.withResolvers();
  reply.push(expired,()=>{started.resolve();return delayed.promise;},()=>Response.json({data:initial}));
  const {id,profile}=await signIn();
  const inflight=checkReady(id,profile.context);
  await started.promise;
  const deadline=(await snapshot(id)).value.rotatingUntil;
  assert.ok(refreshLockMs>GATEWAY_TIMEOUT_MS+3500*3);
  t.mock.method(Date,"now",()=>deadline);
  const other=await signIn();
  delayed.resolve(Response.json({data:{...initial,refreshToken:"stub2"}}));
  await assert.rejects(inflight,{status:401});
  await assert.rejects(checkReady(id,profile.context),{status:401});
  assert.equal((await current(other.id)).context,other.profile.context);
  assert.equal(calls.filter(c=>c.url.endsWith("token-refreshes")).length,1);
});

test("운영 Redis·키 누락 또는 비정규 Base64는 메모리로 대체하지 않는다",t=>{
  setup(t);
  delete process.env.ADMIN_WEB_LOCAL_MODE;
  const config={status:503,code:"ADMIN_SESSION_CONFIG"};
  assert.throws(checkSessionConfig,config);
  Object.assign(process.env,{ADMIN_SESSION_REDIS_HOST:"localhost",ADMIN_SESSION_REDIS_USERNAME:"fixture",
    ADMIN_SESSION_REDIS_PASSWORD:"fixture"});
  for (const key of ["",Buffer.alloc(31).toString("base64"),Buffer.alloc(33).toString("base64"),
    Buffer.alloc(32).toString("base64")+"\n"]) {
    process.env.ADMIN_SESSION_ENCRYPTION_KEY=key;
    assert.throws(checkSessionConfig,config);
  }
  process.env.ADMIN_SESSION_ENCRYPTION_KEY=Buffer.alloc(32,1).toString("base64");
  assert.doesNotThrow(checkSessionConfig);
  process.env.ADMIN_SESSION_REDIS_USERNAME="default";
  assert.throws(checkSessionConfig,config);
  process.env.ADMIN_SESSION_REDIS_USERNAME="fixture";
  delete process.env.ADMIN_SESSION_REDIS_HOST;
  assert.throws(checkSessionConfig,config);
});

test("암호문 교체·변조는 해당 세션만 무효화한다",async t=>{
  const {reply,profile:initial}=setup(t);
  reply.push(()=>Response.json({data:initial}));
  const a=await signIn(), b=await signIn();
  const before=await snapshot(a.id);
  const entry=[...global.adminLocal.values()].find(v=>v.raw===before.raw);
  entry.raw=(await snapshot(b.id)).raw;
  assert.equal(await current(a.id),undefined);
  assert.equal(await replace(a.id,before,before.value),false);
  assert.equal((await current(b.id)).context,b.profile.context);
  process.env.ADMIN_SESSION_ENCRYPTION_KEY=Buffer.alloc(32,2).toString("base64");
  assert.equal(await current(b.id),undefined);
});
