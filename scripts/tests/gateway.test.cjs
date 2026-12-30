/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { gateway, GATEWAY_TIMEOUT_MS, localMode } = require("../../src/lib/admin/gateway.ts");

const internal = "http://gateway.central:8080";
const read = { path: "/admin/station/stations?size=5", method: "GET" };
const login = { path: "/account/logins/admin", method: "POST" };
const address = "192.0.2.12:54321";
const configError = { status: 503, code: "ADMIN_CONFIG" };
const viewerError = { status: 503, code: "ADMIN_VIEWER_ADDRESS" };

function setup(t) {
  for (const key of ["NODE_ENV", "ADMIN_WEB_LOCAL_MODE", "ADMIN_WEB_ORIGIN", "MODUTA_GATEWAY_URL",
    "TRUST_CLOUDFRONT_VIEWER_ADDRESS"]) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
    delete process.env[key];
  }
  process.env.NODE_ENV = "production";
  process.env.MODUTA_GATEWAY_URL = internal;
  process.env.ADMIN_WEB_ORIGIN = "https://admin.example.invalid";
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, ...options });
    return Response.json({ data: {} });
  });
  return calls;
}

test("내부 Gateway에 /api를 한 번만 붙이고 캐시와 리디렉션을 차단한다", async t => {
  const calls = setup(t);
  const timeout = t.mock.method(AbortSignal, "timeout");
  await gateway(read);
  assert.equal(calls[0].url, internal + "/api/admin/station/stations?size=5");
  assert.equal(calls[0].cache, "no-store");
  assert.equal(calls[0].redirect, "error");
  assert.equal(GATEWAY_TIMEOUT_MS, 15_000);
  assert.equal(timeout.mock.calls[0].arguments[0], GATEWAY_TIMEOUT_MS);
  for (const path of ["/api", "/API?size=5", "/api/account/logins/admin", "//other.invalid", "/../other"]) {
    await assert.rejects(gateway({ ...read, path }), { status: 400 });
  }
  assert.equal(calls.length, 1);
});

test("Gateway 주소 누락, 공개 주소, URL 경로와 인증정보를 모두 호출 전에 거부한다", async t => {
  const calls = setup(t);
  delete process.env.MODUTA_GATEWAY_URL;
  await assert.rejects(gateway(read), configError);
  for (const url of ["", "https://gateway.example.invalid", "http://gateway.central.example.invalid:8080",
    "http://gateway.central:8081", "http://user@gateway.central:8080", internal + "/api",
    internal + "/../", internal + "?x=1", internal + "#fragment", "http://127.0.0.1:8080"]) {
    process.env.MODUTA_GATEWAY_URL = url;
    await assert.rejects(gateway(read), configError);
  }
  assert.equal(calls.length, 0);
});

test("로컬 예외는 명시적 활성화와 웹·Gateway 두 루프백 원점을 모두 요구한다", async t => {
  const calls = setup(t);
  process.env.MODUTA_GATEWAY_URL = "http://127.0.0.1:8080";
  process.env.ADMIN_WEB_ORIGIN = "http://localhost:3000";
  assert.equal(localMode(), false);
  await assert.rejects(gateway(read), configError);
  process.env.ADMIN_WEB_LOCAL_MODE = "true";
  for (const bad of ["", "http://localhost.evil.invalid", "http://127.1:3000", "http://[::1]:0",
    "http://127.0.0.1:3000/path", "http://outside.invalid@localhost:3000"]) {
    process.env.ADMIN_WEB_ORIGIN = bad;
    assert.equal(localMode(), false);
    await assert.rejects(gateway(read), configError);
  }
  process.env.ADMIN_WEB_ORIGIN = "http://[::1]:3000";
  process.env.MODUTA_GATEWAY_URL = internal;
  assert.equal(localMode(), false);
  await assert.rejects(gateway(read), configError);
  process.env.MODUTA_GATEWAY_URL = "http://127.0.0.1:8080";
  assert.equal(localMode(), true);
  await gateway({ ...login, viewer: address });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "http://127.0.0.1:8080/api/account/logins/admin");
  assert.equal(calls[0].headers.get("CloudFront-Viewer-Address"), "127.0.0.1:3000");
});

