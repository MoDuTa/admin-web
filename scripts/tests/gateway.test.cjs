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

function tenantFailure(code = "TNT_INVALID_INPUT", status = 400) {
  return Response.json({ code, message:"내부 진단 정보", requestId:"test-request",
    details:{earliestEffectiveAt:"2026-12-31T00:00:30+09:00"} }, {status});
}

for (const [scope, api] of [["admin","03"], ["central","16"]]) {
  test("API-TNT-" + api + " 커서 오류는 예약 변경 대신 이력 첫 페이지 재조회를 안내한다", async t => {
    setup(t);
    const path = "/" + scope + "/tenant/tenants/007/operation-histories";
    globalThis.fetch.mock.mockImplementation(async () => tenantFailure());
    for (const query of ["", "?size=10&cursor=expired"]) {
      await assert.rejects(gateway({method:"GET",path:path + query}), {
        code:"TNT_INVALID_INPUT",status:400,requestId:"test-request",earliestEffectiveAt:undefined,
        message:"작업 이력 조회 조건을 확인하고 첫 페이지부터 다시 조회해 주세요.",
      });
    }
  });
}

test("API-TNT-02·15 상세 번호 오류는 조회 대상과 최신 정보 확인을 안내한다", async t => {
  setup(t);
  globalThis.fetch.mock.mockImplementation(async () => tenantFailure());
  for (const scope of ["admin","central"]) {
    await assert.rejects(gateway({method:"GET",path:"/" + scope + "/tenant/tenants/007"}), {
      code:"TNT_INVALID_INPUT",status:400,message:"조회할 지자체 번호를 확인하고 최신 정보를 다시 조회해 주세요.",
    });
  }
});

test("지자체 상세·이력 조회 권한과 대상 오류에 변경 전용 안내나 내부 문구를 노출하지 않는다", async t => {
  setup(t);
  for (const [code,status,hint] of [
    ["TNT_FORBIDDEN",403,/조회할 권한/],
    ["TNT_TENANT_SCOPE_DENIED",403,/소속 지자체/],
    ["TNT_TENANT_NOT_FOUND",404,/지자체.*다시 조회/],
    ["TNT_DOCUMENT_REQUIRED",400,/입력값/],
    ["GWY_FORBIDDEN",403,/접근 권한/],
    ["GWY_TENANT_NOT_FOUND",404,/해당 지자체를 찾을 수 없습니다/],
  ]) {
    globalThis.fetch.mock.mockImplementation(async () => tenantFailure(code,status));
    for (const suffix of ["", "/operation-histories?size=10"]) {
      await assert.rejects(gateway({method:"GET",path:"/admin/tenant/tenants/007" + suffix}),error=>{
        assert.equal(error.code,code);
        assert.equal(error.status,status);
        assert.match(error.message,hint);
        assert.doesNotMatch(error.message,/변경|예약|사유|적용 시각|공문|내부 진단/);
        return true;
      });
    }
  }
});

test("예약 9개 명령의 입력 오류는 등록·교체·취소별로 실제 전송한 필드를 안내한다", async t => {
  setup(t);
  globalThis.fetch.mock.mockImplementation(async () => tenantFailure());
  for (const [scope,kind] of [["admin","pause"],["central","pause"],["central","end"]]) {
    const base = "/" + scope + "/tenant/tenants/007/" + kind + "-reservations";
    for (const [suffix,message] of [
      ["","예약 사유와 적용 시각 등 입력 내용을 확인해 주세요."],
      ["/12/replacements","교체할 예약과 새 적용 시각, 교체 사유를 확인해 주세요."],
      ["/12/cancellations","취소할 예약과 취소 사유를 확인해 주세요."],
    ]) {
      await assert.rejects(gateway({method:"POST",path:base + suffix}),{message,code:"TNT_INVALID_INPUT",status:400});
    }
  }
});

