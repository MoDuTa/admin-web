/* eslint-disable @typescript-eslint/no-require-imports */
// Optional real-browser QA. Uses isolated contexts; never changes a user's Chrome profile.
// MODUTA_PLAYWRIGHT_PATH=/absolute/path/to/playwright node scripts/review-browser-regression.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs/promises");
const os = require("node:os");
const { spawn } = require("node:child_process");
const { chromium } = require(process.env.MODUTA_PLAYWRIGHT_PATH || "playwright");
const root = path.resolve(__dirname, "..");
const baseURL = process.env.MODUTA_QA_URL || "http://127.0.0.1:3107";
const output = process.env.MODUTA_QA_DIR || path.join(os.tmpdir(), "moduta-review7-browser");
const results = [];
let browser;
let server;
let serverLog = "";

async function ensureServer() {
  const alive = () => fetch(baseURL + "/login", { signal: AbortSignal.timeout(2000) }).then(response => response.ok).catch(() => false);
  if (await alive()) return;
  const address = new URL(baseURL);
  if (!["127.0.0.1", "localhost"].includes(address.hostname)) throw new Error("Start the specified test server before running QA.");
  server = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "--hostname", address.hostname, "--port", address.port || "3107"], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  for (const stream of [server.stdout, server.stderr]) stream.on("data", chunk => { serverLog += chunk.toString(); });
  const until = Date.now() + 60000;
  while (Date.now() < until) {
    if (server.exitCode !== null) throw new Error("Test server exited: " + serverLog);
    if (await alive()) return;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error("Test server did not become ready: " + serverLog);
}

async function login(page, id, password = "1234") {
  await page.goto("/login");
  await page.getByLabel("관리자 ID", { exact: true }).fill(id);
  await page.getByLabel("비밀번호", { exact: true }).fill(password);
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await page.waitForURL(url => url.pathname !== "/login");
  await page.locator("h1").first().waitFor();
}

async function test(name, check) {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
  context.setDefaultTimeout(15000);
  const page = await context.newPage();
  const pageErrors = [];
  context.on("page", child => child.on("pageerror", error => pageErrors.push(error.message)));
  page.on("pageerror", error => pageErrors.push(error.message));
  const started = Date.now();
  let failure;
  let deadline;
  try {
    await Promise.race([check({ context, page }), new Promise((_, reject) => {
      deadline = setTimeout(() => reject(new Error("Browser scenario exceeded 45 seconds")), 45000);
    })]);
    assert.deepEqual(pageErrors, [], "Unhandled browser error");
  }
  catch (error) { failure = error.stack || error.message; }
  finally { clearTimeout(deadline); }
  const screenshot = `${String(results.length + 1).padStart(2, "0")}-${failure ? "failed" : "passed"}.png`;
  try { await page.screenshot({ path: path.join(output, screenshot), fullPage: true }); } catch { /* Preserve the primary failure. */ }
  results.push({ name, result: failure ? "FAIL" : "PASS", durationMs: Date.now() - started, screenshot, ...(failure ? { failure } : {}) });
  console.log(results.at(-1).result, name);
  if (failure) console.error(failure);
  await fs.writeFile(path.join(output, "results.json"), JSON.stringify({ node: process.version, baseURL, results }, null, 2));
  await context.close();
}

