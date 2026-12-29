/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { NextRequest } = require("next/server");

const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  return resolve.call(this, name.startsWith("@/") ? path.resolve(__dirname, "../../src", name.slice(2)) : name, ...args);
};
require.extensions[".tsx"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  fileName: filename,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
}).outputText, filename);

const { Login } = require("../../src/components/auth/Login.tsx");
const { PasswordForm } = require("../../src/components/auth/PasswordForm.tsx");
const { POST } = require("../../src/app/internal/admin/[action]/route.ts");

test("자바스크립트가 실행되기 전에도 로그인과 최초 변경 폼은 비밀번호를 URL에 싣지 않음", () => {
  for (const form of [createElement(Login), createElement(PasswordForm, { profile: {sessionType:"FIRST_CHANGE_RESTRICTED"} })]) {
    const html = renderToStaticMarkup(form);
    assert.match(html, /<input[^>]*type="password"/);
    assert.match(html, /<form[^>]*method="post"/i);
    assert.doesNotMatch(html, /formmethod="get"/i);
  }
});

const origin = "https://admin.example.invalid";
process.env.ADMIN_WEB_ORIGIN = origin;
const limit = 1024 * 1024;
async function submit(chunks, length, cancel) {
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      if (!cancel) controller.close();
    },
    cancel,
  });
  const headers = { Origin: origin, "Content-Type": "application/json", "X-Admin-Web": "1" };
  if (length !== undefined) headers["Content-Length"] = String(length);
  const request = new NextRequest(origin+"/internal/admin/session", { method:"POST", headers, body, duplex:"half" });
  return POST(request, { params: Promise.resolve({action:"session"}) });
}

test("길이 헤더가 없거나 실제보다 작아도 1 MiB 초과 시 스트림을 즉시 중지", async () => {
  const bytes = Buffer.from("가".repeat(Math.ceil(limit / 3)));
  for (const length of [undefined, 8]) {
    let cancelled = false;
    const response = await submit([bytes.subarray(0, limit), bytes.subarray(limit)], length, () => { cancelled = true; });
    assert.equal(response.status, 413);
    assert.equal((await response.json()).code, "ADMIN_SIZE");
    assert.ok(cancelled);
  }
  assert.equal((await submit([], limit + 1)).status, 413);
});

test("경계 크기의 JSON은 원래 세션 검사를 거치며 잘못된 JSON은 400", async () => {
  const bytes = Buffer.from('{"가":1}'.padEnd(limit - 2));
  assert.equal(bytes.length, limit);
  const valid = await submit([bytes.subarray(0, 3), bytes.subarray(3)]);
  assert.equal(valid.status, 401);
  assert.equal((await valid.json()).code, "ADMIN_EXPIRED");
  assert.equal((await submit([Buffer.from("{")])).status, 400);
});

test("직접 호출로 세션·업무 명령·지자체를 위조해도 보호 API를 실행하지 않음", async t => {
  const sessions = require("../../src/lib/admin/session.ts");
  const profile = { context:"local-check", tenantId:"007", roleCode:"TENANT_MASTER", sessionType:"READY_CHECK_PENDING" };
  const access = t.mock.method(sessions, "localProfile", async () => undefined);
  const business = t.mock.method(sessions, "authorized", async () => assert.fail("unexpected business call"));
  const ready = t.mock.method(sessions, "checkReady", async () => assert.fail("unexpected tenant probe"));
  const send = (action, data) => POST(new NextRequest(origin + "/internal/admin/" + action, {
    method:"POST", headers:{ Origin:origin, "Content-Type":"application/json", "X-Admin-Web":"1" },
    body:JSON.stringify(data),
  }), { params:Promise.resolve({ action }) });
  const forged = { context:profile.context, roleCode:"ROOT", command:"arbitrary", path:"/admin/tenant/tenants/008" };
  assert.equal((await send("run", forged)).status, 401);
  access.mock.mockImplementation(async () => profile);
  for (const command of ["arbitrary", "constructor", "__proto__"])
    assert.equal((await send("run", { ...forged, command })).status, 403);
  assert.equal((await send("ready", { context:profile.context, tenantId:"008" })).status, 400);
  assert.equal((await send("refresh", { context:profile.context })).status, 400);
  assert.equal(business.mock.callCount(), 0);
  assert.equal(ready.mock.callCount(), 0);
});

const sessions = require("../../src/lib/admin/session.ts");
const { cookieName } = require("../../src/lib/admin/session-cookie.ts");
const active = id => cookieName(id) + "=" + id;
const recovery = context => "moduta-admin-logout-" + context;
const retryInput = context => ({ retry: true, retryContext: context });
const store = require("../../src/lib/admin/session-store.ts");
const { ApiError } = require("../../src/lib/admin/gateway.ts");
const localOrigin = "http://127.0.0.1:3000";
const changes = { currentPassword: "Temp!123", newPassword: "Next!1234" };

