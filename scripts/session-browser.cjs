/* eslint-disable @typescript-eslint/no-require-imports */
// Loaded only by the standalone Chrome smoke test. All upstream HTTP traffic
// goes to the loopback stub. The browser never sees the Gateway credentials.
const assert = require("node:assert/strict");
const net = require("node:net");
const { setTimeout: sleep } = require("node:timers/promises");

const currentPath = "/api/me/gateway/sessions/current";
const isSession = item => /^moduta-admin-s-[a-f0-9]{32}$/.test(item.name);
const roles = {
  master:"CENTRAL_MASTER", central:"CENTRAL_GENERAL", operator:"ROOT",
  general:"TENANT_GENERAL", account:"ACCOUNT_OPERATOR", billing:"BILLING_OPERATOR",
};
const identities = { ...roles, town:"TENANT_MASTER", peer:"TENANT_MASTER", other:"TENANT_GENERAL", citizen:"CITIZEN", driver:"DRIVER" };

// Distinct credentials let the stub end one login without affecting another.
function sessionGateway() {
  const issued = new Map();
  const verified = new Set();
  const state = { verified, checks:0, refreshes:0, logouts:0, mode:"valid" };
  let serial = 0;
  function endSessions(name) {
    for (const entry of issued.values()) if (entry.name === name) entry.ended = true;
  }
  function issue(session, name) {
    const role = identities[name];
    endSessions(name);
    const data = { ...session(false, role), accessToken:"mock-access-" + ++serial, refreshToken:"mock-refresh-" + serial };
    if (name === "other") data.tenantId = "008";
    issued.set("Bearer " + data.accessToken, {name, data});
    return data;
  }
  async function handle(req, res, body, send, session) {
    if (req.url === "/api/account/logins/admin" && Object.hasOwn(identities, body.loginId)) {
      send({data:issue(session, body.loginId)});
      return true;
    }
    if (req.url === "/api/account/logouts") {
      state.logouts++;
      if (state.mode === "unconfirmed") {
        send({data:{result:"NOT_CURRENT"}});
        return true;
      }
    }
    if (req.url === "/api/account/token-refreshes" && body.refreshToken?.startsWith("mock-refresh-")) {
      state.refreshes++;
      if (state.mode === "lost-refresh") {
        res.destroy();
        return true;
      }
      const entry = [...issued.values()].find(e => e.data.refreshToken === body.refreshToken);
      assert.ok(entry && !entry.ended);
      send({data:issue(session, entry.name)});
      return true;
    }
    if (req.url !== currentPath) return false;
    assert.equal(req.method, "GET");
    assert.equal(req.headers.cookie, undefined);
    assert.equal(req.headers["x-tenant-id"], undefined);
    assert.equal(body, "");
    const bearer = req.headers.authorization;
    const entry = issued.get(bearer);
    const first = bearer === "Bearer first-credential";
    assert.ok(entry || first || bearer === "Bearer access-credential" || bearer === "Bearer rotated");
    const role = entry?.data.roleCode ?? "TENANT_MASTER";
    state.checks++;
    verified.add(role);
    if (entry?.ended) send({code:"GWY_SESSION_ENDED"}, 401);
    else if (first && !state.validFirst) send({code:"GWY_PASSWORD_CHANGE_REQUIRED"}, 403);
    else if (state.mode === "broken-json") res.writeHead(200, {"cache-control":"no-store"}).end("{");
    else if (state.mode === "disconnect") res.destroy();
    else if (state.mode === "timeout") { /* Let the client's real timeout fire. */ }
    else if (typeof state.mode === "object") send(state.mode.body, state.mode.status);
    else if (state.mode === "lost-refresh") send({code:"GWY_TOKEN_EXPIRED"}, 401);
    else if (state.race && bearer === state.race.original) {
      state.race.expired++;
      await sleep(100);
      if (!await state.race.arrive()) send({code:"TEST_MISSING_CONCURRENT_REQUEST"}, 503);
      else send({code:"GWY_TOKEN_EXPIRED"}, 401);
    } else {
      if (state.race) state.race.retried++;
      send({data:{isValid:true}});
    }
    return true;
  }
  return Object.assign(state, {handle, endSessions, actor:req => issued.get(req.headers.authorization), issueForRace:() => "Bearer mock-access-" + serial});
}

