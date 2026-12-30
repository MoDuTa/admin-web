/* eslint-disable @typescript-eslint/no-require-imports */
// Run after npm run build. Real Next server and Chrome, isolated local HTTP stub for the Gateway.
const http = require("node:http");
const { once } = require("node:events");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { currentPath, isSession, redisProxy, sessionGateway, checkSessions } = require("./session-browser.cjs");
const { handleBusiness, checkBusiness } = require("./business-browser.cjs");
const { handleCenters, checkCenters } = require("./centers-browser.cjs");
const { handleField, checkField } = require("./field-browser.cjs");
const { handleStations, checkStations } = require("./stations-browser.cjs");
const { handleReports, checkReports } = require("./reports-browser.cjs");
const { handleAssets, checkAssets } = require("./assets-browser.cjs");
const { handleRegion, checkRegion } = require("./region-browser.cjs");
const mock = sessionGateway();
const host = "127.0.0.1";
const calls = [];
let refresh = 0;
const testRedis = process.env.ADMIN_SESSION_REDIS_URL || "";
const shared = !!testRedis;
if(shared && new URL(testRedis).hostname !== "127.0.0.1")
  throw Error("Browser checks require an isolated loopback Redis instance.");
let rotation;
// Hold both expired requests until they have the same old token. Also hold
// both retries so that neither request promotes the profile before its peer.
function rendezvous(parties) {
  let release;
  let arrived = 0;
  const barrier = new Promise(resolve => { release = resolve; });
  return async () => {
    if (++arrived === parties) release();
    const timer = setTimeout(release, 5000);
    await barrier;
    clearTimeout(timer);
    return arrived === parties;
  };
}
function session(first, roleCode = "TENANT_GENERAL") {
  return { accessToken:first ? "first-credential" : "access-credential", refreshToken:"refresh-credential",
    accessExpiresAt:new Date(Date.now()+600000).toISOString(), sessionAbsoluteExpiresAt:absolute,
    sessionType:first ? "FIRST_CHANGE_RESTRICTED":"NORMAL",roleCode,
    tenantId:roleCode.startsWith("TENANT") ? "007":null, isChangeRequired:first, isReadyPending:false };
}
const absolute = new Date(Date.now()+3600000).toISOString();
const tenantDetail = "/api/admin/tenant/tenants/007";
const pendingSession = () => ({ ...session(false, "TENANT_MASTER"), sessionType:"READY_CHECK_PENDING", isReadyPending:true });
const probes = [];
let promoteAfter;
let heldProbe;
function holdNextProbe() {
  let started, release;
  const entered = new Promise(resolve => { started = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  heldProbe = { started, gate };
  return { entered, release };
}
async function probe(req, send) {
  assert.equal(req.method, "GET");
  assert.equal(req.url, tenantDetail);
  assert.equal(req.headers["x-tenant-id"], undefined);
  if (rotation) {
    if (req.headers.authorization === "Bearer access-credential") {
      rotation.expired++;
      if (!await rotation.before()) return send({code:"TEST_MISSING_CONCURRENT_REQUEST"}, 503);
      return send({code:"GWY_TOKEN_EXPIRED"}, 401);
    }
    assert.ok(req.headers.authorization === "Bearer rotated");
    rotation.retried++;
    if (!await rotation.after()) return send({code:"TEST_MISSING_RETRY"}, 503);
    return send({data:{tenantId:"007"}});
  }
  assert.ok(req.headers.authorization === "Bearer access-credential");
  probes.push(Date.now());
  const held = heldProbe;
  if (held) {
    heldProbe = undefined;
    held.started();
    await held.gate;
  } else if (!promoteAfter || probes.length <= promoteAfter) {
    return send({code:"GWY_READY_CHECK_PENDING"}, 403);
  }
  return send({data:{tenantId:"007"}});
}
const gateway = http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = raw && JSON.parse(raw);
  const actor = mock.actor(req);
  const args = { req, url:new URL(req.url, "http://" + host), body, send, actor };
  if (handleRegion(args) || handleCenters(args) || await handleField(args)) return;
  if (actor && (await handleStations(args) || await handleReports(args) ||
      await handleAssets(args) || await handleBusiness(args))) return;
  calls.push([req.method,req.url]);
  function send(json,status=200) {
    res.writeHead(status, {"content-type":"application/json","cache-control":"no-store"});
    res.end(JSON.stringify(json));
  }
  const path = req.url.split("?")[0];
  if (await mock.handle(req, res, body, send, session)) return;
  if(path === tenantDetail) return probe(req, send);
  if(path === "/api/account/logins/admin") {
    if(body.loginId === "pending") return send({data:pendingSession()});
    if(body.loginId === "first") return send({data:session(true,"TENANT_MASTER")});
    return send({code:"ACC_LOGIN_FAILED"},401);
  }
  if(path === "/api/me/account/password" && req.method==="PUT" && req.headers.authorization==="Bearer first-credential"
      && body.currentPassword==="Temp!123" && body.newPassword==="Another!123") {
    await new Promise(resolve => setTimeout(resolve, 500));
    return send({data:{result:"CHANGED",session:pendingSession()}});
  }
  if(path === "/api/account/logouts" && body.accessToken) return send({data:{result:"ENDED"}});
  if(path === "/api/account/token-refreshes" && body.refreshToken==="refresh-credential"){
    refresh++;
    return send({data:{...pendingSession(),accessToken:"rotated",refreshToken:"next"}});
  }
  send({code:"GWY_UPSTREAM_UNAVAILABLE"},503);
});

