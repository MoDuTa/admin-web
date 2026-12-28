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

function setGlobal(t, name, value) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, name, saved);
    else delete globalThis[name];
  });
}

function mount(t) {
  const profile = {context:"before", sessionType:"FIRST_CHANGE_RESTRICTED", roleCode:"TENANT_MASTER",
    tenantId:"007", expiresAt:Date.now()+60000};
  // SSR supplies the real React context. Run the captured effect and form handler
  // against a controllable browser clock and delayed HTTP responses.
  const effects = t.mock.method(React, "useEffect", () => {});
  const elements = t.mock.method(jsx, "jsxs");
  renderToStaticMarkup(React.createElement(SessionBoundary, {profile}, React.createElement(PasswordForm, {profile})));
  const save = elements.mock.calls.find(call => call.arguments[0] === "form").arguments[1].onSubmit;
  const destinations = [];
  let tick, expire;
  const window = Object.assign(new EventTarget(), {
    location: {replace(url) { destinations.push(url); }},
    setInterval(callback) { tick = callback; },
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
  return { profile, checks, old, change, destinations, tick, expire,
    save: () => save({preventDefault(){}}),
    focus: () => document.dispatchEvent(new Event("visibilitychange")),
  };
}

test("최초 변경 중 기존 쿠키의 늦은 401과 주기·탭 복귀 검증이 새 세션 이동을 가로채지 않음", async t => {
  const state = mount(t);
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