// Intercept only this test's loopback Redis transport. The proxy neither logs
// nor interprets credentials. Existing sockets can stall while new ones work.
async function redisProxy(url, listen) {
  const target = new URL(url);
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.protocol, "redis:");
  const upstreamPort = Number(target.port || 6379);
  const peers = new Set();
  let offline = false;
  const server = net.createServer(front => {
    if (offline) return front.destroy();
    const back = net.connect(upstreamPort, "127.0.0.1");
    peers.add(front);
    const end = () => {
      peers.delete(front);
      front.destroy();
      back.destroy();
    };
    for (const side of [front, back]) {
      side.on("error", end);
      side.on("close", end);
    }
    front.pipe(back).pipe(front);
  });
  target.port = String(await listen(server));
  return {
    url:target.toString(),
    stall() {
      assert.ok(peers.size);
      for (const socket of peers) socket.pause();
    },
    disconnect() {
      offline = true;
      for (const socket of peers) socket.destroy();
    },
    restore() { offline = false; },
    close() {
      for (const socket of peers) socket.destroy();
      server.close();
    },
  };
}

async function signIn(context, origin, loginId) {
  const response = await context.request.post(origin + "/internal/admin/login", {
    headers:{Origin:origin, "X-Admin-Web":"1"}, data:{loginId, password:"Temp!123"},
  });
  if (loginId === "driver" || loginId === "citizen") {
    assert.equal(response.status(), 403);
    assert.ok(!(await context.cookies()).some(isSession));
    return;
  }
  assert.equal(response.status(), 200);
  const profile = await response.json();
  assert.equal(profile.roleCode, identities[loginId] ?? "TENANT_MASTER");
  assert.ok(!("accessToken" in profile || "refreshToken" in profile));
  return profile;
}