async function listen(server) {
  server.listen(0,host);
  await once(server,"listening");
  return server.address().port;
}

async function startServer(gatewayPort, servers, redisUrl, preview = false) {
  const socket = http.createServer();
  const port = await listen(socket);
  socket.close();
  const origin = "http://"+host+":"+port;
  const server = spawn(process.execPath, [".next/standalone/server.js"],
    { env:{...process.env, NEXT_PUBLIC_NAVER_MAP_CLIENT_ID:"", ADMIN_SESSION_REDIS_URL:redisUrl, PORT:String(port), HOSTNAME:host, ADMIN_WEB_ORIGIN:origin, MODUTA_GATEWAY_URL:"http://"+host+":"+gatewayPort,
        ADMIN_WEB_LOCAL_MODE:"true", ADMIN_SESSION_ENCRYPTION_KEY:Buffer.alloc(32, 7).toString("base64"),
        ADMIN_PLATFORM_PREVIEW: String(preview), TRUST_CLOUDFRONT_VIEWER_ADDRESS:"false"}, stdio:"inherit" });
  servers.push(server);
  for(let n=0;n<60;n++){
    if(await fetch(origin).then(r=>r.ok,()=>false)) return origin;
    await new Promise(resolve=>setTimeout(resolve,200));
  }
  throw new Error("Standalone server did not start at " + origin);
}

