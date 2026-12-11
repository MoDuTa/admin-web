/* eslint-disable @typescript-eslint/no-require-imports */
// Official platform Figma 308:7133: real-browser QA. Uses isolated contexts; never changes a user's Chrome profile.
// MODUTA_PLAYWRIGHT_PATH=/absolute/path/to/playwright node scripts/platform-monitoring-browser.cjs
// Add --smoke to check only overview + uptime (including 1440×900 captures).
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs/promises");
const os = require("node:os");
const { spawn, spawnSync } = require("node:child_process");
const { chromium } = require(process.env.MODUTA_PLAYWRIGHT_PATH || "playwright");
const root = path.resolve(__dirname, "..");
const baseURL = process.env.MODUTA_QA_URL || "http://127.0.0.1:3107";
const output = process.env.MODUTA_QA_DIR || path.join(os.tmpdir(), "moduta-platform-official-browser");
const figmaDirectory = process.env.MODUTA_FIGMA_DIR || '/private/tmp/moduta-platform-official';
const smokeOnly = process.argv.includes('--smoke');
const expectedResponseSeries = {
  '15': {
    all: [154, 158, 161, 164, 170, 178, 194, 202, 218, 286, 251, 241, 226, 208, 192, 184],
    payment: [122, 130, 143, 139, 147, 160, 181, 175, 218, 286, 251, 232, 219, 188, 176, 168],
  },
  '60': {
    all: [178, 185, 192, 201, 209, 228, 242, 268, 318, 294, 271, 249, 232],
    payment: [164, 172, 181, 176, 190, 214, 242, 268, 318, 294, 271, 249, 232],
  },
};
const results = [];
let serverProcesses = [];
let browser;
let server;
let serverLog = "";

async function assertServerWorktree() {
  const address = new URL(baseURL);
  if (process.platform !== 'darwin' || !['127.0.0.1', 'localhost'].includes(address.hostname)) return;
  const listeners = spawnSync('lsof', ['-nP', `-iTCP:${address.port || '80'}`, '-sTCP:LISTEN', '-Fp'], { encoding: 'utf8' });
  if (listeners.error || ![0, 1].includes(listeners.status) || listeners.stderr) {
    throw new Error(`Cannot verify test server worktree: ${listeners.error?.message || listeners.stderr}`);
  }
  const expected = await fs.realpath(root);
  serverProcesses = [];
  for (const match of listeners.stdout.matchAll(/^p(\d+)$/gm)) {
    const pid = match[1];
    const info = spawnSync('lsof', ['-a', '-p', pid, '-d', 'cwd', '-Fn'], { encoding: 'utf8' });
    const cwd = info.stdout?.match(/^n(.+)$/m)?.[1];
    if (info.error || info.status !== 0 || !cwd) throw new Error(`Cannot verify cwd of test server PID ${pid}`);
    serverProcesses.push({ pid, cwd });
    if (await fs.realpath(cwd) !== expected) {
      throw new Error(`Wrong worktree at ${baseURL}: PID ${pid} runs ${cwd}; expected ${expected}. Server left running. Use a free port (e.g. 3107) from the expected worktree.`);
    }
  }
}

function report() {
  return { node: process.version, root, baseURL, mode: smokeOnly ? 'overview-uptime' : 'full', planned: smokeOnly ? 2 : 12, executed: results.filter(result => result.result !== 'BLOCKED').length, serverProcesses, results };
}

async function ensureServer() {
  // A successful /login response alone does not prove this worktree is served.
  await assertServerWorktree();
  const alive = () => fetch(baseURL + "/login", { signal: AbortSignal.timeout(2000) }).then(response => response.ok).catch(() => false);
  if (await alive()) return;
  const address = new URL(baseURL);
  if (!["127.0.0.1", "localhost"].includes(address.hostname)) throw new Error("Start the specified test server before running QA.");
  server = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "--hostname", address.hostname, "--port", address.port || "3107"], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  for (const stream of [server.stdout, server.stderr]) stream.on("data", chunk => { serverLog += chunk.toString(); });
  const until = Date.now() + 60000;
  while (Date.now() < until) {
    if (server.exitCode !== null) throw new Error("Test server exited: " + serverLog);
    if (await alive()) { await assertServerWorktree(); return; }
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
  await fs.writeFile(path.join(output, "results.json"), JSON.stringify(report(), null, 2));
  await context.close();
}