async function checkAPI({browser, origin, peer, mock, internal, rendezvous}) {
  const context = await browser.newContext();
  try {
    for (const id of ["citizen", "driver"]) await signIn(context, origin, id);
    const profile = await signIn(context, origin, "town");
    const verify = (server = origin) => internal(context, server, "session", profile);
    const original = (await context.cookies(origin)).find(isSession);
    assert.ok(original?.httpOnly);
    const count = mock.refreshes;
    for (const mode of [
      {status:503, body:{code:"GWY_SESSION_CHECK_UNAVAILABLE"}}, {status:404, body:{}},
      {status:502, body:{}}, "broken-json", "disconnect", "timeout", {status:200, body:{}},
      {status:200, body:{data:{}}}, {status:200, body:{data:null}},
      ...[true, false, null, "true", 1].map(valid => ({status:200, body:{data:{valid}}})),
      {status:201, body:{data:{valid:true}}},
      ...[false, null, "true", 1, [], {}].map(isValid => ({status:200, body:{data:{isValid}}})),
      {status:201, body:{data:{isValid:true}}},
    ]) {
      mock.mode = mode;
      const denied = await verify();
      const status = mode === "timeout" ? 504 : mode.status >= 400 ? mode.status : 502;
      assert.match(denied.headers()["cache-control"], /no-store/);
      assert.equal(denied.status(), status, "status for " + JSON.stringify(mode));
      const failure = await denied.json();
      assert.ok(!("roleCode" in failure));
      if (mode === "broken-json" || mode.status < 400) assert.equal(failure.code, "ADMIN_RESPONSE");
    }
    mock.mode = "valid";
    const ok = await verify();
    assert.equal(ok.status(), 200);
    assert.match(ok.headers()["cache-control"], /no-store/);
    assert.deepEqual(await ok.json(), profile);
    assert.ok((await context.cookies(origin)).some(item => item.value === original.value));
    assert.equal(mock.refreshes, count);
    const before = mock.checks;
    mock.race = { original:mock.issueForRace(), expired:0, retried:0, arrive:rendezvous(peer ? 2 : 1) };
    const results = await Promise.all([verify(), verify(peer ?? origin)]);
    for (const result of results) {
      assert.equal(result.status(), 200);
      assert.deepEqual(await result.json(), profile);
    }
    assert.equal(mock.refreshes, count + 1);
    assert.equal(mock.race.expired, peer ? 2 : 1);
    assert.equal(mock.race.retried, mock.race.expired);
    assert.equal(mock.checks - before, mock.race.expired + mock.race.retried);
    mock.race = undefined;
    mock.mode = "lost-refresh";
    assert.equal((await verify()).status(), 401);
    assert.equal((await verify(peer ?? origin)).status(), 401);
    assert.equal(mock.refreshes, count + 2);
    mock.mode = {status:403, body:{code:"GWY_READY_CHECK_PENDING"}};
    const readyUser = await signIn(context, origin, "town");
    const restricted = await internal(context, origin, "session", readyUser);
    assert.equal(restricted.status(), 200);
    assert.equal((await restricted.json()).sessionType, "READY_CHECK_PENDING");
    const whileWaiting = mock.checks;
    const again = await internal(context, peer ?? origin, "session", readyUser);
    assert.equal((await again.json()).sessionType, "READY_CHECK_PENDING");
    assert.equal(mock.checks, whileWaiting);
    console.log("PASS Gateway session contract / single rotation / lost refresh not replayed");

    // Account suspension and logout elsewhere both surface as GWY_SESSION_ENDED.
    mock.mode = "valid";
    for (const [reason, name] of [["account suspension", "account"], ["remote logout", "billing"]]) {
      const user = await signIn(context, origin, name);
      const check = () => internal(context, origin, "session", user);
      assert.equal((await check()).status(), 200);
      mock.endSessions(name);
      const ended = await check();
      assert.equal(ended.status(), 401, reason);
      assert.equal((await ended.json()).code, "GWY_SESSION_ENDED");
      assert.match(ended.headers()["cache-control"], /no-store/);
      assert.ok(!(await context.cookies()).some(isSession));
      assert.equal(mock.refreshes, count + 2);
    }
    console.log("PASS account suspension / remote logout remove the ended session without refresh");
  } finally {
    mock.mode = "valid";
    mock.race = undefined;
    await context.close();
  }
}

const unavailable = { status:503, body:{code:"GWY_SESSION_CHECK_UNAVAILABLE"} };
const unavailableTitle = "로그인 상태를 확인할 수 없습니다";
const sessionPath = "/internal/admin/session";
const retry = page => page.getByRole("button", { name:"다시 확인", exact:true }).click();
const isSessionResponse = r => new URL(r.url()).pathname === sessionPath && r.request().method() === "POST";
const pass = (result, expected) => assert.equal(result.status(), expected);