// Exercise the real Next session store and TNT-02. Do not open /ready until
// the race is over: its scheduled browser poll would add a third request.
async function checkRotation(browser, origin, peer, errors) {
  const context = await browser.newContext();
  const stale = await browser.newContext();
  const origins = peer ? [origin, peer] : [origin];
  const beforeChecks = mock.checks;
  try {
    const login = await context.request.post(origin+"/internal/admin/login", {
      headers: { Origin:origin, "X-Admin-Web":"1" },
      data: { loginId:"pending", password:"Temp!123" },
    });
    assert.equal(login.status(), 200);
    const profile = await login.json();
    assert.equal(profile.sessionType, "READY_CHECK_PENDING");
    assert.equal(profile.roleCode, "TENANT_MASTER");
    assert.equal(profile.tenantId, "007");
    for (const server of origins) {
      const remote = await internal(context, server, "session", profile);
      assert.equal(remote.status(), 200);
      assert.ok((await remote.json()).context === profile.context);
    }
    assert.equal(refresh, 0);
    rotation = { expired:0, retried:0, before:rendezvous(origins.length), after:rendezvous(origins.length) };
    const results = await Promise.all(origins.map(server => internal(context, server, "ready", profile)));
    for (const result of results) {
      assert.equal(result.status(), 200);
      assert.deepEqual(await result.json(), {ready:true});
    }
    assert.equal(mock.checks, beforeChecks, "TNT-02 alone verifies a pending session");
    assert.equal(rotation.expired, origins.length);
    assert.equal(rotation.retried, origins.length);
    rotation = undefined;
    assert.equal(refresh, 1);
    const target = peer ?? origin;
    const remote = await internal(context, target, "session", profile);
    assert.equal(remote.status(), 200);
    const current = await remote.json();
    assert.equal(current.sessionType, "NORMAL");
    assert.ok(current.context === profile.context);
    const page = await watchPage(context, errors);
    await page.goto(target+"/seoul");
    assert.ok(mock.checks > beforeChecks);
    await heading(page, "현장 운영");
    const handle = (await context.cookies(target)).find(c => isSession(c) && c.httpOnly);
    assert.ok(handle);
    await stale.addCookies([handle]);
    const loggedOut = await internal(context, origin, "logout", profile);
    assert.equal(loggedOut.status(), 200);
    assert.equal((await internal(stale, target, "ready", profile)).status(), 401);
    const other = await watchPage(stale, errors);
    await other.goto(target+"/seoul");
    await signedOut(other);
    assert.equal(refresh, 1);
    console.log(peer ? "PASS shared Redis session / two standalone servers / one rotation / logout"
      : "PASS single server / one rotation / logout");
  } finally {
    rotation = undefined;
    await context.close();
    await stale.close();
  }
}

function internal(context, origin, action, profile) {
  return context.request.post(origin+"/internal/admin/"+action, {
    headers:{ Origin:origin, "X-Admin-Web":"1" },
    data:{context:profile.context}, timeout:22000,
  });
}
function readyResponse(page, origin, timeout = 6500) {
  return page.waitForResponse(r => r.url() === origin+"/internal/admin/ready" &&
    r.request().method() === "POST", {timeout});
}
// Login and password success both immediately replace the document. Read the
// profile from the new page's session instead of a discarded response body.
async function readProfile(page, origin, response) {
  const check = await internal(page.context(), origin, "session", response.request().postDataJSON());
  assert.equal(check.status(), 200);
  return check.json();
}
async function expectPending(response) {
  assert.equal(response.status(), 403);
  assert.equal((await response.json()).code, "GWY_READY_CHECK_PENDING");
}

// Hold a genuine BFF request past logout. The browser may cancel its own fetch
// during navigation, so use a second client with a copy of the old cookie.
async function logoutWhilePending(browser, page, origin, profile, click, wait) {
  const stale = await browser.newContext();
  const { entered, release } = holdNextProbe();
  try {
    await stale.addCookies(await page.context().cookies(origin));
    const pending = internal(stale, origin, "ready", profile);
    const timer = setTimeout(release, 6000);
    try {
      await Promise.race([entered, pending.then(() => { throw Error("Ready probe did not reach the Gateway"); })]);
      await click("로그인으로 돌아가기");
      await wait("/login");
    } finally {
      clearTimeout(timer);
      release();
    }
    assert.equal((await pending).status(), 401);
    assert.equal((await internal(stale, origin, "session", profile)).status(), 401);
    assert.equal(new URL(page.url()).pathname, "/login");
    assert.ok(!(await page.context().cookies(origin)).some(isSession));
    assert.equal(refresh, 0);
    console.log("PASS pending login / logout invalidates late success");
  } finally {
    release();
    await stale.close();
  }
}

