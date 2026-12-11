/* eslint-disable @typescript-eslint/no-require-imports */
// Pure fixture checks plus actual React rendering. This is not a browser/layout test.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  return resolve.call(this, name.startsWith('@/') ? path.join(root, 'src', name.slice(2)) : name, ...args);
};
for (const extension of ['.ts', '.tsx']) require.extensions[extension] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
}).outputText, filename);
require.extensions['.css'] = module => { module.exports = new Proxy({}, { get: (_, key) => key === '__esModule' ? false : String(key) }); };
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === 'next/navigation') return { useRouter: () => ({ push() {} }), usePathname: () => '/platform' };
  return load.call(this, name, ...args);
};
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { PlatformWorkspace } = require('../src/components/operations/platform-workspace.tsx');
const { trafficData, healthData, overviewData, platformQuery, platformPanel, numberFrom } = require('../src/lib/platform-operations.ts');
const { navigationFor } = require('../src/lib/admin-design.ts');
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

// Render the actual App Router exports as well as the component below: an unused
// new component can pass all fixture checks while the URL still serves the old UI.
test('/platform 실제 라우트: 정식 운영 개요 컴포넌트와 첫 줄 카드 연결', () => {
  const page = require('../src/app/(operations)/platform/page.tsx').default();
  assert.equal(page.type, PlatformWorkspace);
  assert.equal(page.props.screenId, '308:7134');
  const html = renderToStaticMarkup(page);
  assert.match(html, /<h1>운영 개요<\/h1>/);
  assert.match(html, /aria-label="현재 장애"/);
  assert.match(html, /aria-label="도시별 헬스체크"/);
  assert.doesNotMatch(html, /서비스 모니터링|결제 성능/);
});
test('/platform/uptime 실제 라우트: 정식 운영시간과 밝은 차트 컴포넌트 연결', async () => {
  const page = await require('../src/app/(operations)/platform/[screen]/page.tsx').default({
    params: Promise.resolve({ screen: 'uptime' }), searchParams: Promise.resolve({}),
  });
  assert.equal(page.type, PlatformWorkspace);
  assert.equal(page.props.screenId, '308:7486');
  const html = renderToStaticMarkup(page);
  assert.match(html, /<h1>지자체별 운영시간<\/h1>/);
  assert.match(html, /aria-label="일별 장애시간"/);
  assert.match(html, /data-chart="일별 장애시간"/);
  assert.doesNotMatch(html, /data-dark="true"|#51e0ad|#0b211b/);
});

for (const [range, service, expected] of [
  ['15', 'all', [38340, '42.6', 286, 69, 24]],
  ['15', 'payment', [5760, '6.4', 286, 8, 6]],
  ['60', 'all', [133200, '37.0', 306, 202, 24]],
  ['60', 'payment', [18480, '5.1', 306, 40, 6]],
]) test(`트래픽 ${range}분/${service}: 집계, 표, 시계열 조건 일치`, () => {
  const data = trafficData({ range, service });
  assert.deepEqual([data.requests, data.average, data.p95, data.errors, data.backlog], expected);
  assert.equal(data.requests, data.rows.reduce((sum, row) => sum + numberFrom(row.cells[1].text), 0));
  assert.equal(data.rows.length, service === 'all' ? 6 : 1);
  assert.equal(data.p95, Math.max(...data.rows.map(row => numberFrom(row.cells[3].text))));
  assert.equal(data.metrics.find(metric => metric.label === '가장 느린 서비스 P95').value, `${data.p95} ms`);
  assert.deepEqual(data.responseSeries, expectedResponseSeries[range][service]);
  assert.equal(data.responseStepMinutes, range === '60' ? 5 : 1);
  assert.equal(data.responseSeries.length, range === '60' ? 13 : 16);
  assert.equal((data.responseSeries.length - 1) * data.responseStepMinutes, Number(range));
  assert.deepEqual(data.timeLabels, range === '60' ? ['09:30', '09:50', '10:10', '10:30'] : ['10:15', '10:20', '10:25', '10:30']);
  assert.notDeepEqual(data.responseSeries, trafficData({ range, service: service === 'all' ? 'payment' : 'all' }).responseSeries);
  assert.notDeepEqual(data.responseSeries, trafficData({ range: range === '60' ? '15' : '60', service }).responseSeries);
  if (range === '60') assert.notEqual(Math.max(...data.responseSeries), data.p95);
  assert.notDeepEqual(data.requestsSeries, trafficData({ range, service: service === 'all' ? 'payment' : 'all' }).requestsSeries);
});
test('응답시간: 같은 최고점이어도 전체 서비스와 결제의 구간별 표본은 다름', () => {
  for (const range of ['15', '60']) {
    const all = trafficData({ range, service: 'all' }).responseSeries;
    const payment = trafficData({ range, service: 'payment' }).responseSeries;
    assert.equal(Math.max(...all), Math.max(...payment));
    assert.notDeepEqual(all, payment);
    assert.ok(all.every((value, index) => value >= payment[index]));
  }
});
for (const [region, expected] of [['all', [11, 12, 241736, 160, 24]], ['seoul', [5, 6, 120832, 112, 16]], ['daejeon', [6, 6, 120904, 48, 8]]]) test(`헬스체크 ${region}: 현재 정상, 검사 결과, 일별 실패 합계 일치`, () => {
  const data = healthData(region);
  assert.deepEqual([data.normal, data.total, data.success, data.failure, data.missing], expected);
  assert.equal(data.dailyFailures.reduce((sum, value) => sum + value, 0), data.failure);
  assert.equal(data.scheduled, data.success + data.failure + data.missing);
  assert.equal(data.rows.reduce((sum, row) => sum + numberFrom(row.cells[3].text), 0), data.success);
  assert.equal(data.rows.find(row => row.cells[0].text === '결제').cells[2].text, region === 'daejeon' ? '정상' : '실패 포함');
});
test('운영 개요: 트래픽·헬스체크와 같은 수치, 도시별 운영·재고 결합', () => {
  const data = overviewData();
  assert.deepEqual(data.metrics.map(item => item.value), ['11 / 12', '42.6 RPS', '286 ms', '0.18%', '24건']);
  assert.equal(data.cities.length, 2);
  assert.match(data.cities[0].cells[1].text, /99.79%\n167시간 39분/);
  assert.equal(data.cities[0].cells.at(-1).text, '일부 지연');
  assert.equal(data.cities[1].cells.at(-1).text, '정상');
});
test('URL 단일·배열·누락·잘못된 조건 정규화', () => {
  assert.deepEqual(platformQuery(), { region: 'all', range: '15', service: 'all' });
  assert.deepEqual(platformQuery({ region: ['daejeon', 'seoul'], range: ['60'], service: 'payment' }), { region: 'daejeon', range: '60', service: 'payment' });
  assert.deepEqual(platformQuery({ region: 'constructor', range: '7', service: 'unknown' }), platformQuery());
});
test('기존 전국 7개·서울 5개 메뉴와 플랫폼 6개 URL 유지', () => {
  assert.equal(navigationFor('national', '/national/activation').menus.length, 7);
  assert.equal(navigationFor('national', '/national/activation').menus.find(menu => menu.active).label, '참여 지자체');
  assert.equal(navigationFor('local', '/seoul/tasks').menus.length, 5);
  assert.equal(navigationFor('local', '/seoul/tasks').menus.find(menu => menu.active).label, '작업·신고');
  assert.deepEqual(navigationFor('platform', '/platform/health').menus.map(menu => menu.href), ['/platform', '/platform/uptime', '/platform/health', '/platform/traffic', '/platform/circuit', '/platform/incidents']);
});
const states = [
  ['308:7134', '308:7134', {}, '운영 개요'],
  ['308:7349', '308:7349', {}, '장애 및 복구 상세'],
  ['308:7486', '308:7486', {}, '지자체별 운영시간'],
  ['308:7666', '308:7854', {}, '헬스체크'],
  ['308:7854', '308:7854', { region: 'seoul' }, '헬스체크'],
  ['308:8042', '308:7854', { region: 'daejeon' }, '헬스체크'],
  ['308:8230', '308:8230', {}, '트래픽 분석'],
  ['308:8404', '308:8230', { service: 'payment' }, '트래픽 분석'],
  ['308:8538', '308:8230', { range: '60' }, '트래픽 분석'],
  ['308:8712', '308:8230', { range: '60', service: 'payment' }, '트래픽 분석'],
  ['308:8846', '308:8846', {}, '서킷 브레이커'],
];
for (const [frame, screenId, search, title] of states) test(`실제 React 출력 ${frame}: ${title} / ${JSON.stringify(search)}`, () => {
  const errors = [];
  const originalError = console.error;
  console.error = (...args) => errors.push(args.join(' '));
  let html;
  try { html = renderToStaticMarkup(createElement(PlatformWorkspace, { screenId, query: platformQuery(search) })); }
  finally { console.error = originalError; }
  assert.deepEqual(errors, [], 'React render must not emit warnings');
  assert.match(html, new RegExp(`<h1>${title}</h1>`));
  assert.match(html, /시연 데이터/);
  assert.match(html, /role="img"/);
  assert.match(html, /aria-label="주요 지표"/);
  assert.match(html, /<table/);
  assert.doesNotMatch(html, /#51e0ad|#0b211b/);
  if (screenId === '308:7134') {
    assert.match(html, /href="\/platform\/incidents"/);
    assert.match(html, /href="\/platform\/health\?region=seoul"/);
    assert.match(html, /href="\/platform\/health\?region=daejeon"/);
  }
  if (screenId === '308:8230' || screenId === '308:7349') {
    const incident = screenId === '308:7349';
    const { range, service } = incident ? { range: '15', service: 'payment' } : platformQuery(search);
    const title = incident ? '결제 응답시간' : '응답시간 추이';
    const card = html.match(new RegExp(`<section[^>]*aria-label="${title}"[^>]*>([\\s\\S]*?)</section>`))?.[1];
    assert.ok(card, `${title} card must exist`);
    const series = JSON.parse(card.match(/data-series="([^"]+)"/)[1]);
    assert.deepEqual(series, [expectedResponseSeries[range][service]]);
    assert.match(card, new RegExp(`<strong[^>]*>최대 ${Math.max(...series[0])} ms</strong>`));
    assert.ok(card.includes(`${range === '60' ? 5 : 1}분 단위`));
    assert.ok(card.includes(service === 'payment' ? '결제 서비스 P95' : '서비스별 P95 중 최댓값'));
  }
  if (search.range === '60' && search.service === 'payment') for (const text of ['18,480건', '5.1 RPS', '306 ms']) assert.ok(html.includes(text));
});
test('서킷 이벤트와 기존 지표 4회·48건 일치', () => {
  const rows = platformPanel('308:8941').rows;
  assert.equal(rows.reduce((sum, row) => sum + numberFrom(row.cells[2].text), 0), platformPanel('308:8964').rows.length);
  assert.equal(rows.reduce((sum, row) => sum + numberFrom(row.cells[3].text), 0), 48);
});