async function expectBlock(page, response, title = unavailableTitle) {
  if (response) {
    assert.ok(response.status() < 500 || response.status() === 503);
    const html = await response.text();
    assert.ok(!/id="operations-menu"|mock-access-|mock-refresh-|Redis connection|ECONNREFUSED/.test(html));
  }
  await page.getByRole("heading", { name:title }).waitFor();
  await page.getByRole("link", { name:"로그인 화면으로 이동" }).waitFor();
  const content = await page.locator("body").innerText();
  assert.doesNotMatch(content, /Application error|Stack Trace|Redis|127\.0\.0\.1|ECONN|전국 운영 현황|현장 운영|운영 개요/);
  assert.equal(await page.locator("#operations-menu:visible,[data-screen]:visible").count(), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

async function checkReturn({ browser, origin, mock, watchPage, errors, heading, signedOut }) {
  const context = await browser.newContext({baseURL:origin});
  const page = await watchPage(context, errors, (path,status) => path === sessionPath && [401,503].includes(status));
  const profile = await signIn(context, origin, "operator");
  const count = mock.refreshes;
  try {
    // Drive browser timers without changing the Next.js or Gateway clock.
    await page.clock.install();
    let requests = 0;
    page.on("request", r => { if (new URL(r.url()).pathname === sessionPath) requests++; });
    for (const navigate of [() => page.goto("/platform"), () => page.reload()]) {
      const before = mock.checks;
      await navigate();
      await heading(page, "운영 개요");
      assert.ok(mock.checks > before);
    }
    await page.waitForLoadState("networkidle");
    assert.equal(requests, 0);
    const tick = page.waitForResponse(isSessionResponse);
    await page.clock.fastForward(60000);
    pass(await tick, 200);
    assert.equal(requests, 1);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", {configurable:true, value:true});
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.clock.fastForward(125000);
    assert.equal(requests, 1);
    const visible = page.waitForResponse(isSessionResponse);
    await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    pass(await visible, 200);
    await heading(page, "운영 개요");
    const restored = page.waitForResponse(isSessionResponse);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted:true})));
    pass(await restored, 200);
    await heading(page, "운영 개요");
    assert.equal(requests, 3);
    const current = await (await restored).json();
    assert.equal(current.expiresAt, profile.expiresAt);
    assert.ok(current.context === profile.context);
    console.log("PASS active 60s / hidden 125s / visibility and persisted pageshow events / unchanged absolute expiry");

    mock.mode = unavailable;
    const interrupted = page.waitForResponse(isSessionResponse);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    pass(await interrupted, 503);
    await expectBlock(page);
    mock.mode = "valid";
    const checked = page.waitForResponse(isSessionResponse);
    await retry(page);
    pass(await checked, 200);
    await heading(page, "운영 개요");

    // A second, independent browser login supersedes this identity only.
    const device = await browser.newContext();
    try { await signIn(device, origin, "operator"); }
    finally { await device.close(); }
    const ended = page.waitForResponse(isSessionResponse);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    pass(await ended, 401);
    await signedOut(page);
    await page.getByText(/다른 기기에서 로그인했거나 세션이 종료/).waitFor();
    assert.ok(!(await context.cookies()).some(isSession));
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    assert.equal(mock.refreshes, count);
    console.log("PASS retry after Gateway interruption / second device ends first session / no refresh");
  } finally {
    mock.mode = "valid";
    await context.close();
  }
}

async function checkSSR({ browser, origin, mock, watchPage, errors, heading, signedOut }) {
  const context = await browser.newContext({baseURL:origin});
  const page = await watchPage(context, errors);
  const count = mock.refreshes;
  try {
    const user = await signIn(context, origin, "general");
    assert.equal(user.tenantId, "007");
    for (const mode of [
      unavailable, {status:404,body:{}}, {status:403,body:{code:"GWY_FORBIDDEN"}},
      {status:200,body:{data:{valid:true}}}, {status:200,body:{data:{isValid:false}}},
    ]) {
      mock.mode = mode;
      await expectBlock(page, await page.goto("/seoul"), mode.status === 403 ? "접근 권한이 없습니다" : unavailableTitle);
      mock.mode = "valid";
      await retry(page);
      await heading(page, "현장 운영");
    }
    mock.mode = {status:401, body:{code:"GWY_AUTH_REQUIRED"}};
    await page.goto("/seoul/stations");
    await signedOut(page);
    await page.getByText(/로그인 인증을 확인할 수 없습니다/).waitFor();
    assert.ok(!(await context.cookies()).some(isSession));
    mock.mode = "valid";
    await signIn(context, origin, "account");
    mock.mode = {status:401, body:{code:"GWY_SESSION_ENDED"}};
    await page.goto("/platform");
    await signedOut(page);
    await page.getByText(/다른 기기에서 로그인했거나 세션이 종료/).waitFor();
    assert.ok(!(await context.cookies()).some(isSession));
    assert.equal(mock.refreshes, count);
    console.log("PASS SSR denies legacy valid, isValid=false, 503, 404, forbidden and terminated sessions without rendering a protected screen");
  } finally {
    mock.mode = "valid";
    await context.close();
  }
}

