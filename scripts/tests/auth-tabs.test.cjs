/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { enter, logoutDestination, logoutTarget, signOut, submit, watchSession } = require("../../src/lib/admin/client.ts");

function setGlobal(t, name, value) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, name, saved);
    else delete globalThis[name];
  });
}

test("로그아웃 쿠키 응답이 끝나야 다른 탭의 로그인과 최초 변경을 시작", async t => {
  const locks = new Map();
  setGlobal(t, "navigator", {locks:{
    request(name, run) {
      const next = (locks.get(name) ?? Promise.resolve()).then(run);
      locks.set(name, next);
      return next;
    },
  }});
  const sent = [];
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  setGlobal(t, "fetch", async url => {
    const action = url.split("/").at(-1);
    sent.push(action);
    if (action === "logout") await pending;
    return Response.json({ok:true});
  });
  const results = ["logout", "login", "password"].map(action => submit(action, {}));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(sent, ["logout"]);
  await submit("session", {});
  assert.deepEqual(sent, ["logout", "session"]);
  release();
  await Promise.all(results);
  assert.deepEqual(sent, ["logout", "session", "login", "password"]);
});

test("잠금 미지원·거절 시에도 전송 가능하고 전송 후 실패는 재시도하지 않음", async t => {
  const navigator = {};
  setGlobal(t, "navigator", navigator);
  let calls = 0;
  setGlobal(t, "fetch", async () => {
    calls++;
    if (calls > 2) throw Error("offline");
    return Response.json({ok:true});
  });
  await submit("login", {});
  navigator.locks = {request: async () => { throw Error("denied"); }};
  await submit("logout", {});
  navigator.locks.request = (_, run) => run();
  await assert.rejects(submit("password", {}), {code:"NETWORK"});
  assert.equal(calls, 3);
});

test("기존 세션의 늦은 로그아웃은 새 탭을 종료하지 않고 로그인은 다른 세션에 알림", async t => {
  const tabs = new Set();
  setGlobal(t, "BroadcastChannel", class {
    constructor() { tabs.add(this); }
    postMessage(data) { for (const tab of tabs) if (tab !== this) tab.onmessage({data}); }
    close() { tabs.delete(this); }
  });
  const destinations = [];
  setGlobal(t, "window", {dispatchEvent() {}, location:{replace(url) { destinations.push(url); }}});
  setGlobal(t, "fetch", async () => Response.json({code:"ADMIN_CONTEXT"}, {status:409}));
  const changed = [];
  const old = watchSession("old", () => changed.push("old"));
  const current = watchSession("current", () => changed.push("current"));
  await signOut({context:"old"});
  assert.deepEqual(changed, ["old"]);
  enter({context:"current", roleCode:"TENANT_MASTER", sessionType:"NORMAL"});
  assert.deepEqual(changed, ["old","old"]);
  old.close();
  current.close();
  setGlobal(t, "BroadcastChannel", undefined);
  enter({context:"new", roleCode:"ROOT", sessionType:"NORMAL"});
  assert.deepEqual(destinations, ["/login?notice=unconfirmed", "/seoul", "/platform"]);
});

const context = "a".repeat(32);
const start = 1_800_000_000_000;
function logoutFixture(t, ...replies) {
  let now = start;
  t.mock.method(Date, "now", () => now);
  const destinations = [], requests = [];
  setGlobal(t, "window", {dispatchEvent() {}, location:{replace(url) { destinations.push(url); }}});
  setGlobal(t, "navigator", {});
  setGlobal(t, "BroadcastChannel", undefined);
  setGlobal(t, "fetch", async (url, {method, body}) => {
    requests.push({url, method, body:JSON.parse(body)});
    return replies.shift()();
  });
  return {destinations, requests, advanceTo: seconds => { now = start + seconds * 1000; }};
}

const offline = () => { throw new TypeError("connection closed"); };
const acknowledged = () => Response.json({signedOut:true});
const pending = () => Response.json({code:"ADMIN_LOGOUT_PENDING"}, {status:503});

test("로그아웃 전송 중단·응답 유실 시 30초와 59초에 같은 종료 대상과 최초 기한을 사용하고 60초부터 중단", async t => {
  const {destinations, requests, advanceTo} = logoutFixture(t, offline,
    () => new Response("Bad Gateway", {status:502}), () => new Response(null, {status:204}));
  await signOut({context, expiresAt:start + 300_000});
  const fragment = "#" + context + "." + (start + 60_000);
  const destination = "/login?notice=logout-network" + fragment;
  assert.deepEqual(destinations, [destination]);
  assert.equal(requests.length, 1, "사용자 동작 없이 재전송하지 않음");
  const target = logoutTarget("network", fragment);
  assert.deepEqual(target, {context, logoutUntil:start + 60_000});
  for (const second of [30, 59]) {
    advanceTo(second);
    assert.deepEqual(logoutTarget("network", fragment), target);
    assert.equal(await logoutDestination(target), destination);
  }
  for (const second of [60, 61]) {
    advanceTo(second);
    assert.equal(logoutTarget("network", fragment), undefined);
    assert.equal(await logoutDestination(target), "/login?notice=unconfirmed");
  }
  assert.deepEqual(requests, Array(3).fill({url:"/internal/admin/logout", method:"POST", body:target}));
});