async function changeAndWait(page, origin, click, wait) {
  const start = probes.length;
  promoteAfter = start + 1;
  const checks = mock.checks;
  const firstResponse = readyResponse(page, origin);
  const request = page.waitForRequest("**/internal/admin/password");
  await click("비밀번호 변경");
  await request;
  assert.ok(await page.getByRole("button",{name:"비밀번호 변경"}).isDisabled());
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const first = await firstResponse;
  const profile = await readProfile(page, origin, first);
  assert.equal(profile.sessionType, "READY_CHECK_PENDING");
  assert.equal(profile.tenantId, "007");
  assert.equal(profile.roleCode, "TENANT_MASTER");
  await wait("/ready");
  await expectPending(first);
  await page.getByRole("status").filter({hasText:"10초"}).waitFor();
  const handle = (await page.context().cookies(origin)).find(isSession);
  assert.ok(handle?.httpOnly);
  assert.equal(mock.checks, checks, "no concurrent session probe during password change or readiness");
  const second = await readyResponse(page, origin, 16000);
  assert.equal(second.status(), 200);
  assert.ok(second.request().postDataJSON().context === profile.context);
  await wait("/seoul");
  const current = await internal(page.context(), origin, "session", profile);
  assert.equal(current.status(), 200);
  const normal = await current.json();
  assert.ok(normal.context === profile.context);
  assert.equal(normal.sessionType, "NORMAL");
  assert.equal(normal.tenantId, profile.tenantId);
  assert.equal(normal.roleCode, profile.roleCode);
  assert.ok((await page.context().cookies(origin)).some(c => c.name === handle.name && c.value === handle.value));
  assert.equal(probes.length - start, 2);
  const elapsed = probes[start+1] - probes[start];
  assert.ok(elapsed >= 9500 && elapsed < 16000, "Expected a single retry after ten seconds");
  assert.equal(refresh, 0);
  assert.equal(calls.filter(([,path])=>path === "/api/me/account/password").length, 1);
  console.log("PASS first change / pending 403 / 200 after", elapsed, "ms / same session / no refresh");
}

// Only the intentional login failure, pending checks and denied pages are
// expected HTTP errors. Keep page exceptions and transport failures separate.
function expectedStatus(path, status) {
  return (path === "/internal/admin/login" && status === 401) ||
    (path === "/internal/admin/ready" && status === 403) ||
    (["/platform/uptime", "/seoul/drivers"].includes(path) && status === 404);
}

async function watchPage(context, errors, expectedFault = () => false) {
  const expected = (path, status) => expectedStatus(path, status) || expectedFault(path, status);
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  page.on("pageerror", () => errors.push("page exception"));
  page.on("console", message => {
    if (message.type() !== "error") return;
    const url = URL.parse(message.location().url);
    const code = /^Failed to load resource: the server responded with a status of (\d+)/.exec(message.text());
    if (!code || !url || !expected(url.pathname, Number(code[1]))) {
      errors.push("console error " + (url?.pathname ?? "unknown"));
    }
  });
  page.on("response", response => {
    const path = new URL(response.url()).pathname;
    if (response.status() >= 400 && !expected(path, response.status()))
      errors.push("HTTP " + response.status() + " " + path);
  });
  page.on("requestfailed", request => {
    const url = new URL(request.url());
    // Navigation interrupts Next.js prefetches and in-flight checks by design.
    if (request.failure()?.errorText === "net::ERR_ABORTED" &&
        (url.searchParams.has("_rsc") || ["/internal/admin/session", "/internal/admin/ready"].includes(url.pathname))) return;
    errors.push("network " + request.resourceType() + " " + url.pathname);
  });
  return page;
}

async function heading(page, name) {
  await page.getByRole("heading", {name, exact:true, level:1}).waitFor();
  // Wait for both client requests before switching the session or injecting a fault.
  if (name === "현장 운영") {
    await page.getByText("사용 중인 센터", {exact:true}).waitFor();
    await page.getByText("등록된 출발 시간이 없습니다.", {exact:true}).waitFor();
  }
  if (name === "대여소 관리") await page.getByText("조건에 맞는 대여소가 없습니다.", {exact:true}).waitFor();
}

async function signedOut(page) {
  await page.waitForURL(url => url.pathname === "/login");
  await page.getByLabel("관리자 ID").waitFor();
  assert.equal(await page.getByRole("button", {name:"로그아웃"}).count(), 0);
  assert.equal(await page.locator("[data-screen], [data-chart], #operations-menu").count(), 0);
}

