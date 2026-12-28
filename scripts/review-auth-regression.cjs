/* eslint-disable @typescript-eslint/no-require-imports -- Standalone Node CommonJS regression runner. */
/**
 * Run from the repository root: node --test scripts/review-auth-regression.cjs
 * Uses only Node built-ins and the project's installed TypeScript/React.
 * Executes actual auth functions and page adapters in isolated VM contexts.
 * Storage and leaf view components are fakes; these are not browser/UI tests.
 * No real browser data, source files, or dependencies are modified by this script.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");
const ts = require("typescript");
const jsxRuntime = require("react/jsx-runtime");

const root = path.resolve(__dirname, "..");

function transpile(relativePath) {
  const fileName = path.join(root, relativePath);
  return ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
    fileName,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
}

const authSource = transpile("src/lib/mock-auth.ts");
const querySource = transpile("src/lib/auth-query.ts");

function storage() {
  const data = new Map();
  return {
    blocked: false,
    readsBlocked: false,
    writesBlocked: false,
    getItem(key) {
      if (this.blocked || this.readsBlocked) throw new DOMException("Storage read denied", "SecurityError");
      return data.get(String(key)) ?? null;
    },
    setItem(key, value) {
      if (this.blocked || this.writesBlocked) throw new DOMException("Storage write denied", "QuotaExceededError");
      data.set(String(key), String(value));
    },
    removeItem(key) {
      if (this.blocked || this.writesBlocked) throw new DOMException("Storage removal denied", "SecurityError");
      data.delete(String(key));
    },
  };
}

// Separate sessionStorage per simulated tab, with optional shared localStorage.
function tab(local = storage()) {
  const session = storage();
  const exports = {};
  const context = vm.createContext({ exports, crypto: webcrypto, TextEncoder, localStorage: local, sessionStorage: session });
  vm.runInContext(authSource, context, { filename: "src/lib/mock-auth.ts" });
  return { auth: exports, local, session, context };
}

function storageError(auth, expression) {
  return (error) => error instanceof auth.MockAuthStorageError
    && expression.test(error.message)
    && /저장소 접근을 허용.*다시 시도/.test(error.message);
}

function queryModule() {
  const exports = {};
  vm.runInNewContext(querySource, { exports }, { filename: "src/lib/auth-query.ts" });
  return exports;
}

test("all three ordinary accounts retain 1234, role homes, and failed-password rejection", async () => {
  const { auth } = tab();
  for (const [id, destination] of [["central.ops", "/national"], ["sd.operator", "/seoul"], ["platform.ops", "/platform"]]) {
    assert.equal(await auth.login(id, "1234"), destination);
    assert.equal(auth.readSession().id, id);
    auth.signOut();
    await assert.rejects(auth.login(id, "wrong"), /관리자 ID와 비밀번호/);
    assert.equal(auth.readSession(), null);
  }
});

test("temporary password and first-password restriction are unchanged", async () => {
  const { auth } = tab();
  assert.equal(auth.temporaryPassword, "Temp!2026");
  assert.equal(await auth.login("sd.admin", auth.temporaryPassword), "/first-password");
  assert.equal(auth.readPendingAccount().id, "sd.admin");
  await assert.rejects(auth.finishFirstPassword("Temp!2026"), /임시 비밀번호와 다른/);
});

test("another tab completing first password invalidates stale pending and permits ordinary login", async () => {
  const local = storage();
  const a = tab(local);
  const b = tab(local);
  await a.auth.login("sd.admin", "Temp!2026");
  await b.auth.login("sd.admin", "Temp!2026");
  assert.equal(await a.auth.finishFirstPassword("Changed!2026"), "/seoul");
  assert.equal(b.auth.readPendingAccount(), null);
  assert.equal(b.session.getItem("moduta.mock.first-password"), null);
  await assert.rejects(b.auth.finishFirstPassword("Another!2026"), /일반 로그인/);
  assert.equal(await b.auth.login("sd.admin", "Changed!2026"), "/seoul");
  await assert.rejects(b.auth.login("sd.admin", "Temp!2026"), /관리자 ID와 비밀번호/);
});

test("missing, empty, repeated and unknown reset tokens cannot use the latest mail", async () => {
  const { auth, local } = tab();
  auth.requestReset("sd.operator@moduta.example");
  const latest = auth.readLatestMail();
  assert.equal(latest.id, "sd.operator");
  for (const token of [undefined, null, "", "unknown-token", [latest.token, latest.token]]) {
    assert.equal(auth.readMail(token), null);
    await assert.rejects(auth.finishReset(token, "Unauthorized!2026"), /다시 요청/);
  }
  assert.equal(local.getItem("moduta.mock.password.sd.operator"), null);
  assert.equal(auth.readMail(latest.token).id, "sd.operator");
});

test("explicit token remains account-specific even when a different mail is latest", () => {
  const { auth } = tab();
  auth.requestReset("sd.operator@moduta.example");
  const first = auth.readLatestMail();
  auth.requestReset("central.ops@moduta.example");
  assert.equal(auth.readLatestMail().id, "central.ops");
  assert.equal(auth.readMail(first.token).id, "sd.operator");
});

test("replacement invalidates old token; valid token changes only its account and cannot be reused", async () => {
  const { auth } = tab();
  auth.requestReset("sd.operator@moduta.example");
  const old = auth.readLatestMail();
  auth.requestReset("sd.operator@moduta.example");
  const fresh = auth.readLatestMail();
  assert.notEqual(old.token, fresh.token);
  assert.equal(auth.readMail(old.token), null);
  await assert.rejects(auth.finishReset(old.token, "Old!2026"), /다시 요청/);
  await auth.finishReset(fresh.token, "Reset!2026");
  assert.equal(auth.readMail(fresh.token), null);
  assert.equal(auth.readLatestMail(), null);
  await assert.rejects(auth.finishReset(fresh.token, "Again!2026"), /다시 요청/);
  assert.equal(await auth.login("sd.operator", "Reset!2026"), "/seoul");
  assert.equal(await auth.login("central.ops", "1234"), "/national");
});

test("unknown mail request does not expose a previous request", () => {
  const { auth } = tab();
  auth.requestReset("sd.operator@moduta.example");
  assert.equal(auth.requestReset("unknown@example.com"), null);
  assert.equal(auth.readLatestMail(), null);
});

test("request storage failure has request-specific guidance and can retry", () => {
  const { auth, local } = tab();
  local.writesBlocked = true;
  assert.throws(() => auth.requestReset("sd.operator@moduta.example"), storageError(auth, /메일을 요청하지/));
  local.writesBlocked = false;
  assert.equal(auth.requestReset("sd.operator@moduta.example").id, "sd.operator");
  assert.ok(auth.readLatestMail().token);
});

test("recent-mail and explicit-link lookup failures differ from invalid links and can retry", () => {
  const { auth, local } = tab();
  auth.requestReset("sd.operator@moduta.example");
  const mail = auth.readLatestMail();
  local.readsBlocked = true;
  assert.throws(() => auth.readMail(mail.token), storageError(auth, /링크를 조회하지/));
  assert.throws(() => auth.readLatestMail(), storageError(auth, /최근 모의 메일을 조회하지/));
  assert.equal(auth.readMail(undefined), null);
  local.readsBlocked = false;
  assert.equal(auth.readMail(mail.token).id, "sd.operator");
  assert.equal(auth.readLatestMail().token, mail.token);
});

test("blocked storage property getters are also translated to actionable errors", () => {
  const { auth, context } = tab();
  Object.defineProperty(context, "localStorage", {
    get() { throw new DOMException("Denied storage getter", "SecurityError"); },
  });
  assert.throws(() => auth.requestReset("sd.operator@moduta.example"), storageError(auth, /메일을 요청하지/));
  assert.throws(() => auth.readLatestMail(), storageError(auth, /최근 모의 메일을 조회하지/));
  assert.throws(() => auth.readMail("some-token"), storageError(auth, /링크를 조회하지/));
});

test("failed password write retains token for retry", async () => {
  const { auth, local } = tab();
  auth.requestReset("sd.operator@moduta.example");
  const mail = auth.readLatestMail();
  local.writesBlocked = true;
  await assert.rejects(auth.finishReset(mail.token, "Retry!2026"), storageError(auth, /비밀번호를 저장하지/));
  local.writesBlocked = false;
  assert.ok(auth.readMail(mail.token));
  await auth.finishReset(mail.token, "Retry!2026");
  assert.equal(await auth.login("sd.operator", "Retry!2026"), "/seoul");
});

test("session and pending storage errors are explicit to consumers", async () => {
  const { auth, local, session } = tab();
  session.blocked = true;
  assert.throws(auth.readSession, storageError(auth, /로그인 정보를 조회하지/));
  assert.throws(auth.readPendingAccount, storageError(auth, /변경 상태를 조회하지/));
  session.blocked = false;
  await auth.login("sd.admin", "Temp!2026");
  local.readsBlocked = true;
  assert.throws(auth.readPendingAccount, storageError(auth, /변경 상태를 조회하지/));
});

test("latest: first password write failure retains pending, with no saved-password guidance", async () => {
  const { auth, local } = tab();
  await auth.login("sd.admin", "Temp!2026");
  local.writesBlocked = true;
  await assert.rejects(auth.finishFirstPassword("Retry!2026"), storageError(auth, /새 비밀번호를 저장하지/));
  local.writesBlocked = false;
  assert.equal(local.getItem("moduta.mock.password.sd.admin"), null);
  assert.equal(auth.readPendingAccount().id, "sd.admin");
  assert.equal(await auth.finishFirstPassword("Retry!2026"), "/seoul");
});

test("latest: first password saved but pending removal/session activation fails, new password works", async () => {
  for (const method of ["removeItem", "setItem"]) {
    const { auth, local, session } = tab();
    await auth.login("sd.admin", "Temp!2026");
    const original = session[method];
    session[method] = () => { throw new Error("session failure"); };
    await assert.rejects(auth.finishFirstPassword("Saved!2026"), error => error instanceof auth.MockPasswordSavedError
      && /새 비밀번호는 저장되었지만 로그인 세션 활성화/.test(error.message) && /새 비밀번호로 로그인/.test(error.message));
    assert.ok(local.getItem("moduta.mock.password.sd.admin"));
    session[method] = original;
    assert.equal(auth.readPendingAccount(), null);
    assert.equal(await auth.login("sd.admin", "Saved!2026"), "/seoul");
  }
});

test("latest: reset password saved/token consumed but signOut fails, new password works", async () => {
  const { auth, session } = tab();
  await auth.login("sd.operator", "1234");
  auth.requestReset("sd.operator@moduta.example");
  const mail = auth.readLatestMail();
  session.writesBlocked = true;
  await assert.rejects(auth.finishReset(mail.token, "Saved!2026"), error => error instanceof auth.MockPasswordSavedError
    && /새 비밀번호는 저장되었지만.*로그아웃/.test(error.message) && /새 비밀번호로 로그인/.test(error.message));
  assert.equal(auth.readMail(mail.token), null);
  session.writesBlocked = false;
  assert.equal(await auth.login("sd.operator", "Saved!2026"), "/seoul");
});

test("latest: reset token cleanup failure after password write also reports saved password", async () => {
  const { auth, local } = tab();
  auth.requestReset("sd.operator@moduta.example");
  const mail = auth.readLatestMail();
  const original = local.removeItem;
  local.removeItem = () => { throw new Error("cleanup failure"); };
  await assert.rejects(auth.finishReset(mail.token, "Saved!2026"), error => error instanceof auth.MockPasswordSavedError);
  local.removeItem = original;
  assert.equal(await auth.login("sd.operator", "Saved!2026"), "/seoul");
});

test("PG metadata permits local representative only", () => {
  const { auth } = tab();
  for (const account of auth.accounts) assert.equal(auth.canEditPaymentSettings(account), account.id === "sd.admin");
  assert.equal(auth.canEditPaymentSettings(null), false);
  assert.equal(auth.findAccount("sd.admin").representative, true);
  assert.equal(auth.findAccount("sd.operator").representative, false);
});

test("query normalization keeps single and omitted id; rejects repeated id and token", () => {
  const query = queryModule();
  assert.equal(query.authQueryString("sd.operator"), "sd.operator");
  assert.equal(query.authQueryString(undefined), undefined);
  assert.equal(query.authQueryString(""), "");
  assert.equal(query.authQueryString(["sd.operator", "sd.admin"]), undefined);
  assert.equal(query.authQueryString(["token", "token"]), undefined);
});

test("all five actual auth page adapters safely normalize query arrays", async () => {
  const query = queryModule();
  // Only page props are inspected. Do not mount or claim to test the leaf views.
  const access = {};
  vm.runInNewContext(transpile("src/lib/admin/access.ts"), { exports: access }, { filename: "src/lib/admin/access.ts" });
  const imports = {
    "@/lib/auth-query": query,
    "@/lib/admin/access": access,
    "react/jsx-runtime": jsxRuntime,
    "@/components/auth/Login": { Login: "Login" },
    "@/components/auth/PasswordForm": { PasswordForm: "PasswordForm" },
    "@/components/auth/Recovery": { Recovery: "Recovery" },
  };
  const cases = [
    ["login", "initialId"], ["forgot-password", "id"], ["forgot-password/sent", "id"],
    ["reset-password/complete", "id"], ["reset-password", "token"],
  ];
  for (const [route, prop] of cases) {
    const fileName = `src/app/(auth)/${route}/page.tsx`;
    const exports = {};
    vm.runInNewContext(transpile(fileName), {
      exports,
      require(name) {
        assert.ok(Object.hasOwn(imports, name), `Unexpected page import: ${name}`);
        return imports[name];
      },
    }, { filename: fileName });
    const key = prop === "token" ? "token" : "id";
    for (const [value, expected] of [["sd.operator", "sd.operator"], [undefined, undefined], [["sd.operator", "sd.admin"], undefined]]) {
      const rendered = await exports.default({ searchParams: Promise.resolve({ [key]: value }) });
      assert.equal(rendered.props[prop], expected, `${route} prop ${prop}`);
    }
    if (route === "login") {
      const result = await exports.default({ searchParams: Promise.resolve({ notice: "unconfirmed" }) });
      assert.match(result.props.notice, /서버 로그아웃을 확인할 수 없습니다/);
      assert.doesNotMatch(result.props.notice, /로그아웃 완료|로그아웃했습니다/);
    }
    if (route === "forgot-password/sent") {
      const rendered = await exports.default({ searchParams: Promise.resolve({ id: ["sd.admin", "sd.operator"], token: ["one", "two"] }) });
      assert.equal(rendered.props.id, undefined);
      assert.equal(rendered.props.token, undefined);
    }
  }
});