function post(action, cookies, input, headers = {}) {
  return POST(new NextRequest(localOrigin + "/internal/admin/" + action, {
    method: "POST", headers: { Origin: localOrigin, "Content-Type": "application/json", "X-Admin-Web": "1", Cookie: cookies, ...headers },
    body: JSON.stringify(input),
  }), { params: Promise.resolve({ action }) });
}

async function restricted(t) {
  const prior = process.env;
  process.env = { ...prior, ADMIN_WEB_LOCAL_MODE: "true", ADMIN_WEB_ORIGIN: localOrigin, MODUTA_GATEWAY_URL: "http://127.0.0.1:8080" };
  t.after(() => { process.env = prior; });
  for (const key of Object.keys(process.env)) if (key.startsWith("ADMIN_SESSION_")) delete process.env[key];
  const logouts = [];
  const first = { roleCode: "TENANT_MASTER", tenantId: "007", sessionType: "FIRST_CHANGE_RESTRICTED",
    accessToken: "first", refreshToken: "original", isChangeRequired: true, isReadyPending: false,
    accessExpiresAt: new Date(Date.now()+60000).toISOString(), sessionAbsoluteExpiresAt: new Date(Date.now()+3600000).toISOString() };
  t.mock.method(global, "fetch", async (url, options) => {
    if (url.endsWith("/logins/admin")) return Response.json({ data: first });
    if (url.endsWith("/password")) return Response.json({ data: { result: "CHANGED", session: { ...first,
      accessToken: "second", refreshToken: "rotated", isChangeRequired: false, isReadyPending: true, sessionType: "READY_CHECK_PENDING" } } });
    assert.ok(url.endsWith("/logouts"));
    logouts.push(JSON.parse(options.body));
    return Response.json({ data: { result: "ENDED" } });
  });
  const signIn = () => sessions.login("", { loginId: "test", password: "fake" });
  const { id, profile: { context } } = await signIn();
  return { id, context, signIn, logouts, cookie: active(id) };
}

test("ACC-20 새 세션 등록 중 다른 요청의 로그아웃은 새 자격을 종료하고 쿠키 발급을 막음", async t => {
  const { id, context, cookie, logouts } = await restricted(t);
  const started = Promise.withResolvers(), release = Promise.withResolvers(), requested = Promise.withResolvers();
  const publish = store.publishChange;
  t.mock.method(store, "publishChange", async (...args) => {
    started.resolve(args[3]);
    await release.promise;
    return publish(...args);
  });
  const original = store.replace;
  t.mock.method(store, "replace", async (key, before, next) => {
    const ok = await original(key, before, next);
    if (ok && next?.logoutRequested) requested.resolve();
    return ok;
  });
  const changing = post("password", cookie, { context, ...changes });
  const successor = await started.promise;
  const leaving = post("logout", cookie, { context });
  await requested.promise;
  release.resolve();
  const response = await changing;
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal((await leaving).status, 200);
  assert.equal(await sessions.localProfile(id), undefined);
  assert.equal(await sessions.localProfile(successor), undefined);
  assert.deepEqual(logouts, [{ accessToken: "second" }]);
});

for (const delayed of ["기존", "새"]) test("ACC-20 직후 다른 탭의 " + delayed + " 쿠키와 이전 컨텍스트는 로그아웃에만 사용 가능", async t => {
  const { id, context, cookie, logouts } = await restricted(t);
  const changed = await post("password", cookie, { context, ...changes });
  assert.equal(changed.status, 200);
  const next = changed.cookies.getAll().find(c => c.value && c.name === cookieName(c.value)).value;
  assert.equal(await sessions.localProfile(id), undefined);
  assert.ok((await store.snapshot(id, true)).value.profile.expiresAt <= Date.now() + 60000);
  await assert.rejects(sessions.sessionProfile(next, context), { status: 409 });
  const target = delayed === "기존" ? cookie : active(next);
  assert.equal((await post("logout", target, { context: "unrelated" })).status, 409);
  assert.equal((await post("logout", target, { context })).status, 200);
  assert.equal(await sessions.localProfile(next), undefined);
  assert.equal((await post("logout", target, { context })).status, 502);
  assert.deepEqual(logouts, [{ accessToken: "second" }]);
});

