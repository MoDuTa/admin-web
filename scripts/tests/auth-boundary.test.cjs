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