const logoutPath = "/internal/admin/logout";
const logoutButton = page => page.getByRole("button", {name:"로그아웃", exact:true});

async function confirmedLogout(page, origin, response) {
  pass(response, 200);
  await page.waitForURL(origin + "/login");
  await page.getByLabel("관리자 ID").waitFor();
  assert.equal(await page.getByRole("main").getByRole("alert").count(), 0);
  assert.equal(await page.locator("#operations-menu").count(), 0);
  assert.ok(!(await page.context().cookies()).some(c => c.name.startsWith("moduta-admin")));
}

// Without response headers the original cookie survives. With an actual
// Redis outage the BFF swaps it for a recovery ticket before we lose the body.
async function checkInterruptedLogout({ page, origin, mock, heading, proxy }) {
  const context = page.context();
  const profile = await signIn(context, origin, "master");
  await page.goto("/national");
  await heading(page, "전국 운영 현황");
  const handle = (await context.cookies()).find(isSession);
  assert.ok(handle?.httpOnly);
  const url = origin + logoutPath;
  const before = mock.logouts;
  const ticketName = "moduta-admin-logout-" + profile.context;
  let issuedTicket = false;
  await page.route(url, async route => {
    if (!proxy) return route.fulfill({status:502, contentType:"application/json", body:"{"});
    const response = await route.fetch({
      headers:{...route.request().headers(), origin, "accept-encoding":"identity"}, maxRedirects:0,
    });
    const body = await response.body();
    issuedTicket = response.status() === 503 && (await response.json()).code === "ADMIN_LOGOUT_PENDING" &&
      response.headersArray().some(h => h.name.toLowerCase() === "set-cookie" && h.value.startsWith(ticketName + "="));
    // Preserve status, Set-Cookie headers and byte length. Truncate just the JSON.
    await route.fulfill({response, body:"{".padEnd(body.length)});
  }, {times:1});
  proxy?.disconnect();
  const [lost] = await Promise.all([page.waitForResponse(url, {timeout:12000}), logoutButton(page).click()]);
  pass(lost, proxy ? 503 : 502);
  const initial = lost.request().postDataJSON();
  const remaining = Number(lost.request().headers()["x-admin-logout-remaining-ms"]);
  assert.ok(remaining > 0 && remaining <= 60_000);
  assert.ok(Object.keys(initial).sort().join(",") === "context,logoutUntil" && initial.context === profile.context);
  assert.ok(Number.isSafeInteger(initial.logoutUntil) && initial.logoutUntil > Date.now() &&
    initial.logoutUntil <= Math.min(profile.expiresAt, Date.now() + 60_000));
  await page.waitForURL(u => u.pathname === "/login" && u.search === "?notice=logout-network" &&
    u.hash === "#" + profile.context + "." + initial.logoutUntil);
  await page.getByText(/로그아웃 응답을 받지 못했습니다/).waitFor();
  await page.getByText(/최대 60초/).waitFor();
  assert.equal(await page.locator("#operations-menu").count(), 0);
  const cookies = await context.cookies();
  if (proxy) {
    assert.ok(issuedTicket && !cookies.some(isSession));
    assert.ok(cookies.some(c => c.name === ticketName && c.httpOnly && c.path === logoutPath));
    proxy.restore();
  } else {
    assert.ok(cookies.some(c => c.name === handle.name && c.value === handle.value));
    assert.ok(!cookies.some(c => c.name === ticketName));
  }
  assert.equal(mock.logouts, before);
  const [resumed] = await Promise.all([
    page.waitForResponse(url), page.getByRole("button", {name:"로그아웃 다시 시도", exact:true}).click(),
  ]);
  const retried = resumed.request().postDataJSON();
  const retryRemaining = Number(resumed.request().headers()["x-admin-logout-remaining-ms"]);
  assert.ok(retryRemaining > 0 && retryRemaining < remaining);
  assert.ok(Object.keys(retried).length === 2 && retried.context === initial.context && retried.logoutUntil === initial.logoutUntil);
  await confirmedLogout(page, origin, resumed);
  assert.equal(mock.logouts, before + 1);
  console.log(proxy ? "PASS damaged 503 body / recovery cookie retained / manual logout"
    : "PASS interrupted logout / original cookie and deadline / manual logout");
}