test("Redis 장애 후 전용 쿠키로 이전 세션만 종료하며 새 로그인 쿠키는 유지", async t => {
  const { id, context, cookie, logouts, signIn } = await restricted(t);
  const offline = t.mock.method(store, "snapshot", async () => { throw new ApiError(503, "ADMIN_SESSION_STORE"); });
  const pending = await post("logout", cookie, { context });
  offline.mock.restore();
  assert.equal(pending.status, 503);
  assert.equal((await pending.json()).code, "ADMIN_LOGOUT_PENDING");
  assert.equal(pending.cookies.get(cookieName(id)).maxAge, 0);
  const retry = pending.cookies.get(recovery(context));
  assert.ok(retry.httpOnly && retry.sameSite === "strict" && retry.path === "/internal/admin/logout" && !retry.value.includes(id) && !retry.value.includes(context) && retry.maxAge === 60);
  assert.deepEqual(logouts, []);
  const other = await signIn();
  const next = active(other.id);
  assert.equal((await post("logout", next, retryInput(context))).status, 409);
  const done = await post("logout", next + "; " + recovery(context) + "=" + retry.value, retryInput(context));
  assert.equal(done.status, 200);
  assert.equal(done.cookies.get(cookieName(other.id)), undefined);
  assert.equal(done.cookies.get(recovery(context)).maxAge, 0);
  assert.deepEqual(logouts, [{ accessToken: "first" }]);
  assert.equal(await sessions.localProfile(id), undefined);
  assert.deepEqual(await sessions.localProfile(other.id), other.profile);
});

test("이전 탭 A가 B 쿠키로 Redis 장애 중 로그아웃해도 복구 후 B를 종료하지 않음", async t => {
  const a = await restricted(t);
  const b = await a.signIn();
  const next = active(b.id);
  const lost = t.mock.method(store, "snapshot", async () => { throw new ApiError(503, "ADMIN_SESSION_STORE"); });
  const first = await post("logout", next, { context: a.context });
  lost.mock.restore();
  const retry = first.cookies.get(recovery(a.context));
  if (retry) {
    const response = await post("logout", next + "; " + recovery(a.context) + "=" + retry.value, retryInput(a.context));
    assert.notEqual(response.status, 200);
  }
  assert.equal(first.status, 409);
  assert.equal(first.headers.get("set-cookie"), null);
  assert.equal(first.cookies.get(cookieName(b.id)), undefined);
  assert.equal(a.logouts.length, 0);
  assert.ok(await sessions.localProfile(b.id));
});

async function outage(t, cookie, context) {
  const down = t.mock.method(store, "snapshot", async () => { throw new ApiError(503, "ADMIN_SESSION_STORE"); });
  try {
    const response = await post("logout", cookie, {context});
    assert.equal(response.status,503);
    return response.cookies.get(recovery(context)).value;
  } finally { down.mock.restore(); }
}

test("503 헤더만 적용된 재시도는 원래 복구 쿠키로만 종료하고 새 로그인은 유지한다", async t => {
  const a = await restricted(t);
  const ticket = await outage(t, a.cookie, a.context);
  const b = await a.signIn();
  const cookies = active(b.id) + "; " + recovery(a.context) + "=" + ticket;
  const original = {context:a.context, logoutUntil:Date.now()+30_000};
  const down = t.mock.method(store, "snapshot", async () => { throw new ApiError(503, "ADMIN_SESSION_STORE"); });
  const waiting = await post("logout", cookies, original);
  down.mock.restore();
  assert.equal(waiting.status, 503);
  assert.equal(waiting.headers.get("set-cookie"), null);
  const done = await post("logout", cookies, original);
  assert.equal(done.status, 200);
  assert.equal(done.cookies.get(recovery(a.context)).maxAge, 0);
  assert.equal(done.cookies.get(cookieName(b.id)), undefined);
  assert.equal(await sessions.localProfile(a.id), undefined);
  assert.deepEqual(await sessions.localProfile(b.id), b.profile);
  assert.equal(a.logouts.length, 1);
});

test("기기 시계가 느려도 남은 시간만 허용하고 서버의 최대 복구 기한은 늘리지 않는다", async t => {
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  const a = await restricted(t);
  const original = {context:a.context, logoutUntil:now-90_000};
  const send = remaining => post("logout", a.cookie, original, {"X-Admin-Logout-Remaining-Ms":remaining});
  assert.equal((await send("0")).status, 409);
  assert.equal((await send("invalid")).status, 400);
  const down = t.mock.method(store, "snapshot", async () => { throw new ApiError(503, "ADMIN_SESSION_STORE"); });
  for (const [remaining, seconds] of [["20000",20],["120000",60]]) {
    const res = await send(remaining);
    assert.equal(res.status, 503);
    assert.equal(res.cookies.get(recovery(a.context)).maxAge, seconds);
  }
  down.mock.restore();
  assert.equal((await send("19000")).status, 200);
  assert.equal(a.logouts.length, 1);
});