test("배포 로그인은 신뢰 설정과 유효한 주소가 없으면 외부 호출 없이 실패한다", async t => {
  const calls = setup(t);
  await assert.rejects(gateway({ ...login, viewer: address }), viewerError);
  for (const flag of ["false", "1", "TRUE"]) {
    process.env.TRUST_CLOUDFRONT_VIEWER_ADDRESS = flag;
    await assert.rejects(gateway({ ...login, viewer: address }), viewerError);
  }
  process.env.TRUST_CLOUDFRONT_VIEWER_ADDRESS = "true";
  await assert.rejects(gateway({ ...login, headers: { "X-Forwarded-For": address } }), viewerError);
  for (const viewer of ["", "192.0.2.1", "192.0.2.1:0", "192.0.2.1:65536", "192.0.2.256:443",
    "192.00.2.1:443", "localhost:443", "abcd:443", "[]:443", "[:::]:443", "[::1]:44:443",
    "[2001:db8::1]", address + ", " + address, address + "\r\n", " " + address]) {
    await assert.rejects(gateway({ ...login, viewer }), viewerError);
  }
  assert.equal(calls.length, 0);
});

test("로그인에만 신뢰한 IPv4 또는 IPv6 접속 주소를 전달한다", async t => {
  const calls = setup(t);
  process.env.TRUST_CLOUDFRONT_VIEWER_ADDRESS = "true";
  const valid = [address, "192.0.2.2:1", "[2001:db8::1]:65535", "2001:db8::1:43210"];
  for (const viewer of valid) await gateway({ ...login, viewer });
  for (const spec of [read, { method: "POST", path: "/account/token-refreshes" },
    { method: "POST", path: "/account/logouts" }, { method: "PUT", path: "/me/account/password" }]) {
    await gateway({ ...spec, viewer: address });
  }
  assert.deepEqual(calls.map(call => call.headers.get("CloudFront-Viewer-Address")),
    [...valid, null, null, null, null]);
  assert.ok(calls.every(call => !call.headers.has("X-Forwarded-For")));
});

// 한 60초 구간의 모의 Gateway다. 실제 Redis나 Account를 호출하지 않는다.
function mockLoginLimits(t) {
  setup(t);
  process.env.TRUST_CLOUDFRONT_VIEWER_ADDRESS = "true";
  const counts = new Map();
  function count(key) {
    const next = (counts.get(key) ?? 0) + 1;
    counts.set(key, next);
    return next;
  }
  function limited(seconds) {
    return Response.json({ code: "GWY_RATE_LIMITED" }, {
      status: 429, headers: { "Retry-After": String(seconds) },
    });
  }
  globalThis.fetch.mock.mockImplementation(async (url, { headers, body }) => {
    assert.equal(url, internal + "/api/account/logins/admin");
    const viewer = headers.get("CloudFront-Viewer-Address");
    const ip = viewer.slice(0, viewer.lastIndexOf(":")).toLowerCase();
    const id = JSON.parse(body).loginId.trim().toLowerCase();
    if (count(ip) > 30) return limited(13);
    if (count(ip + "|" + id) > 5) return limited(27);
    return Response.json({ data: {} });
  });
  let port = 41000;
  return (ip, loginId) => gateway({ ...login, viewer: ip + ":" + port++, body: { loginId } });
}

test("모의 Gateway에서 포트가 달라도 같은 IP의 31번째 로그인은 429와 Retry-After를 전달한다", async t => {
  const attempt = mockLoginLimits(t);
  for (let i = 0; i < 30; i++) await attempt("192.0.2.10", "test-" + i);
  await assert.rejects(attempt("192.0.2.10", "test-new"), {
    status: 429, code: "GWY_RATE_LIMITED", retryAfter: 13,
  });
  await attempt("192.0.2.11", "test-new");
});

