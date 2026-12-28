/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const React = require("react");
const jsx = require("react/jsx-runtime");
const { renderToStaticMarkup } = require("react-dom/server");
const { setImmediate: flush } = require("node:timers/promises");

const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  return resolve.call(this, name.startsWith("@/") ? path.resolve(__dirname, "../../src", name.slice(2)) : name, ...args);
};
require.extensions[".tsx"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  fileName: filename,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
}).outputText, filename);
const { PasswordForm } = require("../../src/components/auth/PasswordForm.tsx");
const { SessionBoundary } = require("../../src/components/auth/SessionBoundary.tsx");
const { SessionProblem } = require("../../src/components/auth/SessionProblem.tsx");
const { ReadyCheck } = require("../../src/components/auth/ReadyCheck.tsx");
const ErrorPage = require("../../src/app/error.tsx").default;

function setGlobal(t, name, value) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, name, saved);
    else delete globalThis[name];
  });
}

function mount(t, sessionType = "FIRST_CHANGE_RESTRICTED") {
  const profile = {context:"before", sessionType, roleCode:"TENANT_MASTER",
    tenantId:"007", expiresAt:Date.now()+600_000};
  // SSR supplies the real React context. Run the captured effect and form handler
  // against a controllable browser clock and delayed HTTP responses.
  const effects = t.mock.method(React, "useEffect", () => {});
  const refs = t.mock.method(React, "useRef");
  let problem = null;
  const useState = React.useState;
  t.mock.method(React, "useState", initial => initial === null
    ? [problem, value => { problem = value; }] : useState(initial));
  const elements = t.mock.method(jsx, "jsxs");
  const page = React.createElement(SessionBoundary, {profile}, sessionType === "NORMAL"
    ? React.createElement("p", null, "관리자 전용 정보") : React.createElement(PasswordForm, {profile}));
  const render = () => renderToStaticMarkup(page);
  render();
  const save = elements.mock.calls.find(call => call.arguments[0] === "form")?.arguments[1].onSubmit;
  const content = refs.mock.calls[0].result.current = { hidden:false };
  const destinations = [];
  const schedules = [];
  let tick, expire;
  const window = Object.assign(new EventTarget(), {
    location: {href:"https://admin.example.invalid/seoul", replace(url) { destinations.push(url); }},
    setInterval(callback, delay) { tick = callback; schedules.push(delay); },
    setTimeout(callback) { expire = callback; },
  });
  const document = Object.assign(new EventTarget(), {hidden:false});
  let cleanup;
  t.after(() => cleanup?.());
  setGlobal(t, "window", window);
  setGlobal(t, "document", document);
  setGlobal(t, "BroadcastChannel", undefined);
  setGlobal(t, "navigator", {});
  setGlobal(t, "FormData", class {
    get(field) { return field === "current-password" ? "A1!temporary" : "B2!replacement"; }
  });
  const old = Promise.withResolvers();
  const change = Promise.withResolvers();
  const checks = [];
  setGlobal(t, "fetch", async (url, {signal}) => {
    if (url === "/internal/admin/password") {
      assert.ok(checks[0].aborted, "cancel the previous verification before ACC-20");
      return change.promise;
    }
    assert.equal(url, "/internal/admin/session");
    checks.push(signal);
    return checks.length === 1 ? old.promise : Response.json(profile);
  });
  cleanup = effects.mock.calls[0].arguments[0]();
  assert.equal(checks.length, 0, "SSR 검증 직후 중복 요청 없음");
  assert.deepEqual(schedules, [60_000]);
  return { profile, checks, old, change, destinations, tick: () => tick(), expire,
    content, schedules, window, document, render,
    save: () => save({preventDefault(){}}),
    focus: () => document.dispatchEvent(new Event("visibilitychange")),
  };
}

test("최초 변경 중 기존 쿠키의 늦은 401과 주기·탭 복귀 검증이 새 세션 이동을 가로채지 않음", async t => {
  const state = mount(t);
  void state.tick();
  const saved = state.save();
  assert.equal(state.checks[0].aborted, true);
  state.old.resolve(Response.json({code:"ADMIN_EXPIRED"}, {status:401}));
  await flush();
  state.focus();
  await state.tick();
  state.expire();
  assert.equal(state.checks.length, 1);
  assert.deepEqual(state.destinations, []);
  state.change.resolve(Response.json({...state.profile, context:"after", sessionType:"READY_CHECK_PENDING"}));
  await saved;
  assert.deepEqual(state.destinations, ["/ready"]);
  assert.equal(state.checks.length, 1);
});