test("복구 정보 위변조·만료는 409로 거절하고 원래 로그인도 종료하지 않음", async t => {
  const a = await restricted(t);
  const ticket = await outage(t, a.cookie, a.context);
  const retry = value => post("logout", recovery(a.context) + "=" + value, retryInput(a.context));
  const corrupt = (ticket.startsWith("A") ? "B" : "A") + ticket.slice(1);
  for (const value of [corrupt,a.id,ticket.slice(0,-2)]) assert.equal((await retry(value)).status,409);
  const later = Date.now() + 301000;
  t.mock.method(Date,"now",() => later);
  assert.equal((await retry(ticket)).status,409);
  assert.ok(await sessions.localProfile(a.id));
  assert.equal(a.logouts.length,0);
});

test("복구 요청을 동시에 재사용해도 한 번만 종료하고 뒤늦은 응답은 B 쿠키를 변경하지 않음", async t => {
  const a = await restricted(t);
  const ticket = await outage(t, a.cookie, a.context);
  const b = await a.signIn();
  const retry = () => post("logout", active(b.id) + "; " + recovery(a.context) + "=" + ticket, {...retryInput(a.context), context:b.profile.context});
  const responses = await Promise.all([retry(),retry()]);
  assert.deepEqual(responses.map(r => r.status).sort(),[200,502]);
  for (const response of responses) assert.equal(response.cookies.get(cookieName(b.id)),undefined);
  assert.equal((await retry()).status,502);
  assert.equal(a.logouts.length,1);
  assert.deepEqual(await sessions.localProfile(b.id),b.profile);
});

test("Redis와 Account가 차례로 실패해도 복구 티켓을 연장하거나 서버 종료를 성공으로 표시하지 않음", async t => {
  const a = await restricted(t);
  const ticket = await outage(t,a.cookie,a.context);
  const retry = () => post("logout", recovery(a.context) + "=" + ticket, retryInput(a.context));
  const lost = t.mock.method(store, "snapshot", async () => { throw new ApiError(503, "ADMIN_SESSION_STORE"); });
  const again = await retry();
  assert.equal(again.status,503);
  assert.equal(again.headers.get("set-cookie"),null);
  lost.mock.restore();
  const fail = t.mock.method(global,"fetch",async () => Response.json({code:"ACC_TEMPORARY_UNAVAILABLE"},{status:503}));
  const response = await retry();
  assert.equal(response.status,502);
  const result = await response.json();
  assert.equal(result.code,"ADMIN_LOGOUT_UNCONFIRMED");
  assert.equal(result.message, "서버 로그아웃을 확인할 수 없습니다. 로그인 상태를 다시 확인해 주세요.");
  assert.doesNotMatch(result.message,/완료|로그아웃했습니다/);
  assert.equal(fail.mock.callCount(),2);
  assert.ok(fail.mock.calls.every(c => c.arguments[0].endsWith("/account/logouts")));
  assert.equal(await sessions.localProfile(a.id), undefined);
});

test("이전 탭의 늦은 로그아웃 응답과 SSR 만료 정리는 새 로그인 쿠키를 지우지 않음",async t => {
  const a = await restricted(t);
  const sent = Promise.withResolvers(), finish = Promise.withResolvers();
  const before = global.fetch;
  t.mock.method(global,"fetch",async (url,options) => {
    if (!url.endsWith("/logouts")) return before(url,options);
    sent.resolve();
    await finish.promise;
    return Response.json({data:{result:"ENDED"}});
  });
  const ending = post("logout", a.cookie, {context:a.context});
  await sent.promise;
  const b = await a.signIn();
  finish.resolve();
  const ended = await ending;
  assert.equal(ended.status,200);
  assert.equal(ended.cookies.get(cookieName(a.id)).maxAge,0);
  assert.equal(ended.cookies.get(cookieName(b.id)),undefined);
  const { GET } = require("../../src/app/internal/admin/[action]/route.ts");
  for(const cookie of [active(b.id),a.cookie]) {
    const redirect = await GET(new NextRequest(localOrigin+"/internal/admin/expired", {headers:{Cookie:cookie}}),
      {params:Promise.resolve({action:"expired"})});
    assert.equal(redirect.status,303);
    assert.equal(redirect.cookies.get(cookieName(b.id)),undefined);
    if (cookie === a.cookie) assert.equal(redirect.cookies.get(cookieName(a.id)).maxAge,0);
  }
  assert.deepEqual(await sessions.localProfile(b.id),b.profile);
});

