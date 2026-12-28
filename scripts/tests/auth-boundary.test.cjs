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
  const access = t.mock.method(sessions, "current", async () => undefined);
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
const store = require("../../src/lib/admin/session-store.ts");
const { ApiError } = require("../../src/lib/admin/gateway.ts");
const localOrigin = "http://127.0.0.1:3000";
const changes = { currentPassword: "Temp!123", newPassword: "Next!1234" };

function post(action, cookies, input) {
  return POST(new NextRequest(localOrigin + "/internal/admin/" + action, {
    method: "POST", headers: { Origin: localOrigin, "Content-Type": "application/json", "X-Admin-Web": "1", Cookie: cookies },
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
  return { id, context, signIn, logouts, cookie: "moduta-admin=" + id };
}

test("ACC-20 새 세션 등록 중 다른 요청의 로그아웃은 새 자격을 종료하고 쿠키 발급을 막음", async t => {
  const { id, context, cookie, logouts } = await restricted(t);
  const started = Promise.withResolvers(), release = Promise.withResolvers(), requested = Promise.withResolvers();
  const original = store.replace;
  t.mock.method(store, "replace", async (key, before, next) => {
    if (!before && next?.profile.sessionType === "READY_CHECK_PENDING") {
      started.resolve(key);
      await release.promise;
    }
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
  assert.equal(await sessions.current(id), undefined);
  assert.equal(await sessions.current(successor), undefined);
  assert.deepEqual(logouts, [{ accessToken: "second" }]);
});

for (const delayed of ["기존", "새"]) test("ACC-20 직후 다른 탭의 " + delayed + " 쿠키와 이전 컨텍스트는 로그아웃에만 사용 가능", async t => {
  const { id, context, cookie, logouts } = await restricted(t);
  const changed = await post("password", cookie, { context, ...changes });
  assert.equal(changed.status, 200);
  const next = changed.cookies.get("moduta-admin").value;
  assert.equal(await sessions.current(id), undefined);
  assert.ok((await store.snapshot(id, true)).value.profile.expiresAt <= Date.now() + 60000);
  await assert.rejects(sessions.sessionProfile(next, context), { status: 409 });
  const target = delayed === "기존" ? cookie : "moduta-admin=" + next;
  assert.equal((await post("logout", target, { context: "unrelated" })).status, 409);
  assert.equal((await post("logout", target, { context })).status, 200);
  assert.equal(await sessions.current(next), undefined);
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
  assert.equal(pending.cookies.get("moduta-admin").maxAge, 0);
  const retry = pending.cookies.get("moduta-admin-logout");
  assert.ok(retry.httpOnly && retry.sameSite === "strict" && retry.path === "/internal/admin/logout" && retry.value === id);
  assert.deepEqual(logouts, []);
  const other = await signIn();
  const next = "moduta-admin=" + other.id;
  assert.equal((await post("logout", next, { retry: true })).status, 502);
  const done = await post("logout", next + "; moduta-admin-logout=" + retry.value, { retry: true });
  assert.equal(done.status, 200);
  assert.equal(done.cookies.get("moduta-admin"), undefined);
  assert.equal(done.cookies.get("moduta-admin-logout").maxAge, 0);
  assert.deepEqual(logouts, [{ accessToken: "first" }]);
  assert.equal(await sessions.current(id), undefined);
  assert.deepEqual(await sessions.current(other.id), other.profile);
});
