// Additional scenarios for review 6256655315; the original 24 run separately first.
module.exports = async function run({ test, assert, login }) {
  const detail = page => page.locator('[aria-labelledby="proposal-detail-title"]');
  const modal = (page, name) => page.getByRole('dialog', { name, exact: true });
  const field = (scope, name) => scope.getByLabel(name, { exact: true });
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  async function proposals(page) {
    await page.goto('/seoul/redistribution?proposal=seongsu');
    await page.getByRole('heading', { name: '재배치 제안', level: 1, exact: true }).waitFor();
    await button(detail(page), '기사·차량 배정').click({ trial: true });
  }
  async function assignment(page, id = 'VEH-SD02') {
    await field(detail(page), '기사').selectOption('서준호');
    await field(detail(page), '차량').selectOption(id);
    await button(detail(page), '기사·차량 배정').click();
    const dialog = modal(page, '기사·차량 배정');
    await dialog.waitFor();
    assert.equal(await field(dialog, '배정 차량').inputValue(), id);
    return dialog;
  }
  async function stored(page) {
    return page.evaluate(() => ({
      assignment: JSON.parse(localStorage.getItem('moduta:seoul:assignment:seongsu') || 'null'),
      workspace: JSON.parse(localStorage.getItem('moduta.workspace.v2') || 'null'),
    }));
  }
  async function verifyTask(page, route, vehicle = '성동 02호', vehicleId = 'VEH-SD02') {
    await button(detail(page), '배정 완료').waitFor();
    assert.equal(await field(detail(page), '차량').inputValue(), vehicleId);
    const state = await stored(page);
    assert.equal(state.assignment.vehicleId, vehicleId);
    assert.equal(state.assignment.vehicle, vehicle);
    assert.equal(state.assignment.driver, '서준호');
    const rows = state.workspace.rows['290:12753'].filter(row => row.id === 'assignment-seongsu');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].cells[3].text, '배정 완료');
    const facts = state.workspace.details['assignment-seongsu'];
    assert.equal(facts.find(fact => fact.label === '이동 경로').value, route);
    assert.deepEqual(facts.filter(fact => fact.label === '기사 / 차량'), [{ label: '기사 / 차량', value: `서준호 · ${vehicle}` }]);
  }

  for (const change of ['quantity', 'route']) {
    await test(`latest: 배정 창 → 다른 탭 ${change === 'quantity' ? '6대에서 10대로 수정' : '총수량 6대 유지·경로 수정'} → 확인 차단·재확인`, async ({ context, page }) => {
      await login(page, 'sd.operator');
      await proposals(page);
      const open = await assignment(page);
      const originalRoute = '성수역 2번 출구 6대 → 뚝섬역 5번 출구 4대 · 서울숲 동문 2대';
      assert.equal(await field(open, '상차 / 하차').inputValue(), originalRoute);
      const other = await context.newPage();
      try {
        await login(other, 'sd.operator');
        await proposals(other);
        await button(detail(other), '제안 수정').click();
        const edit = modal(other, '제안 수정');
        if (change === 'quantity') await field(edit, '이동 수량').fill('10');
        else {
          await field(edit, '출발 대여소').selectOption('뚝섬역 5번 출구');
          await field(edit, '도착 대여소').selectOption('금호역 1번 출구');
        }
        await button(edit, '수정').click();
        await edit.waitFor({ state: 'hidden' });
        assert.equal(await field(open, '상차 / 하차').inputValue(), originalRoute, 'open confirmation must retain the reviewed snapshot');
        await button(open, '배정').click();
        await open.getByRole('alert').filter({ hasText: /최신 제안을 확인/ }).waitFor();
        const blocked = await stored(page);
        assert.equal(blocked.assignment, null);
        assert.equal(blocked.workspace?.rows?.['290:12753']?.some(row => row.id === 'assignment-seongsu') ?? false, false);
        await page.keyboard.press('Escape');
        await open.waitFor({ state: 'hidden' });
        const fresh = await assignment(page);
        const route = change === 'quantity'
          ? '성수역 2번 출구 10대 → 뚝섬역 5번 출구 8대 · 서울숲 동문 2대'
          : '뚝섬역 5번 출구 6대 → 금호역 1번 출구 4대 · 서울숲 동문 2대';
        assert.equal(await field(fresh, '상차 / 하차').inputValue(), route);
        await button(fresh, '배정').click();
        await fresh.waitFor({ state: 'hidden' });
        await verifyTask(page, route);
        await page.reload();
        await verifyTask(page, route);
      } finally { await other.close(); }
    });
  }

  await test('latest: 성동 · 예비 06호 등록 → ID로 12대 차량 선택·배정 → 새로고침', async ({ page }) => {
    await login(page, 'sd.operator');
    await page.goto('/seoul/vehicles');
    await button(page, '센터·차량 등록').click();
    const create = modal(page, '센터·차량 등록');
    await field(create, '소속 센터').selectOption('성수 정비센터');
    await field(create, '차량 식별 번호').fill('성동 · 예비 06호');
    await field(create, '적재 용량').fill('12');
    await button(create, '등록').click();
    await create.waitFor({ state: 'hidden' });
    const row = (await stored(page)).workspace.rows['290:13674'].find(row => row.cells[0].text === '성동 · 예비 06호');
    assert.ok(row);
    await proposals(page);
    const open = await assignment(page, row.id);
    assert.equal(await field(open, '배정 차량').locator('option:checked').innerText(), '성동 · 예비 06호 · 용량 12대');
    await button(open, '배정').click();
    await open.waitFor({ state: 'hidden' });
    const route = '성수역 2번 출구 6대 → 뚝섬역 5번 출구 4대 · 서울숲 동문 2대';
    await verifyTask(page, route, '성동 · 예비 06호', row.id);
    await page.reload();
    await verifyTask(page, route, '성동 · 예비 06호', row.id);
    assert.equal(await field(detail(page), '차량').locator('option:checked').innerText(), '성동 · 예비 06호 · 용량 12대');
  });

  for (const fault of ['corrupt', 'cleanup']) {
    await test(`latest: 정상 v2 + 비활성 v1 ${fault === 'corrupt' ? 'JSON 손상' : '정리 실패'}에서도 계정 발급`, async ({ page }) => {
      await login(page, 'sd.operator');
      await page.evaluate(fault => {
        localStorage.setItem('moduta.workspace.v2', JSON.stringify({ rows: {}, details: { preserved: [{ label: '보존', value: '정상 v2' }] }, outcomes: {} }));
        localStorage.setItem('moduta.workspace.v1', fault === 'corrupt' ? 'broken-json' : JSON.stringify({ rows: {}, details: { pg: [{ label: '인증 키', value: 'qa-old-key' }] }, outcomes: {} }));
      }, fault);
      if (fault === 'cleanup') await page.addInitScript(() => {
        for (const method of ['setItem', 'removeItem']) {
          const original = Storage.prototype[method];
          Storage.prototype[method] = function (key, ...args) {
            if (this === localStorage && key === 'moduta.workspace.v1') throw new DOMException('QA legacy cleanup failure', 'SecurityError');
            return original.call(this, key, ...args);
          };
        }
      });
      await page.goto('/seoul/accounts');
      await button(page, '담당자 계정 발급').click();
      const create = modal(page, '담당자 계정 발급');
      await field(create, '담당자 이름').fill('최신 리뷰 검사');
      await field(create, '계정 ID').fill('qa.latest');
      await button(create, '계정 발급').click();
      await create.waitFor({ state: 'hidden' });
      const state = (await stored(page)).workspace;
      assert.deepEqual(state.details.preserved, [{ label: '보존', value: '정상 v2' }]);
      assert.ok(Object.values(state.rows).flat().some(row => row.cells.some(cell => cell.text === 'qa.latest')));
      assert.equal(JSON.stringify(state).includes('qa-old-key'), false);
      await page.reload();
      await page.getByRole('table', { name: '담당자 목록', exact: true }).getByText('qa.latest', { exact: true }).waitFor();
    });
  }

  for (const first of [true, false]) {
    await test(`latest: ${first ? '최초 변경 세션 활성화' : '재설정 로그아웃'} 실패 후 저장 안내·폼 숨김·새 비밀번호 로그인`, async ({ page }) => {
      const id = first ? 'sd.admin' : 'sd.operator';
      if (first) await login(page, id, 'Temp!2026');
      else {
        await page.goto('/forgot-password?id=sd.operator');
        await field(page, '업무 이메일').fill('sd.operator@moduta.example');
        await button(page, '재설정 링크 요청').click();
        await page.getByRole('link', { name: '메일에서 링크를 열어 새 비밀번호를 설정해 주세요.', exact: true }).click();
        await page.waitForURL(url => url.pathname === '/reset-password');
      }
      await field(page, '새 비밀번호').fill('LatestSaved!2026');
      await field(page, '새 비밀번호 확인').fill('LatestSaved!2026');
      await page.evaluate(first => {
        const method = first ? 'setItem' : 'removeItem';
        const original = Storage.prototype[method];
        Storage.prototype[method] = function (key, ...args) {
          if (this === sessionStorage && key === 'moduta.mock.active') throw new DOMException('QA session failure', 'SecurityError');
          return original.call(this, key, ...args);
        };
        window.__restoreLatestSession = () => { Storage.prototype[method] = original; };
      }, first);
      await button(page, first ? '변경하고 운영 화면으로' : '새 비밀번호 저장').click();
      await page.getByRole('alert').filter({ hasText: /새 비밀번호는 저장되었지만.*새 비밀번호로 로그인/ }).waitFor();
      assert.equal(await field(page, '새 비밀번호').count(), 0);
      assert.equal(await button(page, first ? '변경하고 운영 화면으로' : '새 비밀번호 저장').count(), 0);
      assert.equal(await page.getByText('사용할 수 없는 재설정 링크입니다. 업무 이메일로 새 링크를 요청하세요.', { exact: true }).count(), 0);
      await page.evaluate(() => window.__restoreLatestSession());
      await page.getByRole('link', { name: '로그인으로 돌아가기', exact: true }).click();
      await page.waitForURL(url => url.pathname === '/login');
      await login(page, id, 'LatestSaved!2026');
      assert.equal(new URL(page.url()).pathname, '/seoul');
    });
  }

  await test('latest: 미등록·상속 속성 재고 쿼리는 전체 표본으로 표시', async ({ page }) => {
    await login(page, 'sd.operator');
    let aggregate;
    for (const station of ['unknown', '__proto__', 'constructor', 'toString']) {
      await page.goto('/seoul/inventory?item=' + encodeURIComponent(station));
      const chart = page.getByRole('img', { name: /^재고 추이:/ });
      await chart.waitFor();
      const data = await chart.getAttribute('aria-label');
      if (aggregate) assert.equal(data, aggregate);
      else aggregate = data;
      await page.getByText('목업에 포함된 5개 대여소의 시간대별 합계입니다. · 목업 데이터', { exact: true }).waitFor();
    }
  });
};