test("두 탭에 복구 정보가 동시에 남아도 요청 탭의 원래 세션만 종료",async t=>{
  const a = await restricted(t), b = await a.signIn();
  const keyA = recovery(a.context), keyB = recovery(b.profile.context);
  const ta = await outage(t,a.cookie,a.context);
  const tb = await outage(t,active(b.id),b.profile.context);
  const cookies = keyA + "=" + ta + "; " + keyB + "=" + tb;
  assert.equal((await post("logout", keyA + "=" + tb, retryInput(a.context))).status,409);
  const response = await post("logout",cookies,retryInput(a.context));
  assert.equal(response.status,200);
  assert.equal(response.cookies.get(keyB),undefined);
  assert.equal(await sessions.localProfile(a.id),undefined);
  assert.ok(await sessions.localProfile(b.id));
  assert.equal((await post("logout",cookies,retryInput(b.profile.context))).status,200);
  assert.equal(a.logouts.length,2);
});

test("ACC-20 승계 증명은 장애 중에도 직전 로그인만 연결하고 독립 로그인으로 옮길 수 없음",async t=>{
  const a = await restricted(t);
  const response = await post("password",a.cookie,{context:a.context,...changes});
  const successor = response.cookies.getAll().find(c => c.value && c.name === cookieName(c.value)).value;
  const proof = response.cookies.getAll().find(c => c.value && c.name.startsWith("moduta-admin-link-"));
  assert.ok(proof.httpOnly && proof.maxAge <= 60 && proof.path === "/internal/admin/logout");
  const b = await a.signIn();
  const forged = active(b.id) + "; moduta-admin-link-" + b.profile.context + "=" + proof.value;
  const lost = t.mock.method(store, "snapshot", async () => { throw new ApiError(503,"ADMIN_SESSION_STORE"); });
  const rejected = await post("logout",forged,{context:a.context});
  lost.mock.restore();
  assert.equal(rejected.status,409);
  assert.equal(rejected.headers.get("set-cookie"),null);
  const ticket = await outage(t,active(successor) + "; " + proof.name + "=" + proof.value,a.context);
  const done = await post("logout",recovery(a.context) + "=" + ticket,retryInput(a.context));
  assert.equal(done.status,200);
  assert.equal(await sessions.localProfile(successor),undefined);
  assert.ok(await sessions.localProfile(b.id));
  assert.deepEqual(a.logouts,[{accessToken:"second"}]);
});

for (const seconds of [30, 59, 60, 61]) {
  test("ACC-20 이전 복구 티켓과 승계 권한은 최초 요청 후 " + seconds + "초에 동일한 만료 기준 적용", async t => {
    const start = Date.now();
    let now = start;
    t.mock.method(Date, "now", () => now);
    const a = await restricted(t);
    const ticket = await outage(t, a.cookie, a.context);
    const changed = await post("password", a.cookie, { context:a.context, ...changes });
    assert.equal(changed.status, 200);
    const next = changed.cookies.getAll().find(c => c.value && c.name === cookieName(c.value)).value;
    const b = await a.signIn();
    now += seconds * 1000;
    const retry = await post("logout", active(b.id) + "; " + recovery(a.context) + "=" + ticket, retryInput(a.context));
    assert.equal(retry.cookies.get(cookieName(b.id)), undefined);
    assert.ok(await sessions.localProfile(b.id));
    if (seconds < 60) {
      assert.equal(retry.status, 200);
      assert.equal(await sessions.localProfile(next), undefined);
      assert.deepEqual(a.logouts, [{accessToken:"second"}]);
    } else {
      assert.equal(retry.status, 409);
      assert.equal((await retry.json()).code, "ADMIN_LOGOUT_INVALID");
      assert.equal((await post("logout", active(next), { context:a.context })).status, 409);
      assert.ok(await sessions.localProfile(next));
      assert.deepEqual(a.logouts, []);
    }
  });
}

test("복구 티켓은 브라우저의 더 짧은 기한을 지키고 재시도로 연장되지 않는다", async t => {
  let now = Date.now();
  t.mock.method(Date,"now",()=>now);
  const a = await restricted(t);
  const lost = t.mock.method(store,"snapshot", async () => { throw new ApiError(503,"ADMIN_SESSION_STORE"); });
  const pending = await post("logout",a.cookie,{context:a.context,logoutUntil:now+20_000});
  const ticket = pending.cookies.get(recovery(a.context));
  assert.equal(ticket.maxAge,20);
  const retry = () => post("logout",recovery(a.context)+"="+ticket.value,{...retryInput(a.context),logoutUntil:now+60_000});
  now += 19_000;
  const again = await retry();
  assert.equal(again.status,503);
  assert.equal(again.headers.get("set-cookie"),null);
  lost.mock.restore();
  now += 1000;
  assert.equal((await retry()).status,409);
  assert.deepEqual(a.logouts,[]);
});