test("최초 변경 실패 시 즉시 세션을 다시 확인하고 주기 검증을 재개", async t => {
  const state = mount(t);
  void state.tick();
  const saved = state.save();
  state.change.resolve(Response.json({code:"ACC_PASSWORD_MISMATCH"}, {status:400}));
  await saved;
  assert.equal(state.checks.length, 2);
  state.old.resolve(Response.json({code:"ADMIN_EXPIRED"}, {status:401}));
  await flush();
  await state.tick();
  assert.equal(state.checks.length, 3);
  assert.deepEqual(state.destinations, []);
});

test("같은 세션의 성공한 보호 요청만 다음 주기를 미루고 진행 중인 확인은 중복하지 않음", async t => {
  const state = mount(t, "NORMAL");
  const verified = detail => state.window.dispatchEvent(new CustomEvent("moduta-verified", {detail}));
  verified("other");
  assert.deepEqual(state.schedules, [60_000]);
  verified(state.profile.context);
  assert.deepEqual(state.schedules, [60_000, 60_000]);
  const first = state.tick();
  state.focus();
  await state.tick();
  assert.equal(state.checks.length, 1);
  assert.equal(state.checks[0].aborted, false);
  assert.equal(state.content.hidden, true);
  state.old.resolve(Response.json(state.profile));
  await first;
  assert.equal(state.content.hidden, false);
});

test("숨김·BFCache 이동은 화면을 가리고 중단하며 복원 후 늦은 401을 무시", async t => {
  const state = mount(t, "NORMAL");
  void state.tick();
  state.document.hidden = true;
  state.focus();
  assert.equal(state.checks[0].aborted, true);
  assert.equal(state.content.hidden, true);
  await state.tick();
  state.window.dispatchEvent(new Event("pagehide"));
  state.document.hidden = false;
  state.focus();
  assert.equal(state.checks.length, 1);
  state.window.dispatchEvent(Object.assign(new Event("pageshow"), {persisted:true}));
  assert.equal(state.content.hidden, true);
  assert.equal(state.checks.length, 2);
  state.old.resolve(Response.json({code:"GWY_SESSION_ENDED"}, {status:401}));
  await flush();
  assert.deepEqual(state.destinations, []);
  assert.equal(state.content.hidden, false);
});

for (const [sessionType, destination] of [["FIRST_CHANGE_RESTRICTED", "/first-password"], ["READY_CHECK_PENDING", "/ready"]]) {
  test("기존 계정에 대한 제한 전환 시 세션을 유지하고 " + destination + "로 이동", async t => {
    const state = mount(t, "NORMAL");
    state.old.resolve(Response.json({...state.profile, sessionType}));
    await state.tick();
    assert.equal(state.content.hidden, true);
    assert.deepEqual(state.destinations, [destination]);
    await state.tick();
    assert.equal(state.checks.length, 1);
  });
}

for (const [status, code] of [[403,"GWY_FORBIDDEN"], [503,"GWY_SESSION_CHECK_UNAVAILABLE"], [404,"MISSING"], [200,"INVALID"]]) {
  test("세션 응답 " + code + " 시 관리자 화면을 제거하고 재검증한 경우에만 복원", async t => {
    const state = mount(t, "NORMAL");
    state.old.resolve(Response.json({code, message:"unsafe-debug-details"}, {status}));
    await state.tick();
    assert.equal(state.content.hidden, true);
    const html = state.render();
    assert.match(html, status === 403 ? /접근 권한이 없습니다/ : /로그인 상태를 확인할 수 없습니다/);
    assert.doesNotMatch(html, /관리자 전용 정보|unsafe-debug-details/);
    assert.match(html, /다시 확인/);
    assert.match(html, /href="\/login"/);
    state.focus();
    await flush();
    assert.match(state.render(), /관리자 전용 정보/);
    assert.deepEqual(state.destinations, []);
  });
}

test("상위 오류 화면에서 내부 오류 미노출, 장애 중 연속 재시도는 한 요청으로 제한", async t => {
  const elements = t.mock.method(jsx, "jsx");
  const html = renderToStaticMarkup(React.createElement(ErrorPage, {error:new Error("unsafe-debug-details")}));
  assert.match(html, /로그인 상태를 확인할 수 없습니다/);
  assert.doesNotMatch(html, /unsafe-debug-details/);
  const request = Promise.withResolvers();
  const retryAction = t.mock.fn(() => request.promise);
  renderToStaticMarkup(React.createElement(SessionProblem, {retryAction}));
  const retry = elements.mock.calls.findLast(call => call.arguments[0] === "button").arguments[1].onClick;
  const first = retry();
  await retry();
  assert.equal(retryAction.mock.callCount(), 1);
  request.resolve();
  await first;
  await retry();
  assert.equal(retryAction.mock.callCount(), 2);
});

