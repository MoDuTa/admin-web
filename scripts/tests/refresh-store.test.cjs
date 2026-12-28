/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const store = require("../../src/lib/admin/session-store.ts");
const { ApiError } = require("../../src/lib/admin/gateway.ts");
const { login, checkReady } = require("../../src/lib/admin/session.ts");

async function pendingSession(t, failure) {
  let session;
  t.after(() => session && store.remove(session.id));
  const config = {
    ADMIN_WEB_LOCAL_MODE: "true", ADMIN_WEB_ORIGIN: "http://127.0.0.1:3000",
    MODUTA_GATEWAY_URL: "http://127.0.0.1:8080", TRUST_CLOUDFRONT_VIEWER_ADDRESS: "false",
  };
  const sessionKeys = Object.keys(process.env).filter(key => key.startsWith("ADMIN_SESSION_"));
  for (const key of [...sessionKeys, ...Object.keys(config)]) {
    const original = process.env[key];
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
    delete process.env[key];
  }
  Object.assign(process.env, config);
  const pending = {
    roleCode: "TENANT_MASTER", tenantId: "007", sessionType: "READY_CHECK_PENDING",
    isChangeRequired: false, isReadyPending: true, accessToken: "old", refreshToken: "first",
    accessExpiresAt: new Date(Date.now()+60000).toISOString(),
    sessionAbsoluteExpiresAt: new Date(Date.now()+3600000).toISOString(),
  };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.endsWith("/account/logins/admin")) return Response.json({data:pending});
    if (url.endsWith("/account/token-refreshes")) {
      calls.push("refresh");
      if (failure === "gateway") throw new Error("Lost ACC-11 response");
      return Response.json({data:{...pending, accessToken:"new", refreshToken:"second"}});
    }
    assert.ok(url.endsWith("/admin/tenant/tenants/007"));
    if (options.headers.get("Authorization") === "Bearer old") {
      calls.push("expired");
      return Response.json({code:"GWY_TOKEN_EXPIRED"}, {status:401});
    }
    assert.ok(options.headers.get("Authorization") === "Bearer new");
    calls.push("renewed");
    return Response.json({data:{tenantId:"007"}});
  });
  session = await login("", {loginId:"pending", password:"test"});

  // Exercise the real encrypted compare-and-set in memory. Only the final
  // token write is interrupted, before or after the store accepts it.
  const replace = store.replace;
  t.mock.method(store, "replace", async (key, before, next) => {
    if (before?.value.rotationOwner && next?.tokens.refresh === "second") {
      if (failure === "after") assert.ok(await replace(key, before, next));
      throw new ApiError(503, "ADMIN_SESSION_STORE");
    }
    return replace(key, before, next);
  });
  return { probe: () => checkReady(session.id, session.profile.context), calls };
}

test("ACC-11 갱신 저장 후 응답 유실은 503을 유지하고 다음 요청은 새 토큰만 사용한다", async t => {
  const { probe, calls } = await pendingSession(t, "after");
  await assert.rejects(probe(), {status:503, code:"ADMIN_SESSION_STORE"});
  assert.deepEqual(calls, ["expired", "refresh"]);
  assert.deepEqual(await probe(), {ready:true});
  assert.deepEqual(calls, ["expired", "refresh", "renewed"]);
});

test("ACC-11 갱신 저장 실패는 503을 유지하고 이전 토큰을 다시 사용하지 않는다", async t => {
  const { probe, calls } = await pendingSession(t, "before");
  await assert.rejects(probe(), {status:503, code:"ADMIN_SESSION_STORE"});
  await assert.rejects(probe(), {status:401, code:"ADMIN_EXPIRED"});
  assert.deepEqual(calls, ["expired", "refresh"]);
});

test("ACC-11 Gateway 응답 유실은 저장소 장애로 취급하지 않고 재전송 없이 401로 종료한다", async t => {
  const { probe, calls } = await pendingSession(t, "gateway");
  await assert.rejects(probe(), {status:401, code:"ADMIN_EXPIRED"});
  await assert.rejects(probe(), {status:401, code:"ADMIN_EXPIRED"});
  assert.deepEqual(calls, ["expired", "refresh"]);
});