async function checkLogout({ browser, origin, mock, watchPage, errors, heading, signedOut }) {
  const context = await browser.newContext({ baseURL:origin });
  const page = await watchPage(context, errors, (path,status) => path === "/internal/admin/logout" && status === 502);
  const second = await watchPage(context, errors);
  try {
    await signIn(context, origin, "master");
    for (const tab of [page, second]) {
      await tab.goto("/national");
      await heading(tab, "전국 운영 현황");
    }
    mock.mode = "unconfirmed";
    await page.getByRole("button",{name:"로그아웃"}).click();
    await signedOut(page);
    assert.equal(new URL(page.url()).search, "?notice=unconfirmed");
    assert.equal(await page.getByRole("main").getByRole("alert").innerText(),
      "서버 로그아웃을 확인할 수 없습니다. 로그인 상태를 다시 확인해 주세요.");
    assert.doesNotMatch(await page.locator("body").innerText(), /로그아웃했습니다|로그아웃 완료/);
    assert.ok(!(await context.cookies()).some(isSession));
    await signedOut(second);
    console.log("PASS other tab signed out / Account NOT_CURRENT not presented as confirmed");
    mock.mode = "valid";
    await checkInterruptedLogout({page, origin, mock, heading});

    await signIn(context, origin, "operator");
    await page.setViewportSize({width:390, height:844});
    await page.goto("/platform");
    await heading(page, "운영 개요");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const openMenu = () => page.getByRole("button", {name:"메뉴 열기"}).click();
    await openMenu();
    await page.getByRole("navigation").getByRole("link", {name:"운영시간", exact:true}).click();
    await page.waitForURL(origin + "/platform/uptime");
    await heading(page, "지자체별 운영시간");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await openMenu();
    const [completed] = await Promise.all([page.waitForResponse(origin + logoutPath), logoutButton(page).click()]);
    await confirmedLogout(page, origin, completed);
    console.log("PASS mobile platform overview and uptime / confirmed logout and cookie removal");
  } finally {
    mock.mode = "valid";
    await context.close();
  }
}