async function expectText(locator, expression) {
  await locator.filter({ hasText: expression }).waitFor();
  assert.match(await locator.innerText(), expression);
}
async function checkNoOverflow(page) {
  const size = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
  assert.ok(size.document <= size.viewport + 1 && size.body <= size.viewport + 1, JSON.stringify(size));
  const cards = await page.locator('main section').evaluateAll(elements => elements.map(element => ({ left: element.getBoundingClientRect().left, right: element.getBoundingClientRect().right, background: getComputedStyle(element).backgroundColor })));
  for (const card of cards) assert.ok(card.left >= 0 && card.right <= size.viewport + 1, JSON.stringify(card));
  assert.ok(cards.every(card => !['rgb(11, 33, 27)', 'rgb(7, 38, 30)'].includes(card.background)), 'No old dark cards');
}
async function saveComparison(name) {
  const reference = path.join(figmaDirectory, `figma-${name}.png`);
  let figma;
  try { figma = await fs.readFile(reference); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  const actual = await fs.readFile(path.join(output, `1440-${name}.png`));
  const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>정식 Figma / 실제 브라우저 ${name}</title><style>body{margin:20px;background:#edf2ed;font-family:sans-serif;color:#203b32}.comparison{display:grid;grid-template-columns:1440px 1440px;gap:24px}figure{margin:0}figcaption{padding:12px;background:white}img{display:block;width:1440px;height:auto}header{margin-bottom:16px}</style><header>왼쪽: Figma 정식 원본 · 오른쪽: 실제 1440×900 브라우저 캡처 (하단은 스크롤)</header><div class="comparison"><figure><figcaption>Figma ${name === 'overview' ? '308:7134' : '308:8230'}</figcaption><img alt="Figma 정식 원본" src="data:image/png;base64,${figma.toString('base64')}"></figure><figure><figcaption>브라우저 1440×900</figcaption><img alt="실제 브라우저" src="data:image/png;base64,${actual.toString('base64')}"></figure></div></html>`;
  await fs.writeFile(path.join(output, `compare-${name}.html`), html);
}
async function chooseFilter(page, name, option) {
  await page.getByRole('button', { name, exact: true }).click();
  const menu = page.getByRole('menu', { name, exact: true });
  await menu.waitFor();
  const bounds = await menu.boundingBox();
  const viewport = page.viewportSize();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= viewport.width + 1, 'Filter popup stays inside viewport');
  await menu.getByRole('menuitemradio', { name: option, exact: true }).click();
  await menu.waitFor({ state: 'hidden' });
}
async function checkResponseChart(page, range, service, title = '응답시간 추이') {
  const expected = expectedResponseSeries[range][service];
  const card = page.getByRole('region', { name: title, exact: true });
  const chart = card.locator('[data-chart="응답시간 추이"]');
  await page.waitForFunction(({ title, expected }) => document.querySelector(`section[aria-label="${title}"] [data-chart="응답시간 추이"]`)?.getAttribute('data-series') === JSON.stringify([expected]), { title, expected });
  const series = JSON.parse(await chart.getAttribute('data-series'));
  assert.deepEqual(series, [expected], `${range}/${service}: response samples`);
  assert.equal(await card.locator('strong').innerText(), `최대 ${Math.max(...series[0])} ms`);
  const text = await card.innerText();
  assert.ok(text.includes(`${range === '60' ? 5 : 1}분 단위`));
  assert.ok(text.includes(service === 'payment' ? '결제 서비스 P95' : '서비스별 P95 중 최댓값'));
  const points = (await chart.locator('polyline').getAttribute('points')).split(' ').map(point => point.split(',').map(Number));
  assert.deepEqual(points, expected.map((value, index) => [index * 600 / (expected.length - 1), 130 - value / Math.max(320, ...expected) * 124]));
  return series[0];
}
async function main() {
  await fs.mkdir(output, { recursive: true });
  await ensureServer();
  const executablePath = process.env.MODUTA_CHROME_PATH || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined);
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });

  await test('정식 운영 개요: 로그인·직접 진입·새로고침, 첫 줄 2카드와 바로 아래 5지표', async ({ page }) => {
    await login(page, 'platform.ops');
    assert.equal(new URL(page.url()).pathname, '/platform');
    async function checkOverview() {
      await page.getByRole('heading', { name: '운영 개요', exact: true }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.getByRole('heading', { name: /^(서비스 모니터링|결제 성능)$/ }).count(), 0);
      const sidebar = page.locator('aside');
      assert.equal(await sidebar.count(), 1);
      assert.equal((await sidebar.boundingBox()).width, 216);
      assert.equal(await page.getByRole('navigation', { name: '주 내비게이션' }).getByRole('link', { name: '운영 개요', exact: true }).getAttribute('aria-current'), 'page');
      const incident = page.getByRole('region', { name: '현재 장애', exact: true });
      const health = page.getByRole('region', { name: '도시별 헬스체크', exact: true });
      const strip = page.getByRole('region', { name: '주요 지표', exact: true });
      const [left, right, metrics] = await Promise.all([incident.boundingBox(), health.boundingBox(), strip.boundingBox()]);
      assert.ok(left && right && metrics, 'Both cards and metrics are rendered');
      assert.ok(Math.abs(left.y - right.y) <= 1, 'Incident and city health share the first row');
      assert.ok(left.x + left.width < right.x && left.width > right.width, 'Incident is the wider left card');
      const gap = metrics.y - Math.max(left.y + left.height, right.y + right.height);
      assert.ok(gap >= 0 && gap <= 24, `Metrics immediately follow the cards: gap=${gap}`);
      assert.ok(metrics.y + metrics.height <= 900, 'All five metrics are in the initial viewport');
      const items = await strip.locator(':scope > *').evaluateAll(elements => elements.map(element => {
        const bounds = element.getBoundingClientRect();
        return { x: bounds.x, y: bounds.y, width: bounds.width };
      }));
      assert.equal(items.length, 5);
      for (const item of items) assert.ok(Math.abs(item.y - items[0].y) <= 1 && item.width > 0, 'Five metrics occupy one row');
      assert.equal(await strip.evaluate(element => element.previousElementSibling?.contains(document.querySelector('section[aria-label="현재 장애"]')) && element.previousElementSibling?.contains(document.querySelector('section[aria-label="도시별 헬스체크"]'))), true);
      await checkNoOverflow(page);
    }
    await checkOverview();
    await page.goto('/platform');
    await checkOverview();
    await page.reload();
    await checkOverview();
    await page.screenshot({ path: path.join(output, '1440-overview.png'), fullPage: false });
  });

  await test('정식 운영시간: 메뉴·직접 진입·새로고침 후 일별 장애시간 카드와 차트의 흰 배경', async ({ page }) => {
    await login(page, 'platform.ops');
    await page.getByRole('navigation', { name: '주 내비게이션' }).getByRole('link', { name: '운영시간', exact: true }).click();
    await page.waitForURL('**/platform/uptime');
    async function checkUptime() {
      await page.getByRole('heading', { name: '지자체별 운영시간', exact: true }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      const card = page.getByRole('region', { name: '일별 장애시간', exact: true });
      assert.equal(await card.evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(255, 255, 255)');
      const chart = card.locator('[data-chart="일별 장애시간"]');
      await chart.getByRole('img', { name: /^일별 장애시간/ }).waitFor();
      const surfaces = await chart.locator('svg').evaluate(svg => {
        const result = [];
        for (let element = svg; element; element = element.parentElement) {
          const style = getComputedStyle(element);
          result.push({ tag: element.tagName, background: style.backgroundColor, image: style.backgroundImage });
          if (element.matches('section')) break;
        }
        return result;
      });
      for (const surface of surfaces) {
        assert.ok(['rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)'].includes(surface.background), JSON.stringify(surface));
        assert.equal(surface.image, 'none', 'No background image covers the white chart card');
      }
      const fills = await chart.locator('svg rect').evaluateAll(elements => elements.map(element => getComputedStyle(element).fill));
      assert.ok(fills.length > 0, 'Outage bars are rendered');
      assert.ok(fills.every(fill => ['rgb(75, 119, 103)', 'rgb(113, 130, 149)'].includes(fill)), 'SVG uses the green/blue series without an old dark backdrop');
      assert.equal(await page.getByRole('navigation', { name: '주 내비게이션' }).getByRole('link', { name: '운영시간', exact: true }).getAttribute('aria-current'), 'page');
      assert.equal(await page.locator('aside').count(), 1);
      await checkNoOverflow(page);
    }
    await checkUptime();
    await page.goto('/platform/uptime');
    await checkUptime();
    await page.reload();
    await checkUptime();
    await page.screenshot({ path: path.join(output, '1440-uptime.png'), fullPage: false });
  });

  if (smokeOnly) return;

  await test('로그인 → 운영 개요 → 서울 장애 상세 → 뒤로가기', async ({ page }) => {
    await login(page, 'platform.ops');
    assert.equal(new URL(page.url()).pathname, '/platform');
    await page.getByRole('heading', { name: '운영 개요', exact: true }).waitFor();
    assert.equal(await page.locator('aside').count(), 1, 'Exactly one shared sidebar');
    assert.equal(await page.locator('aside').evaluate(element => element.getBoundingClientRect().width), 216);
    assert.equal(await page.locator('aside').evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(230, 239, 234)');
    assert.deepEqual(await page.getByRole('navigation', { name: '주 내비게이션' }).getByRole('link').allTextContents(), ['운영 개요', '운영시간', '헬스체크', '트래픽', '서킷 브레이커', '장애 이력']);
    await page.getByRole('link', { name: '장애 기록 보기', exact: true }).click();
    await page.waitForURL('**/platform/incidents');
    await page.getByRole('heading', { name: '장애 및 복구 상세', exact: true }).waitFor();
    await expectText(page.getByRole('table', { name: '감지부터 복구까지' }), /10:28:42/);
    await checkResponseChart(page, '15', 'payment', '결제 응답시간');
    assert.equal(await page.getByRole('navigation', { name: '주 내비게이션' }).getByRole('link', { name: '장애 이력', exact: true }).getAttribute('aria-current'), 'page');
    await page.goBack();
    await page.getByRole('heading', { name: '운영 개요', exact: true }).waitFor();
    await page.reload();
    await page.getByRole('heading', { name: '운영 개요', exact: true }).waitFor();
  });

  await test('왼쪽 메뉴 6개: URL·경로·선택 일치와 고정 위치', async ({ page }) => {
    await login(page, 'platform.ops');
    const navigation = page.getByRole('navigation', { name: '주 내비게이션' });
    const routes = [['운영 개요', '/platform'], ['운영시간', '/platform/uptime'], ['헬스체크', '/platform/health'], ['트래픽', '/platform/traffic'], ['서킷 브레이커', '/platform/circuit'], ['장애 이력', '/platform/incidents']];
    const original = await navigation.boundingBox();
    for (const [label, route] of routes) {
      await navigation.getByRole('link', { name: label, exact: true }).click();
      await page.waitForURL(url => url.pathname === route);
      await page.locator('main h1').waitFor();
      assert.equal(await navigation.getByRole('link', { name: label, exact: true }).getAttribute('aria-current'), 'page');
      assert.match(await page.locator('header').innerText(), new RegExp(label));
      const bounds = await navigation.boundingBox();
      assert.equal(bounds.x, original.x); assert.equal(bounds.y, original.y);
    }
  });

  await test('개요 도시 행 → 서울/대전 헬스체크, 전체 탭과 URL 복원', async ({ page }) => {
    await login(page, 'platform.ops');
    const health = page.getByRole('region', { name: '도시별 헬스체크', exact: true });
    await health.getByRole('link', { name: /서울특별시/ }).click();
    await page.waitForURL('**/platform/health?region=seoul');
    assert.equal(await page.getByRole('button', { name: '지자체 선택', exact: true }).getAttribute('data-value'), 'seoul');
    await expectText(page.getByRole('region', { name: '주요 지표' }), /120,832회/);
    await expectText(page.getByRole('table', { name: '서비스별 검사 현황' }), /실패 포함/);
    await page.goBack();
    await health.getByRole('link', { name: /대전광역시/ }).click();
    await page.waitForURL('**/platform/health?region=daejeon');
    await expectText(page.getByRole('region', { name: '주요 지표' }), /120,904회/);
    assert.doesNotMatch(await page.getByRole('table', { name: '서비스별 검사 현황' }).innerText(), /실패 포함/);
    await page.reload();
    await page.getByRole('heading', { name: '헬스체크', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: '지자체 선택', exact: true }).getAttribute('data-value'), 'daejeon');
    await page.getByRole('button', { name: '전체', exact: true }).click();
    await expectText(page.getByRole('region', { name: '주요 지표' }), /241,736회/);
    await page.goBack();
    await expectText(page.getByRole('region', { name: '주요 지표' }), /120,904회/);
    assert.equal(await page.getByRole('button', { name: '대전', exact: true }).getAttribute('aria-pressed'), 'true');
  });

  await test('트래픽 4개 조합: 선택값·지표·차트·표와 뒤로가기/새로고침 일치', async ({ page }) => {
    await login(page, 'platform.ops');
    await page.getByRole('navigation', { name: '주 내비게이션' }).getByRole('link', { name: '트래픽', exact: true }).click();
    const strip = page.getByRole('region', { name: '주요 지표' });
    const table = page.getByRole('table', { name: '서비스별 트래픽' });
    const combinations = [
      { range: '15', service: 'all', requests: '38,340건', average: '42.6 RPS', p95: '286 ms' },
      { range: '15', service: 'payment', requests: '5,760건', average: '6.4 RPS', p95: '286 ms', filter: ['서비스 선택', '결제'] },
      { range: '60', service: 'payment', requests: '18,480건', average: '5.1 RPS', p95: '306 ms', filter: ['조회 기간', '최근 1시간'] },
      { range: '60', service: 'all', requests: '133,200건', average: '37.0 RPS', p95: '306 ms', filter: ['서비스 선택', '전체 서비스'] },
    ];
    async function checkTraffic({ range, service, requests, average, p95 }) {
      await page.waitForURL(url => url.pathname === '/platform/traffic' && (url.searchParams.get('range') || '15') === range && (url.searchParams.get('service') || 'all') === service);
      await expectText(strip, new RegExp(requests));
      for (const value of [average, p95]) assert.ok((await strip.innerText()).includes(value));
      assert.equal(await page.getByRole('button', { name: '조회 기간', exact: true }).getAttribute('data-value'), range);
      assert.equal(await page.getByRole('button', { name: '서비스 선택', exact: true }).getAttribute('data-value'), service);
      assert.equal(await table.getByRole('row').count(), service === 'all' ? 7 : 2);
      assert.ok((await table.innerText()).includes(p95));
      if (service === 'payment') assert.ok((await table.innerText()).includes(requests));
      const responses = await checkResponseChart(page, range, service);
      const requestsSeries = await page.locator(`[data-chart="${service === 'payment' ? '결제 요청량' : '전체 요청량'}"]`).getAttribute('data-series');
      return { responses, requestsSeries };
    }
    const snapshots = [];
    for (const combination of combinations) {
      if (combination.filter) await chooseFilter(page, ...combination.filter);
      const snapshot = await checkTraffic(combination);
      if (snapshots.length) {
        assert.notDeepEqual(snapshot.responses, snapshots.at(-1).responses);
        assert.notEqual(snapshot.requestsSeries, snapshots.at(-1).requestsSeries);
      }
      snapshots.push(snapshot);
      await page.reload();
      assert.deepEqual(await checkTraffic(combination), snapshot);
    }
    assert.equal(new Set(snapshots.map(snapshot => JSON.stringify(snapshot.responses))).size, 4);
    await page.getByRole('navigation', { name: '주 내비게이션' }).getByRole('link', { name: '장애 이력', exact: true }).click();
    await page.waitForURL('**/platform/incidents');
    for (let index = combinations.length - 1; index >= 0; index--) {
      await page.goBack();
      assert.deepEqual(await checkTraffic(combinations[index]), snapshots[index]);
    }
  });

  const states = [
    ['/platform', '운영 개요'], ['/platform/incidents', '장애 및 복구 상세'], ['/platform/uptime', '지자체별 운영시간'],
    ['/platform/health', '헬스체크'], ['/platform/health?region=seoul', '헬스체크'], ['/platform/health?region=daejeon', '헬스체크'],
    ['/platform/traffic', '트래픽 분석'], ['/platform/traffic?service=payment', '트래픽 분석'],
    ['/platform/traffic?range=60', '트래픽 분석'], ['/platform/traffic?range=60&service=payment', '트래픽 분석'], ['/platform/circuit', '서킷 브레이커'],
  ];
  for (const width of [1440, 1280, 390]) await test(`${width}px: 11상태 직접 URL, 밝은 차트, 표 스크롤, 마지막 카드 접근`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await login(page, 'platform.ops');
    for (const [index, [url, title]] of states.entries()) {
      await page.goto(url);
      await page.getByRole('heading', { name: title, exact: true }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      await checkNoOverflow(page);
      const chartColors = await page.locator('[data-chart] svg polyline').evaluateAll(elements => elements.map(element => element.getAttribute('stroke')));
      for (const color of chartColors) assert.ok(['#4B7767', '#718295'].includes(color), color);
      const tableAccess = await page.locator('[data-slot="table-container"]').evaluateAll(elements => elements.map(element => {
        element.scrollLeft = element.scrollWidth;
        return { overflow: getComputedStyle(element).overflowX, reached: element.scrollLeft + element.clientWidth >= element.scrollWidth - 1 };
      }));
      for (const table of tableAccess) assert.ok(table.overflow === 'auto' && table.reached);
      if (width === 1440 && ['/platform', '/platform/traffic'].includes(url)) {
        await page.evaluate(() => window.scrollTo(0, 0));
        const name = url === '/platform' ? 'overview' : 'traffic';
        await page.screenshot({ path: path.join(output, `1440-${name}.png`), fullPage: false });
        await saveComparison(name);
      }
      await page.locator('main section').last().scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(output, `${width}-${index + 1}.png`), fullPage: true });
    }
    if (width === 390) {
      const opener = page.getByRole('button', { name: '메뉴 열기', exact: true });
      await opener.click();
      const menu = page.getByRole('dialog', { name: '운영 메뉴' });
      await menu.waitFor();
      assert.equal(await menu.evaluate(element => element.contains(document.activeElement)), true);
      assert.equal(await menu.getByRole('link', { name: '서킷 브레이커', exact: true }).getAttribute('aria-current'), 'page');
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'hidden' });
      assert.equal(await opener.evaluate(element => element === document.activeElement), true);
      await opener.click();
      await menu.getByRole('link', { name: '운영 개요', exact: true }).click();
      await page.waitForURL('**/platform');
      assert.equal(await opener.getAttribute('aria-expanded'), 'false');
      await opener.click();
      assert.equal(await menu.getByRole('link', { name: '운영 개요', exact: true }).getAttribute('aria-current'), 'page');
      await page.keyboard.press('Escape');
    }
  });
  await test('390px: 필터 팝업 조작·Escape·포커스 복원', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'platform.ops');
    await page.goto('/platform/traffic');
    await chooseFilter(page, '조회 기간', '최근 1시간');
    await chooseFilter(page, '서비스 선택', '결제');
    await expectText(page.getByRole('region', { name: '주요 지표' }), /18,480건/);
    const opener = page.getByRole('button', { name: '서비스 선택', exact: true });
    await opener.click();
    await page.getByRole('menu', { name: '서비스 선택' }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('menu', { name: '서비스 선택' }).waitFor({ state: 'hidden' });
    assert.equal(await opener.evaluate(element => element === document.activeElement), true);
    await page.goto('/platform/health');
    await chooseFilter(page, '지자체 선택', '대전광역시');
    await expectText(page.getByRole('region', { name: '주요 지표' }), /120,904회/);
    await checkNoOverflow(page);
  });
  for (const [account, home, count] of [['central.ops', '/national', 7], ['sd.operator', '/seoul', 5]]) await test(`${account}: 기존 사이드바 유지`, async ({ page }) => {
    await login(page, account);
    assert.equal(new URL(page.url()).pathname, home);
    const rail = page.locator('aside[aria-label="운영 메뉴"]');
    await rail.waitFor();
    assert.equal(await rail.getByRole('navigation', { name: '주 내비게이션' }).getByRole('link').count(), count);
    assert.equal(await rail.evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(230, 239, 234)');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: '메뉴 열기', exact: true }).click();
    await page.getByRole('dialog', { name: '운영 메뉴' }).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('button', { name: '메뉴 열기', exact: true }).getAttribute('aria-expanded'), 'false');
  });
}

main().catch(async error => {
  console.error(error.stack || error.message);
  results.push({ name: "Browser/server setup", result: "BLOCKED", failure: error.message });
  process.exitCode = 1;
}).finally(async () => {
  if (browser) await browser.close();
  if (server) server.kill("SIGTERM");
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, "results.json"), JSON.stringify(report(), null, 2));
  if (serverLog) await fs.writeFile(path.join(output, "server.log"), serverLog);
  console.log(`Browser QA: ${results.filter(result => result.result === "PASS").length}/${report().planned} passed, ${report().executed} executed${results.some(result => result.result === 'BLOCKED') ? ', setup BLOCKED' : ''}. Results: ${output}`);
  if (results.some(result => result.result !== "PASS")) process.exitCode = 1;
});