async function main() {
  await fs.mkdir(output, { recursive: true });
  await ensureServer();
  const executablePath = process.env.MODUTA_CHROME_PATH || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });

  await test("검색 0건에서 계정 변경 차단; 신규 발급 진입과 포커스 복원 유지", async ({ page }) => {
    await login(page, "sd.operator");
    await page.goto("/seoul/accounts");
    const before = await page.getByRole("table", { name: "담당자 목록" }).innerText();
    await page.getByRole("searchbox").fill("no-such-account-review7");
    await page.getByText("검색 조건에 맞는 항목이 없습니다.").waitFor();
    assert.equal(await page.getByRole("button", { name: "계정 사용 중지", exact: true }).isDisabled(), true);
    assert.equal(await page.getByRole("button", { name: "임시 비밀번호 재발급", exact: true }).isDisabled(), true);
    const opener = page.getByRole("button", { name: "담당자 계정 발급", exact: true });
    await opener.click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await opener.evaluate(element => element === document.activeElement), true);
    await page.getByRole("searchbox").fill("");
    assert.equal(await page.getByRole("table", { name: "담당자 목록" }).innerText(), before);
    assert.equal(await page.evaluate(() => localStorage.getItem("moduta.workspace.v2")), null);
  });

  await test("예외별 증빙: 해제 신고 시각/반납 잠금 시각, 증빙 없는 건 확정 차단", async ({ page }) => {
    await login(page, "sd.operator");
    await page.goto("/seoul/exceptions");
    await page.getByRole("button", { name: "EX-1203-001", exact: true }).click();
    await page.getByRole("button", { name: "예외 보정 검토", exact: true }).click();
    let dialog = page.getByRole("dialog");
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /12\.03 08:14:26/);
    assert.doesNotMatch(await dialog.innerText(), /실제 잠금 시각|08:19:12/);
    await dialog.getByRole("button", { name: "보정 확정", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    const row = page.getByRole("row").filter({ has: page.getByRole("button", { name: "EX-1203-001", exact: true }) });
    assert.match(await row.innerText(), /처리 완료/);
    await page.getByRole("button", { name: "EX-1203-002", exact: true }).click();
    await page.getByRole("button", { name: "예외 보정 검토", exact: true }).click();
    dialog = page.getByRole("dialog");
    assert.match(await dialog.innerText(), /실제 잠금 시각/);
    assert.match(await dialog.innerText(), /12\.03 08:19:12/);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "EX-1202-010", exact: true }).click();
    await page.getByRole("button", { name: "예외 보정 검토", exact: true }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByRole("alert").waitFor();
    assert.equal(await dialog.getByRole("button", { name: "보정 확정", exact: true }).isDisabled(), true);
    assert.match(await dialog.getByRole("alert").innerText(), /필수 증빙/);
  });

  await require("./review-browser-redistribution.cjs")({ test, assert, login });
  await require("./review-browser-auth.cjs")({ test, assert, login });

  await test("재고 대여소 전환은 차트 표본과 설명을 함께 변경", async ({ page }) => {
    await login(page, "sd.operator");
    await page.goto("/seoul/inventory");
    const before = await page.getByRole("img", { name: /^재고 추이:/ }).getAttribute("aria-label");
    await page.getByLabel("성수역 2번 출구", { exact: true }).selectOption("뚝섬역 5번 출구");
    const after = await page.getByRole("img", { name: /^재고 추이:/ }).getAttribute("aria-label");
    assert.notEqual(before, after);
    await page.getByText("뚝섬역 5번 출구 · 거치대 20개", { exact: true }).waitFor();
    await page.getByText(/10시 재고 부족이 예상됩니다/).waitFor();
  });

  await test("390px 모바일 메뉴 포커스·복원과 지표 2열", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, "platform.ops");
    await page.goto("/platform/traffic");
    const opener = page.getByRole("button", { name: "메뉴 열기", exact: true });
    await opener.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("dialog", { name: "운영 메뉴" });
    await menu.waitFor();
    assert.equal(await menu.evaluate(element => element.contains(document.activeElement)), true);
    for (let index = 0; index < 12; index++) {
      await page.keyboard.press("Tab");
      assert.equal(await menu.evaluate(element => element.contains(document.activeElement)), true);
    }
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    assert.equal(await opener.evaluate(element => element === document.activeElement), true);
    const columns = await page.locator('[class*="metricStrip"]').first().evaluate(element => getComputedStyle(element).gridTemplateColumns.split(" ").length);
    assert.equal(columns, 2);
    await opener.click();
    await page.getByRole("dialog", { name: "운영 메뉴" }).getByRole("link", { name: "헬스체크", exact: true }).click();
    await page.waitForURL(/\/platform\/health/);
    assert.equal(await opener.getAttribute("aria-expanded"), "false");
  });

  await require("./review-browser-latest.cjs")({ test, assert, login });
}

main().catch(async error => {
  console.error(error.stack || error.message);
  results.push({ name: "Browser/server setup", result: "BLOCKED", failure: error.message });
  process.exitCode = 1;
}).finally(async () => {
  if (browser) await browser.close();
  if (server) server.kill("SIGTERM");
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, "results.json"), JSON.stringify({ node: process.version, baseURL, results }, null, 2));
  if (serverLog) await fs.writeFile(path.join(output, "server.log"), serverLog);
  console.log(`Browser QA: ${results.filter(result => result.result === "PASS").length}/${results.length} passed. Results: ${output}`);
  if (results.some(result => result.result !== "PASS")) process.exitCode = 1;
});