test("기존 지자체 정보 수정·등록·활성화와 다른 업무의 오류 안내를 유지한다", async t => {
  setup(t);
  const message = "기존 업무 안내";
  globalThis.fetch.mock.mockImplementation(async () => Response.json({code:"TNT_INVALID_INPUT",message},{status:400}));
  for (const [method,path] of [
    ["PATCH","/central/tenant/tenants/007"], ["POST","/central/tenant/tenants"],
    ["POST","/admin/tenant/tenants/007/activation-requests"], ["GET","/central/tenant/tenants?size=10"],
    ["GET","/admin/station/stations?size=5"],
  ]) {
    await assert.rejects(gateway({method,path}),{message,code:"TNT_INVALID_INPUT",status:400});
  }
});

test("마일리지 명세의 400·403·409는 조회와 저장에 맞는 안내만 반환하고 내부 오류 원문은 노출하지 않는다", async t => {
  setup(t);
  const scenarios = [
    [400,"MIL_INVALID_REQUEST","조회 조건","GET"],
    [400,"MIL_INVALID_REQUEST","저장할 입력값"],
    [400,"MIL_RULE_RANGE_INVALID","지급 기준"],
    [400,"MIL_PERIOD_INVALID","회계연도","GET"],
    [400,"MIL_BUDGET_AMOUNT_INVALID","정수"],
    [400,"MIL_TARGET_MONTH_INVALID","당월"],
    [400,"MIL_FISCAL_YEAR_INVALID","올해"],
    [403,"MIL_FORBIDDEN","조회 권한","GET"],
    [403,"MIL_FORBIDDEN","변경 권한"],
    [409,"MIL_RULE_CHANGED","지급 기준을 먼저"],
    [409,"MIL_TENANT_ENDED","종료"],
    [409,"MIL_BUDGET_BELOW_PAID","이미 지급"],
    [409,"MIL_BUDGET_NOT_READY","준비"],
    [409,"MIL_UNALLOCATED_EXCEEDED","미배정"],
    [409,"MIL_BUDGET_CHANGED","예산을 먼저"],
    [409,"MIL_UNKNOWN","다시 조회"],
  ];
  for (const [status,code,hint,method="PUT"] of scenarios) {
    globalThis.fetch.mock.mockImplementation(async () => Response.json({code,message:"internal detail"},{status}));
    const path = "/central/mileage/" + (code.startsWith("MIL_RULE") ? "rules" : "budgets");
    await assert.rejects(gateway({method,path}), e => e.code===code && e.status===status &&
      e.message.includes(hint) && !e.message.includes("internal detail"));
  }
});

test("마일리지 BFF는 200과 요청에 맞는 내용만 전달하고 잘못된 성공 응답은 결과 재확인으로 처리한다", () => {
  const { checkedMileage } = require("../../src/lib/admin/mileage.ts");
  const malformed = {status:502,code:"ADMIN_RESPONSE"};
  const data = {fiscalYear:2099,totalBudget:"9007199254740993",changeType:"REGISTER",remainingBudget:"9007199254740993",
    unallocatedRemaining:null,isAllocationStarted:false};
  const body = {fiscalYear:2099,totalBudget:data.totalBudget,expectedTotalBudget:null};
  const valid = {httpStatus:200,data};
  assert.deepEqual(checkedMileage("mileageAnnualSave",{body},valid),valid);
  assert.throws(()=>checkedMileage("mileageAnnualSave",{body},{data,httpStatus:201}),malformed);
  assert.throws(()=>checkedMileage("mileageAnnualSave",{body:{...body,totalBudget:"9007199254740992"}},valid),malformed);
  for (const command of ["mileageRules","mileageRulesSave","mileageBudgets","mileageBudgetAdjust","mileageUnknown"])
    assert.throws(()=>checkedMileage(command,{body},valid),malformed);
});

