/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { login, sessionProfile, localProfile, logout, change, checkReady } = require("../../src/lib/admin/session.ts");
const { snapshot } = require("../../src/lib/admin/session-store.ts");

const endpoint = "http://127.0.0.1:8080/api/me/gateway/sessions/current";
const denied = (status, code) => Response.json({code}, {status});
const success = () => Response.json({data:{isValid:true}});
const loginInput = {loginId:"example", password:"fixture"};
const signIn = () => login("", loginInput);
const probe = ({id, profile}) => sessionProfile(id, profile.context);
function fixture(t) {
  const prior = process.env;
  process.env = { ADMIN_WEB_LOCAL_MODE:"true", ADMIN_WEB_ORIGIN:"http://127.0.0.1:3000",
    MODUTA_GATEWAY_URL:"http://127.0.0.1:8080" };
  t.after(() => { process.env = prior; });
  const normal = {roleCode:"TENANT_MASTER", tenantId:"007", sessionType:"NORMAL", isChangeRequired:false, isReadyPending:false,
    accessToken:"access", refreshToken:"refresh", accessExpiresAt:new Date(Date.now()+60000).toISOString(),
    sessionAbsoluteExpiresAt:new Date(Date.now()+3600000).toISOString()};
  const calls = [], replies = [];
  t.mock.method(global, "fetch", async (url, options) => {
    calls.push({url, ...options, body: options.body && JSON.parse(options.body)});
    if (url.endsWith("/logins/admin")) return Response.json({data:normal});
    return replies.shift()();
  });
  return { normal, calls, replies };
}

test("#271 같은 로그인 확인 16건을 병합하고 완료 후 재사용하지 않으며 자격과 절대 만료를 그대로 유지", async t => {
  const {calls, replies} = fixture(t);
  const s = await signIn(), other = await signIn();
  const original = await snapshot(s.id);
  const gate = Promise.withResolvers();
  replies.push(() => gate.promise, success, success);
  const requests = Array.from({length:16}, () => probe(s));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 3);
  await assert.rejects(sessionProfile(s.id, other.profile.context), {status:409});
  assert.deepEqual(await probe(other), other.profile);
  gate.resolve(success());
  for (const result of await Promise.all(requests)) assert.deepEqual(result,s.profile);
  await probe(s);
  assert.equal(calls.length,5);
  for (const call of calls.slice(2)) {
    assert.equal(call.url,endpoint);
    assert.equal(call.method,"GET");
    assert.equal(call.cache,"no-store");
    assert.equal(call.headers.get("Authorization"),"Bearer access");
    assert.equal(call.headers.has("X-Tenant-ID"),false);
    assert.equal(call.body,undefined);
  }
  assert.ok((await snapshot(s.id)).raw === original.raw);
});

for (const roleCode of ["ROOT", "ACCOUNT_OPERATOR", "BILLING_OPERATOR", "CENTRAL_MASTER",
  "CENTRAL_GENERAL", "TENANT_MASTER", "TENANT_GENERAL"]) {
  test("#271 " + roleCode + " HTTP 200과 isValid=true 확인 후 동일 세션 유지", async t => {
    const {normal,calls,replies} = fixture(t);
    Object.assign(normal, {roleCode, tenantId:roleCode.startsWith("TENANT_") ? "007" : null});
    const s = await signIn();
    const original = await snapshot(s.id);
    replies.push(success);
    assert.deepEqual(await probe(s), s.profile);
    assert.equal((await snapshot(s.id)).raw, original.raw);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url, endpoint);
    assert.equal(calls[1].cache, "no-store");
  });
}

test("#271 구형 valid와 잘못된 성공 응답은 거부하고 정상 응답으로만 복구", async t => {
  const {calls,replies} = fixture(t);
  const s = await signIn();
  const original = await snapshot(s.id);
  for (const response of [
    ...[true, false, null, "true", 1].map(valid => Response.json({data:{valid}})),
    Response.json({data:{valid:true}},{status:202}),
    Response.json({data:{valid:true,isValid:false}}),
    Response.json({isValid:true}),
    Response.json({data:null}),
    Response.json({data:{}}),
    Response.json({}),
    new Response("{"),
    ...[false, null, "true", 1, [], {}].map(isValid => Response.json({data:{isValid}})),
    ...[201, 202, 206].map(status => Response.json({data:{isValid:true}},{status})),
    new Response(null,{status:204}),
  ]) {
    replies.push(() => response);
    await assert.rejects(probe(s), {status:502, code:"ADMIN_RESPONSE"});
    assert.equal((await snapshot(s.id)).raw, original.raw);
  }
  replies.push(success);
  assert.deepEqual(await probe(s), s.profile);
  assert.ok(calls.slice(1).every(c => c.url === endpoint && c.cache === "no-store"));
});

test("#271 잘못된 응답과 일시 장애는 인증하지 않고 웹 세션은 재시도용으로 보존", async t => {
  const {calls,replies} = fixture(t);
  const s = await signIn();
  for (const [status,code] of [[404,"GWY_NOT_FOUND"],[503,"GWY_SESSION_CHECK_UNAVAILABLE"],
      [403,"GWY_FORBIDDEN"],[401,"UNEXPECTED"],[503,"GWY_TOKEN_EXPIRED"]]) {
    replies.push(() => denied(status,code));
    await assert.rejects(probe(s), status === 401 ? {status:502,code:"ADMIN_RESPONSE"} : {status,code});
    assert.deepEqual(await localProfile(s.id), s.profile);
  }
  replies.push(success);
  assert.deepEqual(await probe(s),s.profile);
  assert.ok(calls.slice(1).every(c => c.url === endpoint));
});

