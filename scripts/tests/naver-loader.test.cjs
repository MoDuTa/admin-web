/* eslint-disable @typescript-eslint/no-require-imports */
require("./load.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const flush = () => new Promise(resolve => setImmediate(resolve));

function browser(t) {
  const scripts = [];
  const requests = [];
  const page = {
    window: {},
    document: {
      createElement: () => ({ remove() { this.removed = true; } }),
      head: { appendChild: script => scripts.push(script) },
    },
    fetch: async (path, options) => {
      requests.push({ path, options });
      return Response.json({ clientId: "test&callback=other" });
    },
  };
  for (const [key, value] of Object.entries(page)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    globalThis[key] = value;
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    });
  }

  delete require.cache[require.resolve("../../src/lib/naver-loader.ts")];
  const loader = require("../../src/lib/naver-loader.ts");
  const callbackName = () => new URL(scripts.at(-1).src).searchParams.get("callback");
  function ready() {
    window.naver = { maps: { Map: class {} } };
    window[callbackName()]();
  }
  return { ...loader, requests, scripts, callbackName, ready };
}

test("서버에서 모듈을 가져와도 DOM과 지도 설정에 접근하지 않음", async () => {
  const { loadNaverMaps, MapLoadError } = require("../../src/lib/naver-loader.ts");
  await assert.rejects(loadNaverMaps(), MapLoadError);
});

test("동시 진입과 재진입에 설정 조회와 SDK 삽입은 한 번이며 공식 비동기 콜백까지 대기", async t => {
  const { loadNaverMaps, requests, scripts, callbackName, ready } = browser(t);
  const first = loadNaverMaps();
  assert.equal(loadNaverMaps(), first);
  await flush();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].path, "/internal/map-config");
  assert.equal(requests[0].options.cache, "no-store");
  assert.equal(scripts.length, 1);
  const url = new URL(scripts[0].src);
  assert.equal(url.origin + url.pathname, "https://oapi.map.naver.com/openapi/v3/maps.js");
  assert.deepEqual([...url.searchParams.keys()], ["ncpKeyId", "callback"]);
  assert.equal(url.searchParams.get("ncpKeyId"), "test&callback=other");
  assert.equal(scripts[0].referrerPolicy, "origin");
  assert.equal(scripts[0].async, true);
  assert.equal(typeof window[callbackName()], "function");
  assert.equal(await Promise.race([first, "pending"]), "pending");
  ready();
  await first;
  assert.equal(window[callbackName()], undefined);
  assert.equal(loadNaverMaps(), first);
  assert.equal(scripts.length, 1);
});

test("미설정·설정 오류·통신 장애를 구분하고 외부 스크립트 없이 재시도 가능", async t => {
  const { loadNaverMaps, scripts, ready } = browser(t);
  const configured = globalThis.fetch;
  for (const clientId of [null, "  "]) {
    globalThis.fetch = async () => Response.json({ clientId });
    await assert.rejects(loadNaverMaps(), { code: "missing" });
  }
  for (const response of [Response.json({}), new Response("{"), new Response(null, { status: 503 })]) {
    globalThis.fetch = async () => response;
    await assert.rejects(loadNaverMaps(), { code: "network" });
  }
  globalThis.fetch = async () => { throw Error("unfiltered failure"); };
  await assert.rejects(loadNaverMaps(), { code: "network", message: "network" });
  assert.equal(scripts.length, 0);
  globalThis.fetch = configured;
  const retry = loadNaverMaps();
  await flush();
  ready();
  await retry;
});

test("SDK 네트워크 오류와 불완전한 SDK는 정리 후 재시도", async t => {
  const { loadNaverMaps, scripts, ready, callbackName } = browser(t);
  const first = loadNaverMaps();
  await flush();
  scripts[0].onerror();
  await assert.rejects(first, { code: "network" });
  assert.equal(scripts[0].removed, true);
  assert.equal(window[callbackName()], undefined);
  const second = loadNaverMaps();
  await flush();
  window.naver = { maps: {} };
  window[callbackName()]();
  await assert.rejects(second, { code: "network" });
  assert.equal(scripts[1].removed, true);
  const retry = loadNaverMaps();
  await flush();
  ready();
  await retry;
});

test("설정 조회가 10초를 넘기면 취소하고 뒤늦은 응답으로 SDK를 삽입하지 않음", async t => {
  const { loadNaverMaps, scripts } = browser(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let signal, release;
  globalThis.fetch = (_, options) => {
    signal = options.signal;
    return new Promise(resolve => { release = resolve; });
  };
  const pending = loadNaverMaps();
  t.mock.timers.tick(10_000);
  await assert.rejects(pending, { code: "timeout" });
  assert.equal(signal.aborted, true);
  release(Response.json({ clientId: "late" }));
  await flush();
  assert.equal(scripts.length, 0);
});

test("SDK 준비 시간 초과 후 재시도에 이전 콜백·인증 오류가 섞이지 않음", async t => {
  const { loadNaverMaps, scripts, ready, callbackName } = browser(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const first = loadNaverMaps();
  await flush();
  const oldCallback = callbackName();
  const oldFailure = window.navermap_authFailure;
  t.mock.timers.tick(10_000);
  await assert.rejects(first, { code: "timeout" });
  assert.equal(window[oldCallback], undefined);
  assert.equal(scripts[0].removed, true);
  const retry = loadNaverMaps();
  await flush();
  assert.notEqual(callbackName(), oldCallback);
  oldFailure();
  ready();
  await retry;
  t.mock.timers.tick(10_000);
  assert.equal(loadNaverMaps(), retry);
});

test("SDK 준비 전 인증 거절은 auth로 분류하고 해제된 구독자는 알리지 않음", async t => {
  const { loadNaverMaps, scripts, onNaverAuthFailure } = browser(t);
  const calls = [];
  const previous = () => calls.push("previous");
  window.navermap_authFailure = previous;
  const unsubscribe = onNaverAuthFailure(() => calls.push("gone"));
  onNaverAuthFailure(() => calls.push("active"));
  const first = loadNaverMaps();
  await flush();
  unsubscribe();
  window.navermap_authFailure();
  await assert.rejects(first, { code: "auth" });
  assert.deepEqual(calls, ["active", "previous"]);
  assert.equal(window.navermap_authFailure, previous);
  assert.equal(scripts[0].removed, true);
});

test("SDK 준비 후 발생한 인증 오류도 알리고 기존 객체가 남아 있어도 설정부터 새로 조회", async t => {
  const { loadNaverMaps, scripts, requests, ready, onNaverAuthFailure } = browser(t);
  let failures = 0;
  const unsubscribe = onNaverAuthFailure(() => { failures++; });
  const first = loadNaverMaps();
  await flush();
  ready();
  await first;
  window.navermap_authFailure();
  unsubscribe();
  assert.equal(failures, 1);
  assert.equal(scripts[0].removed, true);
  const retry = loadNaverMaps();
  await flush();
  assert.equal(requests.length, 2);
  assert.equal(scripts.length, 2);
  ready();
  await retry;
  window.navermap_authFailure();
  assert.equal(failures, 1);
});

test("공식 콜백 직후 생성자 공개가 늦어져도 중복 로드 없이 최초 지도 표시", async t => {
  const { loadNaverMaps, scripts, callbackName } = browser(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const first = loadNaverMaps();
  await flush();
  window[callbackName()]();
  assert.equal(loadNaverMaps(), first);
  t.mock.timers.tick(100);
  window.naver = { maps: { Map: class {} } };
  t.mock.timers.tick(50);
  await first;
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].removed, undefined);
});