async function loginAs(page, id) {
  await page.getByLabel("관리자 ID").fill(id);
  await page.getByLabel("비밀번호", {exact:true}).fill("Temp!123");
  await page.getByRole("button", {name:"로그인", exact:true}).click();
}

async function workspaceLogin(page, origin, id, role, path, title) {
  const before = mock.checks;
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url() === origin+"/internal/admin/login" && r.ok()),
    loginAs(page, id),
  ]);
  await page.waitForURL(url => url.pathname === path);
  await heading(page, title);
  assert.ok(mock.checks > before && mock.verified.has(role), "SSR must validate the specific role");
  const handle = (await page.context().cookies(origin)).find(isSession);
  assert.ok(handle?.httpOnly && response.status() === 200);
  const check = await internal(page.context(), origin, "session", {context:handle.name.slice("moduta-admin-s-".length)});
  assert.equal(check.status(), 200);
  const profile = await check.json();
  assert.equal(profile.roleCode, role);
  assert.equal(profile.sessionType, "NORMAL");
  return profile;
}

async function checkRoles(page, origin) {
  for (const [id, role, home, title] of [
    ["general", "TENANT_GENERAL", "/seoul", "현장 운영"],
    ["master", "CENTRAL_MASTER", "/national", "전국 운영 현황"],
    ["central", "CENTRAL_GENERAL", "/national", "전국 운영 현황"],
    ["account", "ACCOUNT_OPERATOR", "/platform", "업무 점검"],
    ["billing", "BILLING_OPERATOR", "/platform", "업무 점검"],
  ]) {
    const profile = await workspaceLogin(page, origin, id, role, home, title);
    assert.equal((await internal(page.context(), origin, "ready", profile)).status(), 403);
    const links = await page.locator("nav a").evaluateAll(nodes => nodes.map(n => n.getAttribute("href")));
    assert.ok(links.includes(home) && links.every(path => path === home || path.startsWith(home + "/")));
    if (home === "/platform") assert.deepEqual(links, [home]);
    if (home === "/seoul") assert.ok(!links.includes("/seoul/drivers"));
    for (const path of ["/national", "/seoul", "/platform", "/platform/uptime"]) {
      if (path === home || path.startsWith(home + "/")) continue;
      await page.goto(path);
      await page.waitForURL(url => url.pathname === home);
      await heading(page, title);
      assert.equal(await page.locator("[data-screen], [data-chart]").count(), 0);
    }
    if (home !== "/national") {
      const forbidden = home === "/seoul" ? "/seoul/drivers" : "/platform/uptime";
      const response = await page.goto(forbidden);
      assert.equal(response.status(), 404);
      assert.equal(await page.locator("[data-screen], [data-chart]").count(), 0);
      await page.goto(home);
      await heading(page, title);
    }
    await page.getByRole("button", {name:"로그아웃"}).click();
    await signedOut(page);
  }
}

