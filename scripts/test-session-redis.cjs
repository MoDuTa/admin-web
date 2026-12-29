/* eslint-disable @typescript-eslint/no-require-imports */
// Run only through check-session-redis.sh. Control traffic is not application traffic.
if (process.env.ISOLATED_REDIS_TEST !== "yes") throw Error("Use scripts/check-session-redis.sh");
const { fork } = require("node:child_process");
const { createHash, randomBytes } = require("node:crypto");
const { once } = require("node:events");
const net = require("node:net");
const { setTimeout: delay } = require("node:timers/promises");
const { X509Certificate } = require("node:crypto");
const tls = require("node:tls");
const Redis = require("ioredis");
const user = "fixture";
const secret = "isolated-test-only";
process.env = {
  ISOLATED_REDIS_TEST: "yes", ADMIN_WEB_LOCAL_MODE: "true",
  ADMIN_WEB_ORIGIN: "http://127.0.0.1:3000", MODUTA_GATEWAY_URL: "http://127.0.0.1:8080",
  ADMIN_SESSION_REDIS_URL: "redis://" + user + ":" + secret + "@127.0.0.1:6379/0",
  ADMIN_SESSION_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
};
require("./tests/load.cjs");
const { login, authorized, logout, change, localProfile: current, refreshLockMs } = require("../src/lib/admin/session.ts");
const { remove, snapshot, replace, publishChange, staffSlot } = require("../src/lib/admin/session-store.ts");
const { runWithReceipt, staffRecovery } = require("../src/lib/admin/staff-recovery.ts");
const { requestId } = require("../src/lib/admin/client.ts");
const { ApiError } = require("../src/lib/admin/gateway.ts");
const { sessionContext } = require("../src/lib/admin/session-cookie.ts");
let control, authCalls = 0, beforeEval;
const names = new Set();
const send = Redis.prototype.sendCommand;
Redis.prototype.sendCommand = function(command, ...rest) {
  if (this !== control) {
    names.add(command.name.toUpperCase());
    if (command.name.toUpperCase() === "AUTH") authCalls++;
    if (command.name.toUpperCase() === "EVAL") beforeEval?.(Number(command.args[1]));
  }
  return send.call(this, command, ...rest);
};
const ensure = (ok, step) => { if (!ok) throw Error("test: " + step); };
const key = id => "admin-web:session:" + createHash("sha256").update(id).digest("hex");
const check = (s) => authorized(s.id, s.profile.context, { method:"GET", path:"/admin/tenant/tenants/002" });
const expectError = async (promise, status, code) => {
  const outcome = await promise.then(() => ({ status:200 }), e => e);
  ensure(outcome.status === status, "expected " + status + " got " + outcome.status);
  if (code) ensure(outcome.code === code, "expected " + code);
};
let expires, refreshCalls = 0, loginCalls = 0, logoutCalls = 0, passwordCalls = 0;
let onRefresh, onPassword, lastLogout, lastLogoutAt;
const signIn = async (duration = 120000, loginId = "tester", previous = "") => {
  expires = Date.now() + duration;
  return login(previous, { loginId, password: "fixture" });
};
const changePassword = s => change(s.id, {
  context:s.profile.context, currentPassword:"Temp!123", newPassword:"Next!1234",
});
function tokens(version, until = expires) {
  return { roleCode:"TENANT_MASTER", tenantId:"002", sessionType:"NORMAL",
    isChangeRequired:false, isReadyPending:false, accessToken:"fixture-access-" + version,
    refreshToken:"fixture-refresh-" + version, accessExpiresAt:new Date(until).toISOString(),
    sessionAbsoluteExpiresAt:new Date(until).toISOString() };
}
global.fetch = async (url, options) => {
  if (url.endsWith("/logins/admin")) {
    loginCalls++;
    const {loginId} = JSON.parse(options.body);
    const data = tokens(loginId === "newer" ? 4 : 1);
    if (loginId === "restricted")
      Object.assign(data, {sessionType:"FIRST_CHANGE_RESTRICTED", isChangeRequired:true});
    return Response.json({ data });
  }
  if (url.endsWith("/password")) {
    passwordCalls++;
    const session = tokens(3, Date.now() + 120000);
    await onPassword?.();
    return Response.json({data:{result:"CHANGED", session}});
  }
  if (url.endsWith("/logouts")) {
    logoutCalls++;
    lastLogoutAt = Date.now();
    lastLogout = JSON.parse(options.body).accessToken;
    return Response.json({ data:{ result:"ENDED" } });
  }
  if (url.endsWith("/token-refreshes")) {
    refreshCalls++;
    await onRefresh();
    return Response.json({ data:tokens(2) });
  }
  if (options.headers.get("Authorization") === "Bearer " + tokens(2).accessToken)
    return Response.json({data:{tenantId:"002"}});
  return Response.json({ code:"GWY_TOKEN_EXPIRED" }, { status:401 });
};
async function worker() {
  const [session] = await once(process, "message");
  expires = session.profile.expiresAt;
  if (process.argv[2] === "staff") {
    await issueStaff(session, async () => {
      process.send({claimed:true, names:[...names]});
      await once(process, "message");
      return {httpStatus:200,data:{accountId:requestId(),loginId:"fixture-staff",result:"ALREADY_ISSUED"}};
    });
    await staffRecovery(session.id,session.profile,{group:"adminStaff",confirm:session.issueRequestId});
    process.send({status:200, refreshCalls, names:[...names]}, () => process.exit(0));
    return;
  }
  if (process.argv[2] === "logout") {
    // Stop after the intent or ownership claim is durable, before ACC-12.
    const evaluate = Redis.prototype.eval;
    Redis.prototype.eval = async function(...args) {
      const result = await evaluate.apply(this, args);
      if (result === 1) {
        process.send({claimed:true, names:[...names]});
        await once(process, "message");
      }
      return result;
    };
    await logout(session.id, session.profile.context);
    throw Error("test: worker completed before being stopped");
  }
  onRefresh = async () => {
    process.send({claimed:true});
    await once(process, "message");
  };
  const status = await check(session).then(() => 200, e => e.status);
  process.send({status, refreshCalls, names:[...names]}, () => process.exit(0));
}
async function claim(session, mode = "refresh") {
  const child = fork(__filename, [mode], { stdio:["ignore","ignore","ignore","ipc"] });
  const claimed = once(child, "message", {signal:AbortSignal.timeout(10000)});
  child.send(session);
  const [ack] = await claimed;
  ensure(ack.claimed, "worker claim");
  for (const name of ack.names ?? []) names.add(name);
  return { child, async release(expected) {
    const done = once(child, "message", {signal:AbortSignal.timeout(10000)});
    child.send("release");
    const [result] = await done;
    ensure(result.status === expected && result.refreshCalls === (mode === "staff" ? 0 : 1), "owner result " + result.status + " expected " + expected);
    for (const name of result.names) names.add(name);
  }};
}
async function stopClaimant(session) {
  const {child} = await claim(session, "logout");
  const stopped = once(child, "exit");
  child.kill("SIGKILL");
  ensure((await stopped)[1] === "SIGKILL", "logout worker not killed");
  return (await snapshot(session.id, true)).value;
}
// Only the first socket loses replies. Commands still reach the real Redis,
// and the server, new sockets and control connection all remain healthy.
async function silentConnection() {
  let connections = 0, dropReplies, closed = false, cutReply;
  const proxy = net.createServer(client => {
    const upstream = net.createConnection(6379, "127.0.0.1");
    client.on("error", () => client.destroy()).once("close", () => upstream.destroy());
    upstream.on("error", () => upstream.destroy()).once("close", () => client.destroy());
    client.pipe(upstream).pipe(client);
    cutReply = onCommit => {
      upstream.unpipe(client);
      let ack = "";
      upstream.on("data", reply => {
        ack += reply;
        if (ack.length < 4) return;
        if (ack === ":1\r\n") onCommit();
        client.destroy();
      });
      upstream.resume();
    };
    if (++connections === 1) {
      client.once("close", () => { closed = true; });
      dropReplies = () => { upstream.unpipe(client); upstream.resume(); };
    }
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const originalEndpoint = process.env.ADMIN_SESSION_REDIS_URL;
  const endpoint = new URL(originalEndpoint);
  endpoint.port = String(proxy.address().port);
  process.env.ADMIN_SESSION_REDIS_URL = endpoint.href;
  try {
    const good = await signIn(), lost = await signIn();
    const saved = await control.get(key(lost.id));
    await delay(5300);
    ensure((await current(good.id))?.context === good.profile.context && !closed &&
      connections === 1 && authCalls === 1, "idle socket recycled");
    dropReplies();
    const start = performance.now();
    const blocked = [current(good.id), check(good), logout(good.id, good.profile.context), remove(lost.id)];
    await Promise.all(blocked.map(call => expectError(call, 503, "ADMIN_SESSION_STORE")));
    const failed = Math.round(performance.now() - start);
    ensure(!await control.exists(key(lost.id)), "lost DEL did not reach Redis");
    // A replay on reconnect would delete this restored session.
    await control.set(key(lost.id), saved, "PXAT", lost.profile.expiresAt);
    while (!closed && performance.now() - start < 8500) await delay(20);
    ensure(closed, "silent socket not discarded after 8500 ms");
    const profiles = await Promise.all(Array.from({length:16}, () => current(good.id)));
    const recovered = Math.round(performance.now() - start);
    ensure(profiles.every(profile => profile?.context === good.profile.context) &&
      connections === 2 && authCalls === 2, "shared reconnect and AUTH");
    ensure((await current(lost.id))?.context === lost.profile.context, "DEL replayed");
    ensure(refreshCalls === 0 && logoutCalls === 0, "Account operation during Redis failure");
    await Promise.all([remove(good.id), remove(lost.id)]);
    console.log("PASS idle socket retained, silent socket 503 in", failed,
      "ms, 16 reads recovered in", recovered, "ms, one new AUTH, no replay");
    // The server commits EVAL normally. Cut the TCP connection before a
    // successful integer response can reach ioredis, then observe recovery.
    await passwordHandoff(async (keyCount, operation) => {
      let committed = false;
      beforeEval = count => {
        if (count !== keyCount) return;
        beforeEval = undefined;
        cutReply(() => { committed = true; });
      };
      try {
        const result = await operation();
        ensure(committed, "EVAL reply was not intercepted");
        return result;
      } finally { beforeEval = undefined; }
    });
  } finally {
    proxy.close();
    process.env.ADMIN_SESSION_REDIS_URL = originalEndpoint;
  }
}
async function passwordHandoff(loseReply) {
  const old = await signIn(45000, "restricted"), other = await signIn();
  const before = await snapshot(old.id), foreign = await snapshot(other.id);
  const fresh = randomBytes(32).toString("base64url");
  const publish = id => {
    const context = sessionContext(id);
    const receipt = {...before.value, tokens:{access:"", refresh:"", until:0}, logoutTarget:{id, context}};
    const next = {...foreign.value, profile:{...foreign.value.profile, context}};
    return publishChange(old.id, before, receipt, id, next);
  };
  await expectError(publish(other.id), 409, "ADMIN_BUSY");
  ensure(await control.get(key(old.id)) === before.raw && await control.get(key(other.id)) === foreign.raw,
    "successor collision changed a key");
  ensure(await replace(old.id, before, before.value), "advance old version");
  const updated = await control.get(key(old.id));
  ensure(updated !== before.raw && !await publish(fresh) &&
    !await control.exists(key(fresh)) && await control.get(key(old.id)) === updated, "stale handoff committed");

  const changes = passwordCalls, logouts = logoutCalls;
  const next = await loseReply(2, () => changePassword(old));
  const link = await snapshot(old.id, true), saved = await snapshot(next.id);
  ensure(passwordCalls === changes + 1 && !await current(old.id) &&
    link.value.logoutTarget.id === next.id && link.value.logoutTarget.context === next.profile.context &&
    !link.value.tokens.access && !link.value.tokens.refresh && saved.value.previousLogout.context === old.profile.context &&
    saved.value.tokens.access === tokens(3).accessToken, "handoff after lost EVAL reply");
  ensure(!link.raw.includes(next.id) && !saved.raw.includes("fixture-") &&
    await control.pexpiretime(key(old.id)) === old.profile.expiresAt &&
    await control.pexpiretime(key(next.id)) === next.profile.expiresAt &&
    next.profile.expiresAt > old.profile.expiresAt, "independent encrypted handoff deadlines");
  await loseReply(1, () => logout(old.id, old.profile.context));
  ensure(logoutCalls === logouts + 1 && lastLogout === tokens(3).accessToken &&
    !await control.exists(key(next.id)) && await control.get(key(other.id)) === foreign.raw,
    "logout after lost claim reply");
  await Promise.all([remove(old.id), remove(other.id)]);
  console.log("PASS two-key EVAL collision and stale version, distinct PXAT, sealed ACC-20 handoff, lost handoff and ACC-12 claim replies");
}
async function concurrentLogout() {
  const first = await signIn(120000, "restricted"), prior = logoutCalls;
  const started = Promise.withResolvers(), resume = Promise.withResolvers();
  onPassword = () => { started.resolve(); return resume.promise; };
  const changing = expectError(changePassword(first), 401, "ADMIN_SIGNED_OUT");
  await started.promise;
  const intent = await stopClaimant(first);
  ensure(intent.logoutRequested && !await current(first.id) &&
    await control.pexpiretime(key(first.id)) === intent.logoutUntil, "logout intent not durable");
  const newer = await signIn(120000, "newer", first.id);
  resume.resolve();
  await changing;
  onPassword = undefined;
  const link = (await snapshot(first.id, true)).value.logoutTarget;
  const confirmation = (await snapshot(link.id, true)).value;
  ensure(!await current(first.id) && !await current(link.id) && confirmation.closing.confirmed &&
    !confirmation.tokens.access && !confirmation.tokens.refresh && logoutCalls === prior + 1 &&
    lastLogout === tokens(3).accessToken, "ACC-20 owner failed to close successor");
  ensure(await control.pexpiretime(key(link.id)) === intent.logoutUntil &&
    (await current(newer.id)).context === newer.profile.context, "logout deadline or new login changed");
  await Promise.all([remove(first.id), remove(link.id), remove(newer.id)]);
  console.log("PASS SIGKILL after concurrent logout intent, ACC-20 closes successor once, new login intact");
}

async function logoutRecovery() {
  const first = await signIn(), dormant = await signIn(), short = await signIn(10000);
  const before = Date.now(), prior = logoutCalls;
  const [active, idle, limited] = await Promise.all([first, dormant, short].map(stopClaimant));
  for (const [session, record] of [[first, active], [dormant, idle], [short, limited]]) {
    const deadline = record.profile.expiresAt;
    ensure(record.closing.owner && !record.closing.confirmed && !await current(session.id) &&
      await control.pexpiretime(key(session.id)) === deadline &&
      !(await control.get(key(session.id))).includes("fixture-"), "logout-only claim not sealed or fenced");
    await expectError(check(session), 401, "ADMIN_EXPIRED");
  }
  ensure(limited.profile.expiresAt === short.profile.expiresAt && limited.closing.until === short.profile.expiresAt,
    "logout extended absolute expiry");
  ensure(active.closing.until >= before + 35000 && active.closing.until <= Date.now() + 35000 &&
    idle.profile.expiresAt >= before + 60000 && idle.profile.expiresAt <= Date.now() + 60000, "lease/deadline");
  const newer = await signIn(120000, "newer", first.id);
  const contenders = Promise.allSettled([logout(first.id, first.profile.context), logout(first.id, first.profile.context)]);
  // Let the real Redis deadlines pass. Neither the process clock nor the TTL is advanced.
  await delay(Math.max(0, active.closing.until - Date.now() - 5000));
  ensure(logoutCalls === prior && (await snapshot(first.id, true)).value.closing.owner === active.closing.owner,
    "premature takeover");
  const results = await contenders;
  ensure(results.filter(r => r.status === "fulfilled").length === 1 &&
    results.some(r => r.reason?.code === "ADMIN_LOGOUT_UNCONFIRMED") &&
    lastLogoutAt >= active.closing.until && lastLogoutAt < active.profile.expiresAt &&
    logoutCalls === prior + 1 && lastLogout === tokens(1).accessToken && !await control.exists(key(first.id)),
    "logout takeover did not complete exactly once");
  ensure(!await control.exists(key(short.id)) && await control.pexpiretime(key(dormant.id)) === idle.profile.expiresAt,
    "absolute deadline or recovery deadline changed");
  console.log("PASS SIGKILL before ACC-12, 35s ownership, one recovery winner in", lastLogoutAt - before,
    "ms, earlier absolute expiry");
  await delay(Math.max(0, idle.profile.expiresAt - Date.now() + 100));
  ensure(!await control.exists(key(dormant.id)), "Redis retained expired logout credentials");
  await expectError(logout(dormant.id, dormant.profile.context), 502, "ADMIN_LOGOUT_UNCONFIRMED");
  ensure(logoutCalls === prior + 1 && (await current(newer.id)).context === newer.profile.context,
    "late logout sent or new login damaged");
  await remove(newer.id);
  console.log("PASS actual 60s PXAT expiry, late recovery rejected, new login intact");
}
async function staffReceiptRecovery() {
  const session = await signIn();
  const owner = (await snapshot(session.id)).value.staffOwner;
  const name = "admin-web:staff:" + owner + ":adminStaff";
  const issueRequestId = requestId();
  const args = { body:{issueRequestId,name:"테스트"} };
  let writes = 0;
  const issue = s => runWithReceipt(s.id,s.profile,"adminStaffIssue",args,async()=>{
    writes++;
    return {httpStatus:200,data:{accountId:requestId(),loginId:"fixture-staff",result:"ALREADY_ISSUED"}};
  });
  const before = Date.now();
  await issue(session);
  const raw = await control.get(name);
  const deadline = await control.pexpiretime(name);
  ensure(raw && !raw.includes(issueRequestId) && !raw.includes("fixture") && !raw.includes("테스트"), "sealed staff receipt");
  ensure(deadline >= before + 86400000 && deadline <= Date.now() + 86400000, "absolute staff TTL");
  await remove(session.id);
  const next = await signIn();
  const recovered = await staffRecovery(next.id,next.profile,{group:"adminStaff"});
  ensure(recovered.pending.requestId === issueRequestId && !JSON.stringify(recovered).includes("테스트"), "resume staff receipt");
  await expectError(issue(next),409,"ADMIN_STAFF_PENDING");
  ensure(writes === 1 && await control.pexpiretime(name) === deadline, "duplicate blocked without extending deadline");
  const history = await staffRecovery(next.id,next.profile,{group:"adminStaff",confirm:issueRequestId});
  const sealed = await staffSlot(owner,"adminStaff").read();
  const marker = sealed.value.ended[0];
  ensure(!history.pending && !sealed.value.entries.length && sealed.value.ended.length === 1 &&
    Object.keys(marker).sort().join(",") === "requestId,until" && marker.requestId === issueRequestId &&
    marker.until === deadline && !sealed.raw.includes(issueRequestId), "confirmed receipt not reduced to a sealed marker");
  await expectError(issue(next),409,"ADMIN_STAFF_ENDED");
  ensure(writes === 1 && await control.pexpiretime(name) === deadline, "confirmed receipt replayed or extended");
  // Accelerate only the 24h Redis expiry after checking the original PXAT.
  await control.pexpire(name,100);
  await delay(200);
  ensure(!await staffSlot(owner,"adminStaff").read(), "expired staff marker");
  await remove(next.id);
  ensure(await control.dbsize() === 0, "staff receipt cleanup");
  console.log("PASS sealed staff receipt, PXAT, re-login, blocked duplicate and acknowledgement");
}

function issueStaff(s, send) {
  const body = {issueRequestId:s.issueRequestId,name:"테스트"};
  return runWithReceipt(s.id,s.profile,"adminStaffIssue",{body},send);
}

async function staffClaimRecovery(active, crashed) {
  let checks = 0, replays = 0;
  const lookup = s => runWithReceipt(s.id,s.profile,"adminStaffResult",
    {params:{requestId:s.issueRequestId},query:{action:"ISSUE_ADMIN"}},async () => {
      checks++;
      return {httpStatus:200,data:{result:"NOT_RECEIVED"}};
    });
  const slot = async s => staffSlot((await snapshot(s.id)).value.staffOwner,"adminStaff");
  const live = await slot(active), dead = await slot(crashed);
  // Tab A lost its response. Another process retries the same request after a negative lookup.
  await expectError(issueStaff(active, async () => { throw new ApiError(503,"ACC_RESULT_UNCONFIRMED"); }),503,"ACC_RESULT_UNCONFIRMED");
  await lookup(active);
  const [owner, abandoned] = await Promise.all([claim(active,"staff"),claim(crashed,"staff")]);
  const stopped = once(abandoned.child,"exit");
  abandoned.child.kill("SIGKILL");
  ensure((await stopped)[1] === "SIGKILL", "staff worker not killed");
  const initial = (await live.read()).value.entries[0];
  const interrupted = (await dead.read()).value.entries[0];
  await expectError(lookup(crashed),409,"ADMIN_STAFF_PENDING");
  // Real clock, two independent processes and separate actors. Only the live owner can renew.
  await delay(Math.max(0, Math.max(initial.busyUntil,interrupted.busyUntil) - Date.now() + 200));
  const renewed = (await live.read()).value.entries[0];
  ensure(renewed.busyUntil > Date.now() && renewed.until === initial.until, "staff lease or receipt deadline");
  await expectError(lookup(active),409,"ADMIN_STAFF_PENDING");
  ensure(checks === 1, "lookup during live or interrupted claim");
  await lookup(crashed);
  const recovered = await staffRecovery(crashed.id,crashed.profile,{group:"adminStaff"});
  ensure(checks === 2 && recovered.absent?.includes(crashed.issueRequestId), "staff crash recovery");
  await owner.release(200);
  await expectError(lookup(active),409,"ADMIN_STAFF_ENDED");
  await expectError(issueStaff(active,async () => { replays++; }),409,"ADMIN_STAFF_ENDED");
  const completed = await live.read();
  ensure(checks === 2 && replays === 0 && !completed.value.entries.length &&
    completed.value.ended[0].requestId === active.issueRequestId && completed.value.ended[0].until === initial.until,
    "late tab resent a completed request or changed its deadline");
  // Clean up only the two test records with the exact encrypted versions we observed.
  await live.write(completed.raw,null);
  await dead.write((await dead.read()).raw,null);
  await Promise.all([remove(active.id),remove(crashed.id)]);
  console.log("PASS staff >60s live renewal, SIGKILL recovery, cross-process acknowledgement and stale tab fence");
}

async function run() {
  const ca = tls.getCACertificates ? tls.getCACertificates("default") : tls.rootCertificates;
  const roots = ca.map(pem => new X509Certificate(pem).subject.match(/CN=Amazon Root CA [1-4]$/)?.[0]).filter(Boolean);
  console.log(process.version, tls.DEFAULT_MIN_VERSION, roots.join(", "));
  control = new Redis({host:"127.0.0.1", enableReadyCheck:false, disableClientInfo:true, maxRetriesPerRequest:1});
  control.on("error", () => {});
  const version = (await control.info("server")).match(/^redis_version:(7\.2\.\d+)$/m)?.[1];
  ensure(version, "expected Redis 7.2");
  console.log("Redis", version);
  ensure((await control.config("GET","maxmemory-policy"))[1] === "noeviction" && await control.dbsize() === 0, "isolated");
  await control.acl("SETUSER", user, "reset", "on", ">" + secret, "~admin-web:*", "-@all", "+get", "+set", "+del", "+eval");
  for (const cmd of [["SCAN","0"],["KEYS","*"],["MULTI"],["SUBSCRIBE","x"],["PUBLISH","x","y"],["GET","foreign:key"]]) {
    const denied = await control.acl("DRYRUN", user, ...cmd).then(s => s !== "OK", () => false);
    ensure(denied, "deny " + cmd[0]);
  }
  console.log("PASS ACL DRYRUN denies SCAN KEYS MULTI SUBSCRIBE PUBLISH foreign GET");
  await silentConnection();
  await staffReceiptRecovery();
  const a = await signIn(), b = await signIn();
  const raw = await control.get(key(a.id));
  ensure(raw && !raw.includes("fixture-") && !raw.includes(a.id) && !raw.includes("tenantId") &&
    (await snapshot(a.id)).value.tokens.access === tokens(1).accessToken, "sealed");
  ensure(await control.pexpiretime(key(a.id)) === a.profile.expiresAt && await control.dbsize() === 2, "absolute expiry");
  await control.set(key(b.id), raw, "PXAT", b.profile.expiresAt);
  ensure(!await current(b.id) && !await control.exists(key(b.id)), "wrong AAD");
  await remove(a.id);
  const short = await signIn(500);
  await delay(550);
  ensure(!await current(short.id) && await control.dbsize() === 0, "absolute eviction");
  console.log("PASS sealed roundtrip, wrong AAD invalidated, all sessions PXAT, absolute expiry");

  await control.config("SET", "maxmemory", "1");
  try {
    await expectError(signIn(), 503);
    ensure(await control.dbsize() === 0, "OOM session written");
  } finally {
    await control.config("SET", "maxmemory", "0");
  }
  console.log("PASS noeviction OOM blocks login");
  const same = await signIn(), owner = await claim(same);
  const ttl = await control.pttl(key(same.id));
  ensure(ttl > 0 && ttl <= refreshLockMs && await control.dbsize() === 1, "claim TTL");
  let settled = false;
  const follower = check(same).then(() => { settled = true; });
  await delay(400);
  ensure(!settled, "waiter returned too early");
  await owner.release(200);
  await follower;
  ensure(refreshCalls === 0 && await control.pexpiretime(key(same.id)) === same.profile.expiresAt, "single refresh");
  const priorLogouts = logoutCalls;
  await logout(same.id, same.profile.context);
  ensure(!await current(same.id) && logoutCalls === priorLogouts + 1, "single logout");
  console.log("PASS independent processes, one ACC-11, waiter resumed, absolute deadline restored, logout");

  const lost = await signIn();
  onRefresh = async () => { throw Error("simulated response loss"); };
  await expectError(check(lost), 401);
  await expectError(check(lost), 401);
  ensure(refreshCalls === 1 && !await current(lost.id), "lost response");
  const late = await signIn(), stalled = await claim(late);
  await control.pexpire(key(late.id), 50);
  await delay(100);
  await expectError(check(late), 401);
  const newer = await signIn();
  await stalled.release(401);
  ensure(!await current(late.id) && (await current(newer.id)).context === newer.profile.context, "late write");
  await control.del(key(newer.id));
  await expectError(check(newer), 401);
  ensure(refreshCalls === 1, "replayed");
  console.log("PASS response loss, early lock expiry, late owner fenced, new login intact, data loss");

  const outage = await signIn(), blocked = await claim(outage);
  await control.acl("SETUSER", user, "off");
  await control.client("KILL","USER",user);
  await blocked.release(503);
  await expectError(current(outage.id),503);
  const before = loginCalls;
  await expectError(signIn(),503,"ADMIN_SESSION_CONFIG");
  ensure(before === loginCalls, "login sent during outage");
  await control.acl("SETUSER", user, "on");
  await delay(100);
  const locked = await snapshot(outage.id);

  ensure(locked?.value.rotatingUntil && await control.pttl(key(outage.id)) > 0, "fail closed");
  console.log("PASS Redis disconnect and authentication outage during refresh, no memory fallback");
  await concurrentLogout();
  const crash = await signIn(), abandoned = await claim(crash);
  const exit = once(abandoned.child, "exit");
  abandoned.child.kill("SIGKILL");
  await exit;
  const remaining = await control.pttl(key(crash.id));
  ensure(remaining > 0 && remaining <= refreshLockMs, "crash TTL");
  const activeStaff = {...await signIn(120000,"staff-active"),issueRequestId:requestId()};
  const crashedStaff = {...await signIn(120000,"staff-crash"),issueRequestId:requestId()};
  await Promise.all([expectError(check(crash),401),expectError(check(outage),401),logoutRecovery(),
    staffClaimRecovery(activeStaff,crashedStaff)]);
  ensure(refreshCalls === 1 && await control.dbsize() === 0, "no takeover");
  console.log("PASS SIGKILL, real",refreshLockMs,"ms lease elapsed, no takeover, zero remaining keys");
  const observed = [...names].sort().join(" ");
  console.log("Application client commands:",observed);
  ensure(observed === "AUTH DEL EVAL GET", "unexpected application commands");
  control.disconnect();
}
setTimeout(() => process.exit(2), 120000).unref();
(process.send ? worker() : run()).then(() => process.exit(0)).catch(error => {
  // Never dump command arguments, session handles, credentials or replies.
  console.error("FAIL", error.message?.startsWith("test: ") ? error.message : "", String(error.stack).split("\n").find(line => line.includes("test-session-redis.cjs:")));
  process.exit(1);
});