async function checkRedisUI({ browser, origin, peer, proxy, mock, internal, watchPage, errors, heading }) {
  const pages = [
    ["first", "/first-password", "최초 비밀번호 변경"],
    ["pending", "/ready", "지자체 준비 확인 중"],
    ["general", "/seoul", "현장 운영"],
    ["general", "/seoul/stations", "대여소 관리"],
    ["master", "/national", "전국 운영 현황"],
    ["master", "/national/accounts", "대표·담당자 계정"],
    ["operator", "/platform", "운영 개요"],
    ["operator", "/platform/uptime", "지자체별 운영시간"],
  ];
  const count = mock.refreshes;
  for (const [loginId, path, title] of pages) {
    const context = await browser.newContext({baseURL:origin});
    try {
      const page = await watchPage(context, errors);
      if (path.includes("/", 1)) await page.setViewportSize({width:390,height:844});
      await signIn(context, origin, loginId);
      const original = (await context.cookies()).find(isSession);
      proxy.disconnect();
      await expectBlock(page, await page.goto(path));
      proxy.restore();
      await retry(page);
      await heading(page, title);
      if (path === "/national/accounts") await page.getByRole("button", {name:"central.staff"}).waitFor();
      assert.ok((await context.cookies()).some(c => c.value === original.value));
    } finally {
      proxy.restore();
      await context.close();
    }
  }
  const context = await browser.newContext({baseURL:origin});
  try {
    const page = await watchPage(context, errors, (path, status) =>
      ["/internal/admin/login","/internal/admin/logout"].includes(path) && status === 503);
    proxy.disconnect();
    await page.goto("/login");
    await page.getByLabel("관리자 ID").fill("general");
    await page.getByLabel("비밀번호",{exact:true}).fill("Temp!123");
    const [blocked] = await Promise.all([
      page.waitForResponse("**/internal/admin/login"),
      page.getByRole("button",{name:"로그인",exact:true}).click(),
    ]);
    pass(blocked, 503);
    await page.getByRole("alert").filter({hasText:"잠시 후 다시 시도"}).waitFor();
    assert.ok(!(await context.cookies()).some(isSession));
    proxy.restore();

    const previous = await signIn(context, origin, "general");
    const next = await signIn(context, peer, "other");
    assert.notEqual(previous.tenantId, next.tenantId);
    const before = mock.logouts;
    proxy.disconnect();
    const stale = await internal(context, origin, "logout", previous);
    pass(stale, 409);
    assert.ok(!(await context.cookies()).some(c => c.name.startsWith("moduta-admin-logout-")));
    proxy.restore();
    pass(await internal(context, peer, "session", next), 200);
    assert.equal(mock.logouts, before);

    const start = Date.now();
    proxy.stall();
    const verify = () => internal(context, peer, "session", next);
    pass(await verify(), 503);
    let result;
    do {
      await sleep(300);
      result = await verify();
    } while (result.status() === 503 && Date.now() - start < 12000);
    pass(result, 200);
    assert.equal((await result.json()).tenantId, "008");
    console.log("PASS stalled Redis connection replaced after", Date.now() - start, "ms");

    await page.goto("/seoul");
    await heading(page, "현장 운영");
    proxy.disconnect();
    await page.getByRole("button", {name:"로그아웃"}).click();
    await page.waitForURL(url => url.pathname === "/login" && url.search === "?notice=retry-logout" && url.hash === "#" + next.context);
    await page.getByLabel("관리자 ID").waitFor();
    assert.equal(await page.getByRole("button", {name:"로그아웃",exact:true}).count(), 0);
    assert.equal(await page.locator("#operations-menu").count(), 0);
    await page.getByText(/로그아웃을 다시 시도해 주세요/).waitFor();
    const cookies = await context.cookies();
    assert.ok(!cookies.some(isSession));
    assert.ok(cookies.some(c => c.name === "moduta-admin-logout-" + next.context && c.path === "/internal/admin/logout" && c.httpOnly));
    proxy.restore();
    await page.getByRole("button", {name:"로그아웃 다시 시도"}).click();
    await page.waitForURL(url => url.pathname === "/login" && !url.search);
    assert.ok(!(await context.cookies()).some(c => c.name.startsWith("moduta-admin")));
    assert.equal(mock.logouts, before + 1);
    pass(await internal(context, peer, "session", next), 401);
    assert.equal(mock.refreshes, count);
    console.log("PASS Redis disconnect / desktop and mobile SSR retry / stale logout isolated / recovered logout");
    await checkInterruptedLogout({page, origin, mock, heading, proxy});
    assert.equal(mock.refreshes, count);
  } finally {
    proxy.restore();
    await context.close();
  }
}

async function checkSessions(options) {
  assert.deepEqual([...options.mock.verified].sort(), [...Object.values(roles),"TENANT_MASTER"].sort());
  await checkAPI(options);
  await checkReturn(options);
  await checkSSR(options);
  await checkLogout(options);
  if (options.peer) await checkRedisUI(options);
}

module.exports = { sessionGateway, currentPath, redisProxy, isSession, checkSessions };
