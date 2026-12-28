/* eslint-disable @typescript-eslint/no-require-imports */
// Run only through check-session-redis.sh. Control traffic is not application traffic.
if (process.env.ISOLATED_REDIS_TEST !== "yes") throw Error("Use scripts/check-session-redis.sh");
const { fork } = require("node:child_process");
const { createHash } = require("node:crypto");
const { once } = require("node:events");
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
const { login, authorized, logout, current, refreshLockMs } = require("../src/lib/admin/session.ts");
const { remove, snapshot } = require("../src/lib/admin/session-store.ts");
let control;
const names = new Set();
const send = Redis.prototype.sendCommand;
Redis.prototype.sendCommand = function(command, ...rest) {
  if (this !== control) names.add(command.name.toUpperCase());
  return send.call(this, command, ...rest);
};
const ensure = (ok, step) => { if (!ok) throw Error("test: " + step); };
const key = id => "admin-web:session:" + createHash("sha256").update(id).digest("hex");
const check = (s) => authorized(s.id, s.profile.context, { method:"GET", path:"/admin/tenant/tenants/002" });
const expectError = async (promise, status) => {
  const outcome = await promise.then(() => 200, e => e.status);
  ensure(outcome === status, "expected " + status + " got " + outcome);
};
let expires, refreshCalls = 0, loginCalls = 0, onRefresh;
const signIn = async (duration = 120000) => {
  expires = Date.now() + duration;
  return login("", { loginId: "tester", password: "fixture" });
};
function tokens(version) {
  return { roleCode:"TENANT_MASTER", tenantId:"002", sessionType:"NORMAL",
    isChangeRequired:false, isReadyPending:false, accessToken:"fixture-access-" + version,
    refreshToken:"fixture-refresh-" + version, accessExpiresAt:new Date(expires).toISOString(),
    sessionAbsoluteExpiresAt:new Date(expires).toISOString() };
}
global.fetch = async (url, options) => {
  if (url.endsWith("/logins/admin")) { loginCalls++; return Response.json({ data:tokens(1) }); }
  if (url.endsWith("/logouts")) return Response.json({ data:{ result:"ENDED" } });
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
  onRefresh = async () => {
    process.send({claimed:true});
    await once(process, "message");
  };
  const status = await check(session).then(() => 200, e => e.status);
  process.send({status, refreshCalls, names:[...names]}, () => process.exit(0));
}
async function claim(session) {
  const child = fork(__filename, [], { stdio:["ignore","ignore","ignore","ipc"] });
  const claimed = once(child, "message");
  child.send(session);
  ensure((await claimed)[0].claimed, "worker claim");
  return { child, async release(expected) {
    const done = once(child, "message");
    child.send("release");
    const [result] = await done;
    ensure(result.status === expected && result.refreshCalls === 1, "owner result " + result.status + " expected " + expected);
    for (const name of result.names) names.add(name);
  }};
}
async function run() {
  const ca = tls.getCACertificates ? tls.getCACertificates("default") : tls.rootCertificates;
  const roots = ca.map(pem => new X509Certificate(pem).subject.match(/CN=Amazon Root CA [1-4]$/)?.[0]).filter(Boolean);
  console.log(process.version, tls.DEFAULT_MIN_VERSION, roots.join(", "));
  control = new Redis({host:"127.0.0.1", enableReadyCheck:false, disableClientInfo:true, maxRetriesPerRequest:1});
  control.on("error", () => {});
  ensure((await control.config("GET","maxmemory-policy"))[1] === "noeviction" && await control.dbsize() === 0, "isolated");
  await control.acl("SETUSER", user, "reset", "on", ">" + secret, "~admin-web:*", "-@all", "+get", "+set", "+del", "+eval");
  for (const cmd of [["SCAN","0"],["KEYS","*"],["MULTI"],["SUBSCRIBE","x"],["PUBLISH","x","y"],["GET","foreign:key"]]) {
    const denied = await control.acl("DRYRUN", user, ...cmd).then(s => s !== "OK", () => false);
    ensure(denied, "deny " + cmd[0]);
  }
  console.log("PASS ACL DRYRUN denies SCAN KEYS MULTI SUBSCRIBE PUBLISH foreign GET");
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
  await logout(same.id, same.profile.context);
  ensure(!await current(same.id), "logout");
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
  await expectError(signIn(),503);
  ensure(before === loginCalls, "login sent during outage");
  await control.acl("SETUSER", user, "on");
  await delay(100);
  const locked = await snapshot(outage.id);

  ensure(locked?.value.rotatingUntil && await control.pttl(key(outage.id)) > 0, "fail closed");
  console.log("PASS Redis disconnect and authentication outage during refresh, no memory fallback");
  const crash = await signIn(), abandoned = await claim(crash);
  const exit = once(abandoned.child, "exit");
  abandoned.child.kill("SIGKILL");
  await exit;
  const remaining = await control.pttl(key(crash.id));
  ensure(remaining > 0 && remaining <= refreshLockMs, "crash TTL");
  await Promise.all([expectError(check(crash),401),expectError(check(outage),401)]);
  ensure(refreshCalls === 1 && await control.dbsize() === 0, "no takeover");
  console.log("PASS SIGKILL, real",refreshLockMs,"ms lease elapsed, no takeover, zero remaining keys");
  const observed = [...names].sort().join(" ");
  console.log("Application client commands:",observed);
  ensure(observed === "AUTH DEL EVAL GET", "unexpected application commands");
  control.disconnect();
}
setTimeout(() => process.exit(2), 85000).unref();
(process.send ? worker() : run()).then(() => process.exit(0)).catch(error => {
  // Never dump command arguments, session handles, credentials or replies.
  console.error("FAIL", error.message?.startsWith("test: ") ? error.message : "", String(error.stack).split("\n").find(line => line.includes("test-session-redis.cjs:")));
  process.exit(1);
});