test("로그인 전환 시 진행 중인 검증과 기존 탭의 재시도 중지", async t => {
  const state = mount(t, "NORMAL");
  const pending = state.tick();
  state.window.dispatchEvent(new Event("moduta-leaving"));
  assert.equal(state.content.hidden, true);
  assert.equal(state.checks[0].aborted, true);
  state.old.resolve(Response.json({code:"GWY_SESSION_ENDED"}, {status:401}));
  await pending;
  state.focus();
  await state.tick();
  assert.equal(state.checks.length, 1);
  assert.deepEqual(state.destinations, []);
});

for (const forbidden of [false, true]) {
  test("메뉴 이동 중 하위 페이지의 " + (forbidden ? "권한 거부" : "장애") + "를 그리기 전에 기존 셸 전체 교체", t => {
    const profile = {context:"before", sessionType:"NORMAL", roleCode:"TENANT_MASTER",
      tenantId:"007", expiresAt:Date.now()+600_000};
    const layouts = t.mock.method(React, "useLayoutEffect", () => {});
    const useState = React.useState;
    let reported;
    t.mock.method(React, "useState", initial => initial === undefined
      ? [reported, value => { reported = value; }] : useState(initial));
    const page = React.createElement(SessionBoundary, {profile},
      React.createElement("nav", null, "관리자 소속 및 권한"), React.createElement(SessionProblem, {forbidden}));
    const beforePaint = renderToStaticMarkup(page);
    assert.doesNotMatch(beforePaint, /role="alert"/);
    assert.match(beforePaint, /관리자 소속 및 권한/);
    layouts.mock.calls[0].arguments[0]();
    assert.equal(reported, forbidden);
    const html = renderToStaticMarkup(page);
    assert.doesNotMatch(html, /관리자 소속 및 권한/);
    assert.equal(html.match(/role="alert"/g)?.length, 1);
    assert.match(html, forbidden ? /접근 권한이 없습니다/ : /로그인 상태를 확인할 수 없습니다/);
  });
}

test("준비 확인 장애 후 수동·자동 재시도가 겹쳐도 TNT-02만 한 번 호출", async t => {
  const profile = {context:"before", sessionType:"READY_CHECK_PENDING", roleCode:"TENANT_MASTER",
    tenantId:"007", expiresAt:Date.now()+600_000};
  const effects = t.mock.method(React, "useEffect", () => {});
  const refs = t.mock.method(React, "useRef");
  let error = "";
  const useState = React.useState;
  t.mock.method(React, "useState", initial => initial === ""
    ? [error, value => { error = value; }] : useState(initial));
  const render = () => renderToStaticMarkup(React.createElement(ReadyCheck, {profile}));
  assert.match(render(), /10초마다 확인/);
  const destinations = [], requests = [];
  let scheduled, cleanup;
  t.after(() => cleanup?.());
  setGlobal(t, "window", Object.assign(new EventTarget(), {
    location: {href:"https://admin.example.invalid/ready", replace(url) { destinations.push(url); }},
    setTimeout(callback, delay) { if (delay <= 10_000) scheduled = {callback, delay}; },
  }));
  setGlobal(t, "document", Object.assign(new EventTarget(), {hidden:false}));
  setGlobal(t, "BroadcastChannel", undefined);
  const pending = Promise.withResolvers();
  setGlobal(t, "fetch", async url => {
    requests.push(url);
    return requests.length === 1 ? Response.json({code:"ADMIN_SESSION_STORE"}, {status:503}) : pending.promise;
  });
  cleanup = effects.mock.calls[0].arguments[0]();
  assert.equal(scheduled.delay, 0);
  await scheduled.callback();
  assert.match(render(), /다시 확인/);
  assert.ok(scheduled.delay > 9000);
  const retry = refs.mock.calls[0].result.current;
  retry();
  retry();
  await scheduled.callback();
  assert.deepEqual(requests, ["/internal/admin/ready", "/internal/admin/ready"]);
  pending.resolve(Response.json({ready:true}));
  await flush();
  assert.deepEqual(destinations, ["/seoul"]);
});