async function checkScreen(page, uptime, preview) {
  const screenId = uptime ? "308:7486" : "308:7134";
  await heading(page, uptime ? "지자체별 운영시간" : "운영 개요");
  const screen = page.locator('[data-screen="' + screenId + '"]');
  await screen.waitFor();
  const regions = uptime ? ["일별 장애시간"] : ["현재 장애", "도시별 헬스체크"];
  for (const name of regions) await screen.locator('[aria-label="' + name + '"]').waitFor();
  if (!preview) {
    await screen.getByText(/연동 준비 중/).first().waitFor();
    assert.equal(await screen.locator("[data-chart]").count(), 0);
    assert.doesNotMatch(await screen.innerText(), /시연 데이터|INC-1207|42\.6 RPS|99\.79%/);
  } else if (uptime) {
    const chart = screen.locator('[data-chart="일별 장애시간"]');
    await chart.locator("svg").waitFor();
    assert.equal(await chart.locator("svg rect").count(), 14);
    assert.doesNotMatch(await chart.innerHTML(), /data-dark="true"|#51e0ad|#0b211b/i);
  } else {
    const incident = screen.locator('[aria-label="현재 장애"]');
    const health = screen.locator('[aria-label="도시별 헬스체크"]');
    await incident.getByText("서울 이용권 결제 승인 지연", {exact:true}).waitFor();
    await health.locator('svg[role="img"]').waitFor();
    const [left, right] = await Promise.all([incident.boundingBox(), health.boundingBox()]);
    assert.ok(left && right && left.x < right.x && Math.abs(left.y - right.y) < 3);
  }
}

async function checkPlatform(page, origin, preview) {
  await workspaceLogin(page, origin, "operator", "ROOT", "/platform", "운영 개요");
  await page.goto("/national");
  await page.waitForURL(url => url.pathname === "/platform");
  const menu = name => page.getByRole("navigation").getByRole("link", {name, exact:true}).click();
  await checkScreen(page, false, preview);
  await menu("운영시간");
  await page.waitForURL(url => url.pathname === "/platform/uptime");
  await checkScreen(page, true, preview);
  await page.goBack();
  await page.waitForURL(url => url.pathname === "/platform");
  await checkScreen(page, false, preview);
  for (const path of ["/platform", "/platform/uptime"]) {
    const uptime = path.endsWith("/uptime");
    await page.goto(path);
    assert.equal(new URL(page.url()).pathname, path);
    await checkScreen(page, uptime, preview);
    await page.reload();
    await checkScreen(page, uptime, preview);
    if (process.env.QA_DIR) await page.screenshot({
      path: process.env.QA_DIR + "/" + (preview ? "preview-" : "") + (uptime ? "uptime" : "platform") + ".png",
    });
  }
  await menu("운영 개요");
  await checkScreen(page, false, preview);
  await page.setViewportSize({width:390, height:844});
  const open = () => page.getByRole("button", {name:"메뉴 열기"}).click();
  await open();
  await menu("헬스체크");
  await page.waitForURL(url => url.pathname === "/platform/health");
  if (process.env.QA_DIR) await page.screenshot({path:process.env.QA_DIR+(preview?"/preview-mobile.png":"/mobile.png")});
  await open();
  await page.getByRole("button", {name:"로그아웃"}).click();
  await signedOut(page);
  assert.equal((await page.context().cookies()).filter(isSession).length, 0);
  await page.goBack();
  await signedOut(page);
  for (const path of ["/platform", "/platform/uptime"]) {
    await page.goto(path);
    await signedOut(page);
  }
  console.log(preview ? "PASS ROOT / local preview / cards and chart" : "PASS ROOT / unavailable monitoring / no fixture data");
}

async function run() {
  const gatewayPort = await listen(gateway);
  const { cpSync } = require("node:fs");
  cpSync("public",".next/standalone/public",{recursive:true});
  cpSync(".next/static",".next/standalone/.next/static",{recursive:true});
  const servers = [];
  const proxy = shared ? await redisProxy(testRedis, listen) : null;
  let browser, page;
  try {
    const origin = await startServer(gatewayPort, servers, proxy?.url ?? "");
    const peer = shared ? await startServer(gatewayPort, servers, proxy.url, true) : undefined;
    browser = await chromium.launch({channel:"chrome",headless:true});
    const context = await browser.newContext({ baseURL:origin, viewport:{width:1440,height:900} });
    const errors = [];
    page = await watchPage(context, errors);
    const wait = path => page.waitForURL(url=>url.pathname===path);
    const click = name => page.getByRole("button",{name,exact:true}).click();
    const login = id => loginAs(page, id);
    const shot = name => process.env.QA_DIR && page.screenshot({path:process.env.QA_DIR+"/"+name+".png"});
    for (const path of ["/seoul/stations", "/platform", "/platform/uptime"]) {
      await page.goto(path);
      await signedOut(page);
    }
    await shot("login");
    await login("sd.operator");
    await page.getByRole("alert").filter({hasText:"비밀번호"}).waitFor();
    assert.equal((await page.request.post("/internal/admin/login",{data:{loginId:"master",password:"Temp!123"}})).status(),403);
    assert.equal(calls.length,1);
    const [firstProbe] = await Promise.all([
      readyResponse(page, origin),
      login("pending"),
    ]);
    await expectPending(firstProbe);
    const pendingLogin = await readProfile(page, origin, firstProbe);
    assert.equal(pendingLogin.sessionType, "READY_CHECK_PENDING");
    await wait("/ready");
    for (const path of ["/first-password", "/seoul"]) {
      const [response] = await Promise.all([readyResponse(page, origin), page.goto(path)]);
      await expectPending(response);
      await wait("/ready");
    }
    await page.getByRole("heading",{name:"지자체 준비 확인 중"}).waitFor();
    assert.equal(await page.locator('input[type="password"]').count(),0);
    assert.equal(mock.checks, 0, "ready accounts only use TNT-02");
    await logoutWhilePending(browser, page, origin, pendingLogin, click, wait);
    await login("first");
    await wait("/first-password");
    await page.goto("/national");
    await wait("/first-password");
    assert.ok(mock.checks > 0);
    mock.validFirst = true;
    await page.reload();
    await heading(page, "최초 비밀번호 변경");
    await shot("password");
    await page.locator("#current-password").fill("Temp!123");
    await page.locator("#new-password").fill("Another!123");
    await page.locator("#confirm-password").fill("Different!1");
    await click("비밀번호 변경");
    await page.getByText("새 비밀번호가 일치하지 않습니다.").waitFor();
    assert.ok(!calls.some(([,path])=>path==="/api/me/account/password"));
    await page.locator("#confirm-password").fill("Another!123");
    await changeAndWait(page, origin, click, wait);
    await heading(page, "현장 운영");
    await page.reload();
    await heading(page, "현장 운영");
    await shot("local");
    assert.ok((await page.context().cookies()).some(c=>isSession(c) && c.httpOnly && c.sameSite==="Strict"));
    assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
    assert.doesNotMatch(await page.content(),/access-credential|refresh-credential/);
    await page.getByRole("navigation").getByRole("link", {name:"기사 계정"}).waitFor();
    await page.goto("/national/accounts");
    await wait("/seoul");
    await heading(page, "현장 운영");
    await click("로그아웃");
    await wait("/login");
    await signedOut(page);
    await checkRotation(browser, origin, peer, errors);
    await checkRoles(page, origin);
    await checkPlatform(page, origin, false);
    await context.close();
    const previewOrigin = peer ?? await startServer(gatewayPort, servers, "", true);
    const preview = await browser.newContext({ baseURL:previewOrigin, viewport:{width:1440,height:900} });
    page = await watchPage(preview, errors);
    await page.goto("/platform/uptime");
    await signedOut(page);
    await checkPlatform(page, previewOrigin, true);
    await preview.close();
    promoteAfter = undefined;
    const allowed = new Set([
      "POST /api/account/logins/admin", "POST /api/account/logouts", "POST /api/account/token-refreshes",
      "PUT /api/me/account/password", "GET " + tenantDetail, "GET " + currentPath,
    ]);
    await checkSessions({ browser, origin, peer, proxy, mock, internal, rendezvous, watchPage, errors, heading, signedOut });
    const checks = { browser, origin, peer, errors, watchPage, heading, workspaceLogin };
    await checkBusiness(checks);
    await checkAssets(checks);
    await checkStations(checks);
    await checkField(checks);
    await checkCenters(checks);
    await checkReports(checks);
    await checkRegion(checks);
    assert.ok(calls.every(([method,path]) => allowed.has(method + " " + path)));
    assert.equal(refresh, 1);
    assert.deepEqual(errors, []);
    console.log("PASS Chrome / mock Gateway / seven roles / no unexpected console or network errors");
  } catch (e) {
    console.error("Browser check failed at", page && new URL(page.url()).pathname);
    throw e;
  } finally {
    try { await browser?.close(); }
    finally {
      for (const server of servers) server.kill();
      proxy?.close();
    }
  }
}
run().catch(e=>{ console.error(e); process.exitCode=1; }).finally(()=>gateway.close());
