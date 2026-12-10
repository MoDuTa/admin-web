/* Browser regression module for the shared review runner.
 * All mutations go through visible controls, except a page-local storage fault.
 * Each test receives a fresh 1440px context with baseURL http://127.0.0.1:3107.
 * This module does not launch a browser, clear storage, or alter app fixtures.
 */
module.exports = async function run({ test, assert, login }) {
  const taskPanelId = '290:12753';
  const assignmentPrefix = 'moduta:seoul:assignment:';
  const detail = page => page.locator('[aria-labelledby="proposal-detail-title"]');
  const list = page => page.locator('[aria-labelledby="proposal-list-title"]');
  const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });

  async function openProposals(page, id) {
    await page.goto(`/seoul/redistribution${id ? `?proposal=${encodeURIComponent(id)}` : ''}`);
    await page.getByRole('heading', { name: '재배치 제안', level: 1, exact: true }).waitFor();
    // Probe actionability so storage hydration has completed; do not open it.
    await page.getByRole('button', { name: '작업 직접 생성', exact: true }).click({ trial: true });
  }

  async function readStore(page) {
    return page.evaluate(({ taskPanelId, assignmentPrefix }) => {
      const workspace = JSON.parse(localStorage.getItem('moduta.workspace.v2') || 'null');
      const proposals = JSON.parse(localStorage.getItem('moduta.proposals.v1') || '[]');
      const assignments = Object.fromEntries(Object.keys(localStorage)
        .filter(key => key.startsWith(assignmentPrefix))
        .map(key => [key.slice(assignmentPrefix.length), JSON.parse(localStorage.getItem(key))]));
      return { proposals, assignments, taskRows: workspace?.rows?.[taskPanelId] || [], details: workspace?.details || {} };
    }, { taskPanelId, assignmentPrefix });
  }

  async function waitForTask(page, proposalId) {
    await page.waitForFunction(({ taskPanelId, proposalId }) => {
      const state = JSON.parse(localStorage.getItem('moduta.workspace.v2') || 'null');
      return state?.rows?.[taskPanelId]?.some(row => row.id === `assignment-${proposalId}`);
    }, { taskPanelId, proposalId });
    const state = await readStore(page);
    const matches = state.taskRows.filter(row => row.id === `assignment-${proposalId}`);
    assert.equal(matches.length, 1, 'one task per proposal, including after retries/reloads');
    return { state, row: matches[0], facts: state.details[`assignment-${proposalId}`] || [] };
  }

  async function prepareCreate(page, origin, type = '재배치', quantity = '3', destination = '서울숲 동문') {
    await page.getByRole('button', { name: '작업 직접 생성', exact: true }).click();
    const modal = dialog(page, '작업 직접 생성');
    await modal.waitFor();
    await modal.getByLabel('작업 유형', { exact: true }).selectOption({ label: type });
    await modal.getByLabel('출발 / 도착', { exact: true }).fill(`${origin} → ${destination}`);
    await modal.getByLabel('작업 수량', { exact: true }).fill(quantity);
    return modal;
  }

  async function prepareAssignment(page, driver = '서준호', vehicle = '성동 02호') {
    await detail(page).getByLabel('기사', { exact: true }).selectOption({ label: driver });
    await detail(page).getByLabel('차량', { exact: true }).selectOption({ label: `${vehicle} · 용량 ${vehicle === '성동 02호' ? 10 : 8}대` });
    await detail(page).getByRole('button', { name: '기사·차량 배정', exact: true }).click();
    const modal = dialog(page, '기사·차량 배정');
    await modal.waitFor();
    assert.equal(await modal.getByLabel('배정 기사', { exact: true }).inputValue(), driver);
    return modal;
  }

  async function confirmAssignment(modal) {
    await modal.getByRole('button', { name: '배정', exact: true }).click();
    await modal.waitFor({ state: 'hidden' });
  }

  async function assertSeongsuUI(page) {
    const routeButton = list(page).getByRole('button', { name: '성수역 → 뚝섬역·서울숲', exact: true });
    await routeButton.waitFor();
    assert.equal(await routeButton.getAttribute('aria-pressed'), 'true');
    const row = list(page).getByRole('row').filter({ hasText: '성수역 → 뚝섬역·서울숲' });
    await row.getByRole('cell').filter({ hasText: /^배정 완료$/ }).waitFor();
    assert.equal((await row.getByRole('cell').nth(1).innerText()).trim(), '6대');
    await detail(page).getByRole('button', { name: '배정 완료', exact: true }).waitFor();
    assert.equal(await detail(page).getByRole('button', { name: '배정 완료', exact: true }).isDisabled(), true);
    assert.equal(await detail(page).getByLabel('기사', { exact: true }).inputValue(), '서준호');
    assert.equal(await detail(page).getByLabel('차량', { exact: true }).inputValue(), 'VEH-SD02');
    const routeText = await detail(page).getByRole('list', { name: '상차 및 하차 경로', exact: true }).innerText();
    assert.match(routeText, /성수역 2번 출구/);
    assert.match(routeText, /6대 상차/);
    assert.match(routeText, /뚝섬역 5번 출구/);
    assert.match(routeText, /서울숲 동문/);
    assert.match(routeText, /4대\s*\/\s*2대 하차/);
  }

  async function selectTask(page, proposalId) {
    const { row } = await waitForTask(page, proposalId);
    await page.getByRole('heading', { name: '작업 관리', level: 1, exact: true }).waitFor();
    await page.getByLabel('작업 번호 검색', { exact: true }).fill(row.cells[0].text);
    const table = page.getByRole('table', { name: '작업 목록', exact: true });
    const button = table.getByRole('button', { name: row.cells[0].text, exact: true });
    await button.click();
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    return table.getByRole('row').filter({ hasText: row.cells[0].text });
  }

  async function assertTaskPair(page, proposalId, driver, vehicle, taskType) {
    const row = await selectTask(page, proposalId);
    await row.getByRole('cell').filter({ hasText: new RegExp(`^${driver}$`) }).waitFor();
    assert.equal((await row.getByRole('cell').nth(2).innerText()).trim(), driver);
    if (taskType) assert.equal((await row.getByRole('cell').nth(1).innerText()).trim(), taskType);
    const pair = `${driver} · ${vehicle}`;
    const pairInDetails = page.locator('dl').getByText(pair, { exact: true });
    await pairInDetails.waitFor();
    assert.equal(await pairInDetails.count(), 1, 'the selected task renders exactly one current driver/vehicle pair');
    const { facts } = await waitForTask(page, proposalId);
    assert.deepEqual(facts.filter(fact => /^(새 기사 \/ 차량|기사 \/ 차량|배정 기사|배정 차량)$/.test(fact.label)),
      [{ label: '기사 / 차량', value: pair }]);
  }

  async function installWorkspaceWriteFault(page) {
    await page.evaluate(() => {
      const prototype = Storage.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(prototype, 'setItem');
      const original = descriptor.value;
      const fault = { blockedWrites: 0, restore: () => Object.defineProperty(prototype, 'setItem', descriptor) };
      Object.defineProperty(prototype, 'setItem', { ...descriptor, value: function (key, value) {
        if (this === window.localStorage && key === 'moduta.workspace.v2') {
          fault.blockedWrites++;
          throw new DOMException('QA: workspace-only write failure', 'QuotaExceededError');
        }
        return original.call(this, key, value);
      } });
      // Scoped to this test page. A reload naturally discards this override.
      window.__modutaRedistributionWriteFault = fault;
    });
  }

  async function restoreWorkspaceWriteFault(page) {
    return page.evaluate(() => {
      const fault = window.__modutaRedistributionWriteFault;
      if (!fault) return 0;
      fault.restore();
      delete window.__modutaRedistributionWriteFault;
      return fault.blockedWrites;
    });
  }

  async function failSeongsuTaskWrite(page) {
    const modal = await prepareAssignment(page);
    assert.equal(await modal.getByLabel('배정 차량', { exact: true }).inputValue(), 'VEH-SD02');
    assert.equal(await modal.getByLabel('배정 차량', { exact: true }).locator('option:checked').innerText(), '성동 02호 · 용량 10대');
    await installWorkspaceWriteFault(page);
    await modal.getByRole('button', { name: '배정', exact: true }).click();
    const alert = modal.getByRole('alert');
    await alert.waitFor();
    assert.match(await alert.innerText(), /배정은 저장되었지만 작업 기록을 저장하지 못했습니다/);
    const state = await readStore(page);
    assert.equal(state.assignments.seongsu.driver, '서준호');
    assert.equal(state.assignments.seongsu.vehicleId, 'VEH-SD02');
    assert.equal(state.taskRows.filter(row => row.id === 'assignment-seongsu').length, 0, 'only the assignment has been persisted');
    return modal;
  }

  await test('redistribution: two tabs create concurrently and reject an edit after assignment', async ({ context, page }) => {
    await login(page, 'sd.operator');
    await openProposals(page);
    const other = await context.newPage();
    try {
      // Sessions are tab-local; authenticate the second tab through the UI too.
      await login(other, 'sd.operator');
      await openProposals(other);
      const [firstModal, secondModal] = await Promise.all([
        prepareCreate(page, 'QA 동시 생성 A'), prepareCreate(other, 'QA 동시 생성 B'),
      ]);
      await Promise.all([
        firstModal.getByRole('button', { name: '작업 생성', exact: true }).click(),
        secondModal.getByRole('button', { name: '작업 생성', exact: true }).click(),
      ]);
      await Promise.all([firstModal.waitFor({ state: 'hidden' }), secondModal.waitFor({ state: 'hidden' })]);
      await page.waitForFunction(() => {
        const saved = JSON.parse(localStorage.getItem('moduta.proposals.v1') || '[]');
        return ['QA 동시 생성 A', 'QA 동시 생성 B'].every(origin => saved.some(item => item.origin === origin));
      });
      const saved = (await readStore(page)).proposals;
      assert.equal(saved.filter(item => item.origin === 'QA 동시 생성 A').length, 1);
      assert.equal(saved.filter(item => item.origin === 'QA 동시 생성 B').length, 1);
      assert.equal(saved.length, 18, 'both new items and all 16 existing proposals remain');
      // Both tabs must also render the other tab's change without a reload.
      for (const tab of [page, other]) for (const origin of ['QA 동시 생성 A', 'QA 동시 생성 B']) {
        await list(tab).getByRole('button', { name: new RegExp(origin) }).waitFor();
      }
      const proposal = saved.find(item => item.origin === 'QA 동시 생성 A');
      await list(page).getByRole('button', { name: /QA 동시 생성 A/ }).click();
      await detail(page).getByRole('button', { name: '제안 수정', exact: true }).click();
      const edit = dialog(page, '제안 수정');
      await edit.getByLabel('이동 수량', { exact: true }).fill('4');
      await list(other).getByRole('button', { name: /QA 동시 생성 A/ }).click();
      await confirmAssignment(await prepareAssignment(other));
      await edit.getByRole('button', { name: '수정', exact: true }).click();
      await edit.getByRole('alert').waitFor();
      assert.match(await edit.getByRole('alert').innerText(), /이미 배정이 완료된 제안/);
      const after = (await readStore(page)).proposals.find(item => item.id === proposal.id);
      assert.equal(after.quantity, 3);
      assert.equal(after.origin, proposal.origin);
      assert.deepEqual(after.stops, proposal.stops);
      await waitForTask(page, proposal.id);
      await edit.locator('footer').getByRole('button', { name: '닫기', exact: true }).click();
    } finally { await other.close(); }
  });

  await test('redistribution: partial workspace write retries to exactly one task and survives reload', async ({ page }) => {
    await login(page, 'sd.operator');
    await openProposals(page, 'seongsu');
    try {
      const modal = await failSeongsuTaskWrite(page);
      assert.ok(await restoreWorkspaceWriteFault(page) >= 1, 'the workspace fault was exercised');
      await confirmAssignment(modal);
      await waitForTask(page, 'seongsu');
      await assertSeongsuUI(page);
      await page.reload();
      await waitForTask(page, 'seongsu');
      await assertSeongsuUI(page);
      await page.getByRole('link', { name: '작업 관리', exact: true }).click();
      await assertTaskPair(page, 'seongsu', '서준호', '성동 02호', '대여소 재배치');
    } finally { await restoreWorkspaceWriteFault(page); }
  });

  await test('redistribution: reload alone recovers a missing task from its saved assignment', async ({ page }) => {
    await login(page, 'sd.operator');
    await openProposals(page, 'seongsu');
    try {
      await failSeongsuTaskWrite(page);
      // No retry or app-internal call: reloading removes the page-local fault,
      // and the real mount path must recover the missing task on its own.
      await page.reload();
      await waitForTask(page, 'seongsu');
      await assertSeongsuUI(page);
      await page.reload();
      await waitForTask(page, 'seongsu');
      await assertSeongsuUI(page);
    } finally { await restoreWorkspaceWriteFault(page); }
  });

  await test('redistribution: Seongsu 6 to Ttukseom 4 and Seoul Forest 2 assigns Seojunho and vehicle 02', async ({ page }) => {
    await login(page, 'sd.operator');
    await openProposals(page, 'seongsu');
    const modal = await prepareAssignment(page);
    assert.equal(await modal.getByLabel('배정 차량', { exact: true }).inputValue(), 'VEH-SD02');
    assert.equal(await modal.getByLabel('배정 차량', { exact: true }).locator('option:checked').innerText(), '성동 02호 · 용량 10대');
    assert.equal(await modal.getByLabel('상차 / 하차', { exact: true }).inputValue(),
      '성수역 2번 출구 6대 → 뚝섬역 5번 출구 4대 · 서울숲 동문 2대');
    await confirmAssignment(modal);
    await assertSeongsuUI(page);
    const { facts } = await waitForTask(page, 'seongsu');
    assert.equal(facts.find(fact => fact.label === '이동 경로').value,
      '성수역 2번 출구 6대 → 뚝섬역 5번 출구 4대 · 서울숲 동문 2대');
    await page.getByRole('link', { name: '작업 관리', exact: true }).click();
    await assertTaskPair(page, 'seongsu', '서준호', '성동 02호', '대여소 재배치');
    await page.getByRole('link', { name: '재배치 제안', exact: true }).click();
    // Wait for the client-side transition before reloading, or /seoul/tasks can reload instead.
    await page.waitForURL(url => url.pathname === '/seoul/redistribution');
    await page.getByRole('heading', { name: '재배치 제안', level: 1, exact: true }).waitFor();
    await assertSeongsuUI(page);
    await page.reload();
    assert.equal(new URL(page.url()).pathname, '/seoul/redistribution');
    await page.getByRole('heading', { name: '재배치 제안', level: 1, exact: true }).waitFor();
    await assertSeongsuUI(page);
    await waitForTask(page, 'seongsu');
  });

  await test('redistribution: Majang quantity-only edit keeps its route and vehicle 03 remains selected', async ({ page }) => {
    await login(page, 'sd.operator');
    await openProposals(page, 'majang');
    await detail(page).getByRole('button', { name: '제안 수정', exact: true }).click();
    const edit = dialog(page, '제안 수정');
    assert.equal(await edit.getByLabel('출발 대여소', { exact: true }).inputValue(), '마장역 2번 출구');
    assert.equal(await edit.getByLabel('도착 대여소', { exact: true }).inputValue(), '용답체육공원');
    await edit.getByLabel('이동 수량', { exact: true }).fill('7');
    await edit.getByRole('button', { name: '수정', exact: true }).click();
    await edit.waitFor({ state: 'hidden' });
    const majang = (await readStore(page)).proposals.find(item => item.id === 'majang');
    assert.equal(majang.origin, '마장역 2번 출구');
    assert.deepEqual(majang.stops, [{ station: '용답체육공원', quantity: 7 }]);
    assert.equal(majang.quantity, 7);
    const modal = await prepareAssignment(page, '홍도윤', '성동 03호');
    assert.equal(await modal.getByLabel('배정 차량', { exact: true }).inputValue(), 'VEH-SD03');
    assert.equal(await modal.getByLabel('배정 차량', { exact: true }).locator('option:checked').innerText(), '성동 03호 · 용량 8대');
    await confirmAssignment(modal);
    await waitForTask(page, 'majang');
    assert.equal(await detail(page).getByLabel('차량', { exact: true }).inputValue(), 'VEH-SD03');
    await page.reload();
    await detail(page).getByRole('button', { name: '배정 완료', exact: true }).waitFor();
    assert.equal(await detail(page).getByLabel('차량', { exact: true }).inputValue(), 'VEH-SD03');
    assert.match(await detail(page).innerText(), /마장역 2번 출구/);
    assert.match(await detail(page).innerText(), /용답체육공원/);
  });

  await test('redistribution: a directly created recovery task keeps its type and one current reassignment pair', async ({ page }) => {
    await login(page, 'sd.operator');
    await openProposals(page);
    const create = await prepareCreate(page, 'QA 회수 출발', '회수', '2', '성수 정비센터');
    await create.getByRole('button', { name: '작업 생성', exact: true }).click();
    await create.waitFor({ state: 'hidden' });
    const created = (await readStore(page)).proposals.find(item => item.origin === 'QA 회수 출발');
    assert.ok(created);
    assert.equal(created.taskType, '회수');
    await confirmAssignment(await prepareAssignment(page));
    await page.getByRole('link', { name: '작업 관리', exact: true }).click();
    await assertTaskPair(page, created.id, '서준호', '성동 02호', '회수');
    await page.getByRole('button', { name: '배정 변경', exact: true }).click();
    const reassign = dialog(page, '작업 재배정');
    await reassign.getByLabel('새 기사 / 차량', { exact: true }).selectOption({ label: '홍도윤 · 성동 03호' });
    await reassign.getByLabel('변경 사유', { exact: true }).fill('QA 기사·차량 변경');
    await reassign.getByRole('button', { name: '배정 변경', exact: true }).click();
    await reassign.waitFor({ state: 'hidden' });
    await assertTaskPair(page, created.id, '홍도윤', '성동 03호', '회수');
    await page.reload();
    await assertTaskPair(page, created.id, '홍도윤', '성동 03호', '회수');
    const final = await readStore(page);
    assert.equal(final.assignments[created.id].driver, '홍도윤');
    assert.equal(final.assignments[created.id].vehicle, '성동 03호');
    assert.equal(final.taskRows.filter(row => row.id === `assignment-${created.id}`).length, 1);
  });
};