test("ACC-20 두 키 저장 후 응답 유실은 동일 승계만 확인하고 변경을 재호출하지 않는다", async t => {
  const a = await restricted(t);
  const publish = store.publishChange;
  const update = t.mock.method(store,"publishChange",async (...args) => {
    assert.ok(await publish(...args));
    throw new ApiError(503,"ADMIN_SESSION_STORE");
  });
  const response = await post("password",a.cookie,{context:a.context,...changes});
  assert.equal(response.status,200);
  assert.equal(update.mock.callCount(),1);
  const next = response.cookies.getAll().find(c=>c.value && c.name===cookieName(c.value)).value;
  const receipt = await store.snapshot(a.id,true);
  assert.equal(receipt.value.logoutTarget.id,next);
  assert.equal(receipt.value.tokens.refresh,"");
  assert.equal(await sessions.localProfile(a.id),undefined);
  assert.equal((await sessions.localProfile(next)).sessionType,"READY_CHECK_PENDING");
  assert.equal((await post("logout",a.cookie,{context:a.context})).status,200);
  assert.deepEqual(a.logouts,[{accessToken:"second"}]);
});

test("ACC-20 저장 시 이전 버전이 바뀌거나 새 키가 이미 있으면 양쪽 모두 보존한다",async t=>{
  const a = await restricted(t), b = await a.signIn();
  const first = await store.snapshot(a.id), other = await store.snapshot(b.id);
  const receipt = {profile:{...first.value.profile,expiresAt:Date.now()+30000},
    tokens:{access:"",refresh:"",until:0},logoutTarget:{id:b.id,context:b.profile.context}};
  await assert.rejects(store.publishChange(a.id,first,receipt,b.id,other.value),{status:409});
  assert.equal((await store.snapshot(a.id)).raw,first.raw);
  assert.equal((await store.snapshot(b.id)).raw,other.raw);
  assert.ok(await store.replace(a.id,first,first.value));
  const latest = await store.snapshot(a.id);
  const unused = require("node:crypto").randomBytes(32).toString("base64url");
  assert.equal(await store.publishChange(a.id,first,receipt,unused,other.value),false);
  assert.equal(await store.snapshot(unused,true),undefined);
  assert.equal((await store.snapshot(a.id)).raw,latest.raw);
});

test("로그아웃 담당이 의사 기록 직후 사라져도 변경 담당이 새 자격으로 한 번 종료",async t=>{
  const a = await restricted(t);
  const original = store.replace;
  const paused = Promise.withResolvers(), resume = Promise.withResolvers();
  const before = global.fetch;
  t.mock.method(global,"fetch",async (url,options)=>{
    if (url.endsWith("/password")) {
      paused.resolve();
      await resume.promise;
    }
    return before(url,options);
  });
  t.mock.method(store,"replace",async (id,previous,next)=>{
    const ok = await original(id,previous,next);
    if (id===a.id && ok && next?.logoutRequested) throw new Error("requester stopped");
    return ok;
  });
  const changing = post("password",a.cookie,{context:a.context,...changes});
  await paused.promise;
  await assert.rejects(sessions.logout(a.id,a.context),/requester stopped/);
  resume.resolve();
  const response = await changing;
  assert.equal(response.status,401);
  assert.equal((await response.json()).code,"ADMIN_SIGNED_OUT");
  assert.equal(response.headers.get("set-cookie"),null);
  const successor = (await store.snapshot(a.id,true)).value.logoutTarget.id;
  assert.equal(await sessions.localProfile(successor),undefined);
  assert.equal((await store.snapshot(successor,true)).value.tokens.refresh,"");
  assert.deepEqual(a.logouts,[{accessToken:"second"}]);
});

test("로그아웃 요청 후 변경까지 실패해도 이전 자격으로 업무·갱신을 막고 ACC-12를 완료",async t=>{
  const a = await restricted(t);
  const waiting = Promise.withResolvers(), finish = Promise.withResolvers();
  const before = global.fetch, write = store.replace;
  t.mock.method(global,"fetch",async (url,options)=>{
    if (!url.endsWith("/password")) return before(url,options);
    waiting.resolve();
    await finish.promise;
    return Response.json({code:"ACC_PASSWORD_MISMATCH"},{status:400});
  });
  t.mock.method(store,"replace",async (id,old,next)=>{
    const saved = await write(id,old,next);
    if (saved && next?.changingUntil && next.logoutRequested) throw new Error("requester stopped");
    return saved;
  });
  const change = post("password",a.cookie,{context:a.context,...changes});
  await waiting.promise;
  await assert.rejects(sessions.logout(a.id,a.context),/requester stopped/);
  assert.equal(await sessions.localProfile(a.id),undefined);
  await assert.rejects(sessions.sessionProfile(a.id,a.context),{status:401});
  await assert.rejects(sessions.change(a.id,{context:a.context,...changes}),{status:401});
  finish.resolve();
  const result = await change;
  assert.equal(result.status,401);
  assert.equal((await result.json()).code,"ADMIN_SIGNED_OUT");
  assert.deepEqual(a.logouts,[{accessToken:"first"}]);
  assert.equal(await sessions.localProfile(a.id),undefined);
  const stored = await store.snapshot(a.id,true);
  assert.equal(stored.value.tokens.access,"");
  assert.equal(stored.value.tokens.refresh,"");
});