test("응답을 받지 못했을 때 세션 절대 만료가 더 빠르면 그 시각까지만 원래 쿠키로 재시도", async t => {
  const {destinations, requests, advanceTo} = logoutFixture(t,
    () => new Response("{", {status:503}), acknowledged);
  const expiresAt = start + 31_000;
  await signOut({context, expiresAt});
  const fragment = "#" + context + "." + expiresAt;
  assert.deepEqual(destinations, ["/login?notice=logout-network" + fragment]);
  advanceTo(30);
  assert.equal(await logoutDestination(logoutTarget("network", fragment)), "/login");
  assert.deepEqual(requests.map(r => r.body), [{context, logoutUntil:expiresAt}, {context, logoutUntil:expiresAt}]);
  advanceTo(31);
  assert.equal(logoutTarget("network", fragment), undefined);
});

test("응답 유실 뒤 복구 티켓 발급 시 전용 선택자로만 재시도하고 무효한 선택자와 기한은 거절", async t => {
  const {destinations, requests} = logoutFixture(t, offline, pending, offline, acknowledged);
  await signOut({context, expiresAt:start + 100_000});
  const network = new URL(destinations[0], "https://admin.example.invalid").hash;
  const ticket = "#" + context;
  assert.equal(logoutTarget("ticket", network), undefined);
  assert.equal(logoutTarget("network", ticket), undefined);
  assert.equal(logoutTarget("network", ticket + "." + (start + 60_001)), undefined);
  assert.equal(logoutTarget("network", "#other." + (start + 10_000)), undefined);
  assert.equal(logoutTarget("ticket", "#other"), undefined);
  assert.equal(await logoutDestination(logoutTarget("network", network)), "/login?notice=retry-logout" + ticket);
  const target = logoutTarget("ticket", ticket);
  assert.deepEqual(target, {retry:true, retryContext:context});
  assert.equal(await logoutDestination(target), "/login?notice=retry-logout" + ticket);
  assert.equal(await logoutDestination(target), "/login");
  assert.deepEqual(requests.slice(2).map(r => r.body), [target, target]);
});

test("웹 잠금 대기와 응답 유실 후에는 최초 기한에서 남은 시간만 서버로 보낸다", async t => {
  const {destinations, advanceTo} = logoutFixture(t);
  const remaining = [];
  setGlobal(t, "fetch", async (_, options) => {
    remaining.push(new Headers(options.headers).get("X-Admin-Logout-Remaining-Ms"));
    return remaining.length === 1 ? offline() : acknowledged();
  });
  navigator.locks = {request: async (_, run) => { advanceTo(5); return run(); }};
  await signOut({context, expiresAt:start + 120_000});
  navigator.locks = undefined;
  advanceTo(59);
  const fragment = new URL(destinations[0], "https://admin.example.invalid").hash;
  assert.equal(await logoutDestination(logoutTarget("network", fragment)), "/login");
  assert.deepEqual(remaining, ["55000", "1000"]);
});

test("웹 잠금 대기 중 최초 기한이 지나면 전송하지 않음", async t => {
  const {destinations, requests, advanceTo} = logoutFixture(t, acknowledged);
  navigator.locks = {request: async (_, run) => { advanceTo(60); return run(); }};
  await signOut({context, expiresAt:start + 120_000});
  assert.deepEqual(requests, []);
  assert.deepEqual(destinations, ["/login?notice=unconfirmed"]);
});

test("서버가 종료 미확인을 명시하면 복구 버튼이나 기기 완료 안내를 표시하지 않음", async t => {
  const fs = require("node:fs");
  const path = require("node:path");
  const Module = require("node:module");
  const ts = require("typescript");
  const {renderToStaticMarkup} = require("react-dom/server");
  const {logoutUnconfirmed} = require("../../src/lib/admin/access.ts");
  const resolve = Module._resolveFilename;
  t.mock.method(Module, "_resolveFilename", function(name, ...args) {
    return resolve.call(this, name.startsWith("@/") ? path.resolve(__dirname, "../../src", name.slice(2)) : name, ...args);
  });
  require.extensions[".tsx"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    fileName: filename,
    compilerOptions: {module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022, esModuleInterop:true, jsx:ts.JsxEmit.ReactJSX},
  }).outputText, filename);
  t.after(() => { delete require.extensions[".tsx"]; });
  const login = require("../../src/app/(auth)/login/page.tsx").default;
  const render = async notice => renderToStaticMarkup(await login({searchParams:Promise.resolve({notice})}));
  const html = await render("unconfirmed");
  assert.equal(logoutUnconfirmed, "서버 로그아웃을 확인할 수 없습니다. 로그인 상태를 다시 확인해 주세요.");
  assert.ok(html.includes(logoutUnconfirmed));
  assert.doesNotMatch(html, /로그아웃했습니다|로그아웃 완료|로그아웃 다시 시도/);
  assert.ok((await render("local-only")).includes(logoutUnconfirmed));
  for (const notice of ["logout-network", "retry-logout"]) {
    const retry = await render(notice);
    assert.match(retry, /로그아웃을 다시 시도해 주세요/);
    assert.match(retry, /최대 60초/);
    assert.match(retry, /세션이 먼저 만료/);
    assert.equal(retry.includes("로그아웃 응답을 받지 못했습니다"), notice === "logout-network");
  }
  const {destinations} = logoutFixture(t, () => Response.json({
    code:"ADMIN_LOGOUT_UNCONFIRMED", message:logoutUnconfirmed,
  }, {status:502}));
  await signOut({context, expiresAt:start + 80_000});
  assert.deepEqual(destinations, ["/login?notice=unconfirmed"]);
});
