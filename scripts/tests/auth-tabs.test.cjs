/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { enter, signOut, submit, watchSession } = require("../../src/lib/admin/client.ts");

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