test("다른 탭의 세션 확인과 SSR 만료 정리는 처리 중인 종료 전용 쿠키를 보존",async t=>{
  const a = await restricted(t);
  const started = Promise.withResolvers(), finish = Promise.withResolvers();
  t.mock.method(global,"fetch",async url=>{
    assert.ok(url.endsWith("/account/logouts"));
    started.resolve();
    await finish.promise;
    return Response.json({data:{result:"ENDED"}});
  });
  const pending = post("logout",a.cookie,{context:a.context});
  await started.promise;
  const probe = await post("session",a.cookie,{context:a.context});
  assert.equal(probe.status,401);
  assert.equal(probe.headers.get("set-cookie"),null);
  const { GET } = require("../../src/app/internal/admin/[action]/route.ts");
  const redirect = () => GET(new NextRequest(localOrigin+"/internal/admin/expired",{headers:{Cookie:a.cookie}}),
    {params:Promise.resolve({action:"expired"})});
  assert.equal((await redirect()).headers.get("set-cookie"),null);
  finish.resolve();
  assert.equal((await pending).status,200);
  assert.equal((await redirect()).cookies.get(cookieName(a.id)).maxAge,0);
});

test("ACC-20 저장 전 장애로 승계가 실패하면 새 자격을 로그인에 쓰지 않고 종료만 요청",async t=>{
  const a = await restricted(t);
  t.mock.method(store,"publishChange",async()=>{throw new ApiError(503,"ADMIN_SESSION_STORE");});
  const response = await post("password",a.cookie,{context:a.context,...changes});
  assert.equal(response.status,503);
  assert.equal(response.headers.get("set-cookie"),null);
  assert.deepEqual(a.logouts,[{accessToken:"second"}]);
  assert.equal(await store.snapshot(a.id,true),undefined);
});

const { requestId, RequestError } = require("../../src/lib/admin/client.ts");
const { uncertain } = require("../../src/components/live/AccountParts.tsx");

test("업무 응답 해석 실패와 소속 불일치는 결과 미확인, 명시적 거절은 확정 실패", () => {
  for (const [status, code] of [[200], [201], [403,"GWY_TENANT_MISMATCH"], [401,"ADMIN_EXPIRED"],
    [409,"ADMIN_CONTEXT"], [503,"ACC_RESULT_UNCONFIRMED"], [0,"NETWORK"]]) {
    assert.equal(uncertain(new RequestError("",code,status)), true, String(status));
  }
  for (const [status, code] of [[400,"ACC_INVALID_REQUEST"],[403,"GWY_FORBIDDEN"],[409,"ACC_STATE_VERSION_MISMATCH"],[429,"GWY_RATE_LIMITED"]])
    assert.equal(uncertain(new RequestError("",code,status)), false);
});

async function staffFlow(t) {
  const prior = process.env;
  process.env = { ...prior, ADMIN_WEB_LOCAL_MODE:"true", ADMIN_WEB_ORIGIN:localOrigin, MODUTA_GATEWAY_URL:"http://127.0.0.1:8080" };
  t.after(() => { process.env = prior; });
  for (const key of Object.keys(process.env)) if (key.startsWith("ADMIN_SESSION_")) delete process.env[key];
  const state = { writes:0, result:"PROCESSING", mode:"mismatch" };
  const accountId = requestId();
  const login = requestId();
  const request = {command:"adminStaffIssue",body:{issueRequestId:requestId(),name:"신청자"}};
  const receipt = {command:"adminStaffResult",params:{requestId:request.body.issueRequestId},query:{action:"ISSUE_ADMIN"}};
  t.mock.method(global,"fetch", async (url, init) => {
    const path = new URL(url).pathname;
    if (path.endsWith("/logins/admin")) return Response.json({data:{
      roleCode:state.role, tenantId:state.tenant, sessionType:"NORMAL", isReadyPending:false, isChangeRequired:false,
      accessToken:"mock-only", refreshToken:"mock-refresh", accessExpiresAt:new Date(Date.now()+60000).toISOString(),
      sessionAbsoluteExpiresAt:new Date(Date.now()+3600000).toISOString(),
    }});
    if (path.endsWith("/sessions/current")) return Response.json({data:{isValid:true}});
    if (path.endsWith("/staff-requests/"+request.body.issueRequestId))
      return Response.json({data:{result:state.result,...(state.result==="DONE" && {accountId,loginId:"confirmed"})}});
    assert.equal(path,"/api/admin/account/admins");
    state.writes++;
    if (state.mode === "reject") return Response.json({code:"ACC_INVALID_REQUEST"},{status:400});
    if (state.mode === "expire") await store.remove(state.id);
    if (state.mode === "lost") return new Response("{",{status:200});
    if (state.mode === "503") return Response.json({code:"ACC_RESULT_UNCONFIRMED"},{status:503});
    assert.deepEqual(JSON.parse(init.body), request.body);
    return Response.json({data:state.mode === "mismatch" ? {tenantId:"009",name:"차단할 이름"} :
      {accountId,loginId:"confirmed",result:"ALREADY_ISSUED"}});
  });
  async function signIn(loginId=login,tenant="007",role="TENANT_MASTER") {
    Object.assign(state,{role,tenant});
    const {id,profile} = await sessions.login("",{loginId,password:"fixture"});
    state.id = id;
    const send = (action, args) => post(action,active(id),{context:profile.context,...args});
    return { run:args=>send("run",args), pending:confirm=>send("staff-recovery",{group:"adminStaff",confirm}) };
  }
  return {state,signIn,request,receipt,login};
}

