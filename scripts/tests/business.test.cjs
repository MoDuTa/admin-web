/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { roles } = require("../../src/lib/admin/access.ts");
const { menusFor } = require("../../src/lib/admin/navigation.ts");
const { requestFor, tenantSafe } = require("../../src/lib/admin/commands.ts");
const { registry } = require("../../src/lib/admin/registry.ts");
const { gateway } = require("../../src/lib/admin/gateway.ts");
const { requestId } = require("../../src/lib/admin/client.ts");

const actor = roleCode => ({roleCode,sessionType:"NORMAL",tenantId:roleCode.startsWith("TENANT_")?"012":null});
const master = actor("TENANT_MASTER");
const central = actor("CENTRAL_MASTER");
const commands = Object.values(registry);
const previous = Object.fromEntries(Object.entries(registry).filter(([,c]) =>
  /^\/(?:ops|admin|central)\/(?:account|policy|tenant)\//.test(c.path) && !c.path.includes("-reservations")));

const beforePayment = commands.filter(c => !c.path.startsWith("/admin/payment/"));
const baseline = beforePayment.filter(c => !c.path.startsWith("/central/mileage/"));
const original = baseline.filter(c => !c.path.includes("-reservations"));

test("업무 메뉴·직접 경로에 같은 역할표 적용, 7개 역할과 제한된 세션의 명령 범위 확인", () => {
  const national = ["/national/tenants","/national/accounts","/national/terms"];
  const local = ["/seoul/preparation","/seoul/accounts","/seoul/policies"];
  const expected = {
    CENTRAL_MASTER:[23,national], CENTRAL_GENERAL:[10,national],
    TENANT_MASTER:[27,[...local,"/seoul/drivers"]], TENANT_GENERAL:[12,local],
    ROOT:[9,["/platform/accounts"]], ACCOUNT_OPERATOR:[0,[]], BILLING_OPERATOR:[0,[]],
  };
  for (const role of Object.keys(roles)) {
    const [count,paths] = expected[role];
    const profile = actor(role);
    const menu = menusFor(profile).filter(m => ["accounts","policy"].includes(m.view));
    assert.deepEqual(menu.map(m => m.path).sort(), [...paths].sort());
    assert.equal(Object.values(previous).filter(c => c.roles.includes(role)).length, count);
    const totals = {CENTRAL_MASTER:30,CENTRAL_GENERAL:13,TENANT_MASTER:57,TENANT_GENERAL:41,
      ROOT:14,ACCOUNT_OPERATOR:0,BILLING_OPERATOR:0};
    assert.equal(original.filter(c => c.roles.includes(role)).length, totals[role]);
    const added = role === "CENTRAL_MASTER" ? 6 : role === "TENANT_MASTER" ? 3 : 0;
    assert.equal(baseline.filter(c => c.roles.includes(role)).length, totals[role] + added);
    const mileage = role === "CENTRAL_MASTER" ? 5 : role === "CENTRAL_GENERAL" ? 2 : 0;
    assert.equal(beforePayment.filter(c => c.roles.includes(role)).length, totals[role] + added + mileage);
    const payments = role === "TENANT_MASTER" || role === "TENANT_GENERAL";
    assert.equal(commands.filter(c => c.roles.includes(role)).length, totals[role] + added + mileage + (payments ? 2 : 0));
    assert.deepEqual(menusFor(profile).filter(m => m.view === "payment").map(m => m.path),
      payments ? ["/seoul/transactions"] : []);
    assert.deepEqual(menusFor(profile).filter(m => m.view === "mileage").map(m => m.path),
      mileage ? ["/national/budget","/national/mileage-rules"] : []);
    for (const cmd of commands) {
      if (!cmd.roles.includes(role)) assert.throws(() => requestFor(cmd,profile,{}),{status:403});
      for (const sessionType of ["FIRST_CHANGE_RESTRICTED","READY_CHECK_PENDING"]) {
        const limited = {...profile,sessionType};
        assert.equal(menusFor(limited).length,0);
        assert.throws(() => requestFor(cmd,limited,{}),{status:403});
      }
    }
  }
});

test("기존 계정·정책·지자체 및 자산 업무 보존, 117개 명령에 115개 업무 경로만 허용하고 인증·시민·미구현 명령은 제외", () => {
  assert.ok(Object.isFrozen(registry));
  assert.equal(original.length,101);
  assert.equal(baseline.length,110);
  assert.equal(beforePayment.length,115);
  assert.equal(commands.length,117);
  assert.equal(Object.keys(previous).length,59);
  assert.equal(new Set(Object.values(previous).map(c => c.method+" "+c.path)).size,59);
  assert.equal(new Set(original.map(c => c.method+" "+c.path)).size,99);
  assert.equal(new Set(baseline.map(c => c.method+" "+c.path)).size,108);
  assert.equal(new Set(beforePayment.map(c => c.method+" "+c.path)).size,113);
  assert.equal(new Set(commands.map(c => c.method+" "+c.path)).size,115);
  assert.deepEqual(commands.filter(c => c.path.startsWith("/admin/payment/")).map(c => c.method+" "+c.path).sort(),
    ["GET /admin/payment/payments","GET /admin/payment/refunds"]);
  assert.deepEqual(Object.keys(registry).filter(k => registry[k].idempotent).sort(),
    ["bikeBind","bikeBlock","bikeCreate","centerCreate","ownActivationSubmit","policySave","productSave","stationCreate","tenantCreate","termsSave"]);
  for (const cmd of commands) {
    assert.match(cmd.path,/^\/(?:ops|admin|central)\/(?:account|policy|tenant|bike|station|field-ops|report|simulator|mileage|payment)\//);
    if (cmd.path.startsWith("/central/mileage/") || cmd.path.startsWith("/admin/payment/") ||
        Object.values(previous).includes(cmd) || cmd.path.includes("-reservations") || cmd.path.startsWith("/ops/")) assert.equal(cmd.region,undefined);
    else assert.equal(cmd.region, cmd.path.startsWith("/central/") ? "select" : "own");
    if (cmd.fields || cmd.query) assert.equal(typeof cmd.validate,"function");
  }
  for (const name of ["__proto__","session","login","ready","driverStop","stationApprove","simulatorWrite","rentalHistory","taskAssign"])
    assert.equal(Object.hasOwn(registry,name),false);
});

test("등록되지 않은 필드, 지자체 변경, 잘못된 상세·요청 번호를 전송 전에 차단", () => {
  const key = requestId();
  for (const input of [{key},{method:"DELETE"},{path:"/me/account"},{headers:{}},{params:{extra:"x"}},
    {query:{unknown:""}},{body:{}},{tenantId:"008"},{query:{tenantId:"008"}}])
    assert.throws(() => requestFor(registry.adminStaffList,master,input));
  for (const [cmd,param] of [["adminStaffDetail","accountId"],["driverDetail","driverId"],["ownActivationDetail","requestId"]]) {
    for (const value of ["x","../test","%2F","",null,42,key.slice(0,14)+"4"+key.slice(15)])
      assert.throws(() => requestFor(registry[cmd],master,{params:{[param]:value}}),{status:400});
    assert.ok(requestFor(registry[cmd],master,{params:{[param]:key}}).path.endsWith("/"+key));
  }
  assert.equal(tenantSafe([{profile:{tenantId:"012"}},{profile:{tenantId:"008"}}],"012"),false);
  assert.equal(tenantSafe([{tenantId:"012",name:"담당자"}],"012"),true);
});

test("업무 Gateway는 외부 /api 한 번과 인코딩된 커서만 사용하고 지역 라우팅 헤더를 추가하지 않음", async t => {
  const original = process.env.MODUTA_GATEWAY_URL;
  const local = process.env.ADMIN_WEB_LOCAL_MODE;
  t.after(() => {
    if (original === undefined) delete process.env.MODUTA_GATEWAY_URL;
    else process.env.MODUTA_GATEWAY_URL = original;
    if (local === undefined) delete process.env.ADMIN_WEB_LOCAL_MODE;
    else process.env.ADMIN_WEB_LOCAL_MODE = local;
  });
  process.env.MODUTA_GATEWAY_URL = "http://gateway.central:8080";
  process.env.ADMIN_WEB_LOCAL_MODE = "false";
  const mock = t.mock.method(globalThis,"fetch",async (url,init) => {
    assert.equal(url, "http://gateway.central:8080/api/central/account/admins?tenantId=012&cursor=a%2B%2F%3D%26");
    assert.equal(init.method,"GET");
    assert.equal(init.cache,"no-store");
    assert.deepEqual([...init.headers.keys()].sort(),["accept","authorization"]);
    return Response.json({data:[],page:{nextCursor:null,size:10}});
  });
  const spec = requestFor(registry.centralStaffList,central,{query:{tenantId:"012",cursor:"a+/=&"}});
  assert.equal(spec.filterTenant,"012");
  await gateway(spec,"test-only");
  assert.equal(mock.mock.callCount(),1);
});