test("모의 Gateway에서 IP와 정규화한 ID별 6번째 로그인만 거부하고 다른 관리자·IP는 분리한다", async t => {
  const attempt = mockLoginLimits(t);
  for (let i = 0; i < 5; i++) await attempt("[2001:db8::1]", "test-admin");
  await assert.rejects(attempt("[2001:db8::1]", "  TEST-Admin  "), {
    status: 429, code: "GWY_RATE_LIMITED", retryAfter: 27,
  });
  await attempt("[2001:db8::1]", "test-other");
  await attempt("[2001:db8::2]", "test-admin");
});

const reservation = { method:"POST", path:"/central/tenant/tenants/007/pause-reservations" };

test("예약 오류는 한국어로 변환하고 정상적인 409 최초 가능 시각만 전달", async t => {
  setup(t);
  const early = "2026-12-31T00:00:30.123456+09:00";
  const secret = "server-only-diagnostic";
  for (const [code, status, time, expose] of [
    ["TNT_EFFECTIVE_AT_TOO_EARLY",409,early,true],
    ["TNT_EFFECTIVE_AT_TOO_EARLY",409,"2026-02-30T22:00:00Z",false],
    ["TNT_EFFECTIVE_AT_TOO_EARLY",409,{},false],
    ["TNT_EFFECTIVE_AT_TOO_EARLY",400,early,false],
    ["TNT_RESERVATION_ALREADY_DUE",409,early,false],
    ["TNT_RESERVATION_CONFLICT",409,early,false],
    ["TNT_VERSION_CONFLICT",409,early,false],
    ["TNT_STATUS_NOT_ALLOWED",409,early,false],
    ["TNT_TENANT_SCOPE_DENIED",403,early,false],
    ["TNT_FORBIDDEN",403,early,false],
    ["TNT_INVALID_INPUT",400,early,false],
    ["TNT_DOCUMENT_REQUIRED",400,early,false],
    ["TNT_CONFIRM_TEXT_MISMATCH",400,early,false],
    ["TNT_UNKNOWN",409,early,false],
  ]) {
    globalThis.fetch.mock.mockImplementation(async () => Response.json({
      code, message:secret, details:{earliestEffectiveAt:time,diagnostic:secret},
    }, {status}));
    await assert.rejects(gateway(reservation),error=>{
      assert.equal(error.code,code);
      assert.equal(error.status,status);
      assert.match(error.message,/[가-힣]/);
      assert.ok(!error.message.includes(secret) && !JSON.stringify(error).includes(secret));
      assert.equal(error.earliestEffectiveAt,expose?early:undefined);
      return true;
    });
  }
});

test("운영 상세·이력은 200만 허용하고 예약 판단용 시계는 서버에서 기록", async t => {
  setup(t);
  const detail = {method:"GET",path:"/admin/tenant/tenants/007"};
  const history = {method:"GET",path:detail.path+"/operation-histories?size=10"};
  const start = Date.now();
  globalThis.fetch.mock.mockImplementation(async () => Response.json({data:{},readAt:1}));
  const result = await gateway(detail);
  assert.ok(start<=result.readAt && result.readAt<=Date.now());
  for (const spec of [detail,history]) {
    globalThis.fetch.mock.mockImplementation(async () => Response.json({data:{}},{status:202}));
    await assert.rejects(gateway(spec),{status:502,code:"ADMIN_RESPONSE"});
    globalThis.fetch.mock.mockImplementation(async () =>
      Response.json({code:"TNT_UNKNOWN",message:"internal diagnostic"},{status:403}));
    await assert.rejects(gateway(spec), e=>e.status===403 && !e.message.includes("diagnostic"));
  }
});