test("발급 후 세션 종료, 재로그인과 다른 계정·소속·권한 격리, 완료 확인 시에만 정리",async t=>{
  const {state,signIn,request,receipt,login} = await staffFlow(t);
  const initial = await signIn();
  state.mode = "expire";
  assert.equal((await initial.run(request)).status,401);
  for (const user of [await signIn(requestId()),await signIn(login,"008")])
    assert.deepEqual(await (await user.pending()).json(),{pending:null});
  assert.equal((await (await signIn(login,"007","TENANT_GENERAL")).pending()).status,403);
  const next = await signIn();
  const response = await next.pending();
  assert.match(response.headers.get("cache-control"), /no-store/);
  const id = receipt.params.requestId;
  assert.deepEqual(await response.json(),{pending:{group:"adminStaff",action:"Issue",requestId:id}});
  assert.equal((await next.pending(id)).status,409);
  assert.equal((await next.run({...request,body:{...request.body,issueRequestId:requestId()}})).status,409);
  assert.equal((await next.run(receipt)).status,200);
  assert.equal((await next.run(request)).status,409);
  state.result = "DONE";
  assert.equal((await next.run(receipt)).status,200);
  assert.equal((await next.pending(requestId())).status,409);
  assert.deepEqual(await (await next.pending(id)).json(),{pending:null});
  assert.equal(state.writes,1);
});

test("지자체 불일치 응답 차단, 미접수 조회 뒤 같은 원문 한 번만 재제출",async t=>{
  const {state,signIn,request,receipt} = await staffFlow(t);
  const first = await signIn();
  const res = await first.run(request);
  assert.equal(res.status,403);
  assert.doesNotMatch(await res.text(), /차단할 이름/);
  const next = await signIn();
  assert.equal((await next.run(request)).status,409);
  state.result="NOT_RECEIVED";
  assert.equal((await next.run(receipt)).status,200);
  assert.equal((await next.run({...request,body:{...request.body,name:"다른사람"}})).status,409);
  state.mode="ok";
  assert.deepEqual((await Promise.all([next.run(request),next.run(request)])).map(r=>r.status).sort(),[200,409]);
  assert.equal(state.writes,2);
  assert.deepEqual(await (await next.pending(receipt.params.requestId)).json(),{pending:null});
});

test("입력 거절은 기록 정리, 성공 본문 손상·응답 장애는 조회 전까지 재발급 차단",async t=>{
  const {state,signIn,request,receipt} = await staffFlow(t);
  const user = await signIn();
  state.mode="reject";
  assert.equal((await user.run(request)).status,400);
  assert.deepEqual(await (await user.pending()).json(),{pending:null});
  for(const mode of ["lost","503"]) {
    state.mode=mode;
    assert.ok((await user.run(request)).status>=500);
    assert.equal((await user.run(request)).status,409);
    state.result="NOT_RECEIVED";
    assert.equal((await user.run(receipt)).status,200);
  }
  assert.equal(state.writes,3);
});

test("계정 발급 완료 뒤 모순된 미접수가 도착해도 재제출 권한을 부여하지 않음",async t=>{
  const {state,signIn,request,receipt} = await staffFlow(t);
  const user = await signIn();
  state.mode = "ok";
  assert.equal((await user.run(request)).status,200);
  state.result = "NOT_RECEIVED";
  assert.equal((await user.run(receipt)).status,502);
  assert.equal((await user.run(request)).status,409);
  assert.equal(state.writes,1);
});