test("Payment 거래 조회 오류는 입력과 커서 안내만 노출하고 Gateway의 권한·장애 메시지를 보존한다", async t => {
  setup(t);
  for (const [status, code, hint] of [
    [400,"PAY_PERIOD_INVALID","12개월"],
    [400,"PAY_INVALID_INPUT","조회 조건"],
    [400,"PAY_CURSOR_INVALID","첫 페이지"],
    [400,"PAY_UNKNOWN","입력값"],
    [403,"GWY_FORBIDDEN","접근 권한"],
    [503,"GWY_UPSTREAM_UNAVAILABLE","일시적으로"],
  ]) {
    globalThis.fetch.mock.mockImplementation(async () =>
      Response.json({code,message:"internal detail",requestId:"test-request"},{status}));
    for (const list of ["payments","refunds"]) {
      await assert.rejects(gateway({method:"GET",path:"/admin/payment/"+list+"?size=10"}), error =>
        error.status===status && error.code===code && error.requestId==="test-request" &&
        error.message.includes(hint) && !error.message.includes("internal detail"));
    }
  }
});

test("결제·환불 목록의 503 PAY_SERVICE_UNAVAILABLE은 자동 재시도 없이 재시도를 안내한다", async t => {
  setup(t);
  const code = "PAY_SERVICE_UNAVAILABLE";
  globalThis.fetch.mock.mockImplementation(async () =>
    Response.json({ code, message: "internal detail", requestId: "test-request" }, { status: 503 }));
  for (const list of ["payments", "refunds"]) {
    const path = "/admin/payment/" + list + "?from=2028-02-29&to=2028-03-01";
    await assert.rejects(gateway({ method: "GET", path }), {
      status: 503, code, requestId: "test-request",
      message: "결제 서비스를 일시적으로 이용할 수 없습니다. 잠시 후 다시 시도해 주세요.",
    });
  }
  assert.equal(globalThis.fetch.mock.callCount(), 2);
});

test("Payment 장애 안내가 다른 서비스나 다른 상태·오류 코드의 기존 안내를 덮어쓰지 않는다", async t => {
  setup(t);
  const fallback = "요청을 처리할 수 없습니다. 처리 결과를 확인해 주세요.";
  const common = "일시적으로 업무 서비스에 연결할 수 없습니다. 잠시 후 다시 확인해 주세요.";
  const payment = "/admin/payment/payments";
  for (const [path, status, code, message] of [
    [read.path, 503, "GWY_UPSTREAM_UNAVAILABLE", common],
    [read.path, 503, "PAY_SERVICE_UNAVAILABLE", fallback],
    [payment, 503, "GWY_UPSTREAM_UNAVAILABLE", common],
    [payment, 503, "PAY_UNKNOWN", fallback],
    [payment, 500, "PAY_SERVICE_UNAVAILABLE", fallback],
  ]) {
    globalThis.fetch.mock.mockImplementation(async () => Response.json({ code, message: "internal detail" }, { status }));
    await assert.rejects(gateway({ method: "GET", path }), { status, code, message });
  }
});

test("지자체 거래 내역은 중앙 Gateway에서 소속을 판정하고 등록한 두 조회 경로로만 전송한다", async t => {
  const { registry } = require("../../src/lib/admin/registry.ts");
  const { requestFor } = require("../../src/lib/admin/commands.ts");
  const calls = setup(t);
  const actor = {roleCode:"TENANT_GENERAL",tenantId:"008",sessionType:"NORMAL"};
  const query = {from:"2028-02-29",to:"2028-03-01",cursor:"a+/=&",size:10};
  for (const [name, resource] of [["paymentList","payments"],["refundList","refunds"]]) {
    const spec = requestFor(registry[name], actor, {query});
    await gateway(spec,"test-only");
    const call = calls.at(-1);
    assert.equal(call.url,internal+"/api/admin/payment/"+resource+"?from=2028-02-29&to=2028-03-01&cursor=a%2B%2F%3D%26&size=10");
    assert.equal(call.method,"GET");
    assert.equal(call.body,undefined);
    assert.equal(call.cache,"no-store");
    assert.deepEqual([...call.headers.keys()].sort(),["accept","authorization"]);
  }
  assert.equal(calls.length,2);
});
