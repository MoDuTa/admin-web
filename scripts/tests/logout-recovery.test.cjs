/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const store = require("../../src/lib/admin/session-store.ts");
const { ApiError } = require("../../src/lib/admin/gateway.ts");
const { sessionContext } = require("../../src/lib/admin/session-cookie.ts");
const { authorized, localProfile, login, logout } = require("../../src/lib/admin/session.ts");

const endpoint = "/api/account/logouts";
const api = { method:"GET", path:"/admin/station/stations", tenantId:"002" };
const unconfirmed = { status:502, code:"ADMIN_LOGOUT_UNCONFIRMED" };
const expired = { status:401, code:"ADMIN_EXPIRED" };
const ended = () => Response.json({ data:{ result:"ENDED" } });

async function fixture(t, lifetime = 120_000) {
  const config = {
    ADMIN_WEB_LOCAL_MODE:"true", ADMIN_WEB_ORIGIN:"http://127.0.0.1:3000",
    MODUTA_GATEWAY_URL:"http://127.0.0.1:8080", TRUST_CLOUDFRONT_VIEWER_ADDRESS:"false",
  };
  const keys = Object.keys(process.env).filter(key => key.startsWith("ADMIN_SESSION_"));
  const saved = [...keys, ...Object.keys(config)].map(key => [key, process.env[key]]);
  const id = randomBytes(32).toString("base64url");
  const ids = [id];
  t.after(async () => {
    try { await Promise.all(ids.map(store.remove)); }
    finally {
      for (const [key, value] of saved) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
  for (const key of keys) delete process.env[key];
  Object.assign(process.env, config);
  const start = Date.now();
  let now = start;
  t.mock.method(Date, "now", () => now);
  const context = sessionContext(id);
  const profile = { roleCode:"TENANT_GENERAL", tenantId:"002", sessionType:"NORMAL", context, expiresAt:start+lifetime };
  const tokens = { access:"fixture-access", refresh:"fixture-refresh", until:start+Math.min(45_000, lifetime) };
  assert.ok(await store.replace(id, null, { profile, tokens }));

  const calls = [];
  let waiting;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const path = new URL(url).pathname;
    calls.push({ path, method:options.method, body:options.body && JSON.parse(options.body) });
    if (path === "/api/account/logins/admin") return Response.json({ data:{
      roleCode:"TENANT_GENERAL", tenantId:"003", sessionType:"NORMAL",
      isChangeRequired:false, isReadyPending:false, accessToken:"other-access", refreshToken:"other-refresh",
      accessExpiresAt:new Date(now+60_000).toISOString(), sessionAbsoluteExpiresAt:new Date(now+120_000).toISOString(),
    } });
    assert.ok(waiting, "예상하지 않은 Gateway 호출");
    const pending = waiting;
    waiting = undefined;
    pending.started.resolve(path);
    return pending.reply.promise;
  });

  // Pause at the fetch boundary. Another caller can read the same encrypted
  // record while this request is suspended without using a real timer or Pod.
  async function pause(path, request) {
    const started = Promise.withResolvers(), reply = Promise.withResolvers();
    waiting = { started, reply };
    const result = request().then(() => ({ status:200 }), error => ({ status:error.status, code:error.code }));
    assert.equal(await Promise.race([started.promise, result]), path);
    return response => {
      reply.resolve(response);
      return result;
    };
  }
  async function otherLogin() {
    const next = await login(id, { loginId:"other", password:"fixture" });
    ids.push(next.id);
    return next;
  }
  return {
    id, context, start, tokens, calls, otherLogin, pause,
    at(ms) { now = start + ms; },
    pauseLogout: until => pause(endpoint, () => logout(id, context, until)),
  };
}

test("ACC-12 전송 전부터 암호화된 종료 기록만 남고 늦은 업무 401도 ACC-11을 실행하지 않는다", async t => {
  const { id, context, start, tokens, calls, pause, pauseLogout } = await fixture(t);
  const work = () => authorized(id, context, api);
  const replyWork = await pause("/api" + api.path, work);
  const replyLogout = await pauseLogout();
  const closed = await store.snapshot(id, true);
  assert.ok(closed.value.closing.owner);
  assert.equal(closed.value.closing.until, start + 35_000);
  assert.equal(closed.value.profile.expiresAt, start + 60_000);
  assert.deepEqual(closed.value.tokens, tokens);
  const bytes = Buffer.from(closed.raw, "base64");
  for (const secret of [tokens.access, tokens.refresh, context, closed.value.closing.owner]) {
    assert.ok(!closed.raw.includes(secret) && !bytes.includes(secret));
  }
  assert.equal(await store.snapshot(id), undefined);
  assert.equal(await localProfile(id), undefined);
  await assert.rejects(work(), expired);
  const late = Response.json({ code:"GWY_TOKEN_EXPIRED" }, { status:401 });
  assert.deepEqual(await replyWork(late), expired);
  assert.equal((await store.snapshot(id, true)).raw, closed.raw);
  assert.deepEqual(calls.map(call => call.path), ["/api" + api.path, endpoint]);
  assert.deepEqual(await replyLogout(ended()), { status:200 });
  assert.equal(await store.snapshot(id, true), undefined);
});

test("ACC-12 처리권은 35초에 승계되며 이전 응답은 새 처리권과 다른 계정 로그인을 지우지 않는다", async t => {
  const { id, start, calls, at, pauseLogout, otherLogin } = await fixture(t);
  const first = await pauseLogout();
  const original = await store.snapshot(id, true);
  at(30_000);
  const other = await otherLogin();
  const independent = await store.snapshot(other.id);
  await assert.rejects(logout(id, other.profile.context), { status:409, code:"ADMIN_CONTEXT" });
  assert.equal((await store.snapshot(id, true)).raw, original.raw);
  at(35_000);
  const second = await pauseLogout();
  const replacement = await store.snapshot(id, true);
  assert.notEqual(replacement.value.closing.owner, original.value.closing.owner);
  assert.equal(replacement.value.closing.until, start + 60_000);
  assert.equal(replacement.value.profile.expiresAt, start + 60_000);
  assert.deepEqual(await first(ended()), unconfirmed);
  assert.equal((await store.snapshot(id, true)).raw, replacement.raw);
  assert.equal(await localProfile(id), undefined);
  at(59_000);
  assert.deepEqual(await second(ended()), { status:200 });
  assert.equal(await store.snapshot(id, true), undefined);
  assert.equal((await store.snapshot(other.id)).raw, independent.raw);
  assert.deepEqual(calls.map(call => call.path), [endpoint, "/api/account/logins/admin", endpoint]);
});

test("59초에 재개하면 만료된 Access 대신 ACC-12에만 Refresh를 보내고 기한은 늘리지 않는다", async t => {
  const { id, start, tokens, calls, at, pauseLogout } = await fixture(t);
  const first = await pauseLogout();
  at(59_000);
  const second = await pauseLogout();
  assert.equal((await store.snapshot(id, true)).value.profile.expiresAt, start + 60_000);
  assert.deepEqual(calls, [
    { path:endpoint, method:"POST", body:{ accessToken:tokens.access } },
    { path:endpoint, method:"POST", body:{ refreshToken:tokens.refresh } },
  ]);
  assert.deepEqual(await second(ended()), { status:200 });
  assert.deepEqual(await first(ended()), unconfirmed);
  assert.equal(await store.snapshot(id, true), undefined);
});

test("종료 처리권 저장 직후 응답이 유실돼도 저장된 소유자를 확인하고 ACC-12는 한 번만 보낸다", async t => {
  const { id, calls, pauseLogout } = await fixture(t);
  const replace = store.replace;
  let claims = 0;
  t.mock.method(store, "replace", async (key, before, next) => {
    const committed = await replace(key, before, next);
    if (key === id && committed && next?.closing && ++claims === 1)
      throw new ApiError(503, "ADMIN_SESSION_STORE");
    return committed;
  });
  const reply = await pauseLogout();
  assert.equal(await localProfile(id), undefined);
  assert.deepEqual(await reply(ended()), { status:200 });
  assert.equal(claims, 1);
  assert.deepEqual(calls.map(call => call.path), [endpoint]);
  assert.equal(await store.snapshot(id, true), undefined);
});

for (const [label, lifetime, ticket, limit] of [
  ["세션 절대 만료", 20_000, 60_000, 20_000],
  ["기존 복구 기한", 120_000, 30_000, 30_000],
  ["최대 복구 기한", 120_000, undefined, 60_000],
]) {
  test("ACC-12 " + label + " 시점부터 재요청과 늦은 응답 모두 종료를 확인할 수 없다", async t => {
    const { id, context, start, calls, at, pauseLogout } = await fixture(t, lifetime);
    const first = await pauseLogout(ticket === undefined ? undefined : start + ticket);
    const closed = await store.snapshot(id, true);
    assert.equal(closed.value.profile.expiresAt, start + limit);
    assert.equal(closed.value.closing.until, start + Math.min(35_000, limit));
    at(limit);
    await assert.rejects(logout(id, context), unconfirmed);
    assert.equal(await store.snapshot(id, true), undefined);
    assert.deepEqual(await first(ended()), unconfirmed);
    at(limit + 1_000);
    await assert.rejects(logout(id, context), unconfirmed);
    assert.equal(calls.length, 1);
  });
}