for (const code of ["GWY_SESSION_ENDED","GWY_AUTH_REQUIRED"]) {
  test("#271 " + code + " 웹 세션만 폐기하고 다른 로그인을 유지", async t => {
    const {calls,replies} = fixture(t);
    const s = await signIn(), other = await signIn();
    replies.push(() => denied(401, code));
    await assert.rejects(probe(s),{status:401,code});
    assert.equal(await localProfile(s.id),undefined);
    assert.deepEqual(await localProfile(other.id),other.profile);
    assert.equal(calls.length,3);
  });
}

test("#271 제한 응답은 업무를 허용하지 않고 대기 중에는 소속 TNT-02만 사용",async t => {
  const {calls,replies} = fixture(t);
  const first = await signIn(), waiting = await signIn();
  replies.push(() => denied(403,"GWY_PASSWORD_CHANGE_REQUIRED"), () => denied(403,"GWY_READY_CHECK_PENDING"),
    () => Response.json({data:{tenantId:"007"}}));
  assert.equal((await probe(first)).sessionType,"FIRST_CHANGE_RESTRICTED");
  for(let n=0; n<2; n++) assert.equal((await probe(waiting)).sessionType,"READY_CHECK_PENDING");
  assert.equal(calls.length,4);
  assert.deepEqual(await checkReady(waiting.id,waiting.profile.context),{ready:true});
  assert.ok(calls[4].url.endsWith("/api/admin/tenant/tenants/007"));
  assert.deepEqual(await localProfile(waiting.id),waiting.profile);
});

test("#271 갱신 재시도 후 다시 만료되면 종료하며 이전 refresh를 재전송하지 않음",async t => {
  const {normal,calls,replies} = fixture(t);
  const s = await signIn();
  const timeout = () => denied(401,"GWY_TOKEN_EXPIRED");
  replies.push(timeout, () => Response.json({data:{...normal,accessToken:"new",refreshToken:"next"}}),timeout);
  await assert.rejects(probe(s),{status:401});
  assert.equal(await localProfile(s.id),undefined);
  assert.equal(calls.length,4);
  assert.equal(calls[1].url,endpoint);
  assert.equal(calls[3].url,endpoint);
  assert.equal(calls[3].headers.get("Authorization"),"Bearer new");
  assert.ok(calls[2].url.endsWith("/account/token-refreshes"));
});

test("#271 이전 확인이 ACC-20 중 늦게 종료되어도 변경 세션을 삭제하지 않음",async t => {
  const {normal,replies} = fixture(t);
  Object.assign(normal, {sessionType:"FIRST_CHANGE_RESTRICTED",isChangeRequired:true});
  const s = await signIn();
  const old = Promise.withResolvers(), changing = Promise.withResolvers();
  replies.push(() => old.promise, () => changing.promise);
  const delayed = probe(s);
  await new Promise(resolve => setImmediate(resolve));
  const submit = change(s.id,{context:s.profile.context,currentPassword:"test",newPassword:"Changed!1"});
  await new Promise(resolve => setImmediate(resolve));
  old.resolve(denied(401,"GWY_SESSION_ENDED"));
  await assert.rejects(delayed,{status:409,code:"ADMIN_BUSY"});
  await assert.rejects(probe(s),{status:409,code:"ADMIN_BUSY"});
  changing.resolve(Response.json({data:{result:"CHANGED",session:{...normal,sessionType:"READY_CHECK_PENDING",
    isChangeRequired:false,isReadyPending:true}}}));
  const next = await submit;
  assert.equal((await probe(next)).sessionType,"READY_CHECK_PENDING");
});

test("ACC-12 전송 중 만료된 Access에 한해 직전 교체를 마친 현재 refresh로 종료만 재시도",async t => {
  const {normal,calls,replies} = fixture(t);
  const s = await signIn();
  replies.push(() => denied(401,"GWY_TOKEN_EXPIRED"),
    () => Response.json({data:{...normal,accessToken:"new",refreshToken:"next"}}),success,
    () => {
      t.mock.method(Date,"now",()=> Date.parse(normal.accessExpiresAt)+1);
      return Response.json({data:{result:"NOT_CURRENT"}});
    }, () => Response.json({data:{result:"ENDED"}}));
  await probe(s);
  // Send one second before Access expiry. The mocked reply crosses that
  // boundary while the logout lease and server request are still live.
  t.mock.method(Date,"now",()=> Date.parse(normal.accessExpiresAt)-1000);
  await logout(s.id,s.profile.context);
  assert.equal(calls.length,6);
  assert.deepEqual(calls.slice(4).map(c => c.body),[{accessToken:"new"},{refreshToken:"next"}]);
  for (const call of calls.slice(4)) assert.ok(call.url.endsWith("/api/account/logouts"));
  assert.equal(await localProfile(s.id),undefined);
});

test("ACC-12 응답 유실은 한 번만 재시도하고 NOT_CURRENT는 종료 확인으로 취급하지 않음", async t => {
  const {calls,replies} = fixture(t);
  const s = await signIn();
  replies.push(() => { throw Error("offline"); }, () => Response.json({data:{result:"NOT_CURRENT"}}));
  await assert.rejects(logout(s.id,s.profile.context),{status:502,code:"ADMIN_LOGOUT_UNCONFIRMED"});
  await assert.rejects(logout(s.id,s.profile.context),{status:502});
  assert.equal(calls.length,3);
  assert.deepEqual(calls[1].body,calls[2].body);
  assert.equal(await localProfile(s.id),undefined);
});
