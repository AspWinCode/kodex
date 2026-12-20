// Run: npm install --no-save --package-lock=false playwright && npx playwright install chromium
// Optional system browser: PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium node scripts/layout-test.mjs
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { test, before, after } from 'node:test';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const cwd = fileURLToPath(new URL('../', import.meta.url));
let dir, browser, server, origin;

before(async () => {
  const port = await new Promise((resolve, reject) => {
    const probe = createServer().once('error', reject).listen(0, '127.0.0.1', () => {
      const n = probe.address().port;
      probe.close(err => err ? reject(err) : resolve(n));
    });
  });
  dir = await mkdtemp(join(tmpdir(), 'kodex-layout-'));
  origin = 'http://127.0.0.1:' + port;
  server = spawn(process.execPath, ['services/content-api/server.mjs'], {
    cwd, env: { ...process.env, PORT: String(port), KODEX_DATA_DIR: dir }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Content API did not start')), 10_000);
    const rejectEarly = err => { clearTimeout(timer); reject(err); };
    server.once('error', rejectEarly);
    server.once('exit', code => rejectEarly(new Error('Content API exited with ' + code)));
    server.stdout.on('data', data => {
      if (String(data).includes('content-api + static:')) { clearTimeout(timer); resolve(); }
    });
  });
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  browser = await chromium.launch(executablePath ? { executablePath } : {});
});

after(async () => {
  await browser?.close();
  if (server && server.exitCode === null && server.signalCode === null) {
    await new Promise(resolve => { server.once('exit', resolve); server.kill(); });
  }
  if (dir) await rm(dir, { recursive: true, force: true });
});

async function bounds(locator) {
  const box = await locator.boundingBox();
  assert.ok(box, 'Expected visible target');
  return box;
}

async function assertNoPageOverflow(page) {
  const sizes = await page.evaluate(() => {
    const screen = document.querySelector('.screen');
    return [document.documentElement.clientWidth, document.documentElement.scrollWidth,
      screen.clientWidth, screen.scrollWidth];
  });
  assert.ok(sizes[1] <= sizes[0] + 1, 'Document must fit: ' + sizes.slice(0, 2));
  assert.ok(sizes[3] <= sizes[2] + 1, 'Screen must fit: ' + sizes.slice(2));
}

for (const width of [320, 360, 390, 768, 1366]) {
  test('player layout at ' + width + ' px', async () => {
    const height = width < 400 ? 700 : 850;
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
    try {
      await page.addInitScript(() => {
        if (localStorage.getItem('kodex-player-v1')) return;
        localStorage.setItem('kodex-player-v1', JSON.stringify({
          loggedIn: true, onboarded: true, tourDone: true,
          agent: { callsign: 'ТЕСТОВЫЙ АГЕНТ С ОЧЕНЬ ДЛИННЫМ ПОЗЫВНЫМ', reputation: 0, credits: 12345, hintTokens: 1, joined: '2026-01-01', badges: [], streak: 0 },
          cases: { 'case-a01': { status: 'solved', stage: 'report', studied: [], code: 'print("Привет")', solvedAt: '2026-01-01', tries: 1 } },
        }));
      });
      await page.goto(origin + '/apps/player/#/archive/case-a01', { waitUntil: 'domcontentloaded' });
      const tabs = page.locator('.archive-tabs');
      await tabs.waitFor();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const tabRegion = await bounds(tabs);
      assert.equal(await tabs.getByRole('button').count(), 4);
      for (const button of await tabs.getByRole('button').all()) {
        const box = await bounds(button);
        assert.ok(box.x >= tabRegion.x - 1 && box.x + box.width <= tabRegion.x + tabRegion.width + 1,
          'Archive button extends beyond its row: ' + await button.innerText());
      }
      await assertNoPageOverflow(page);
      await tabs.getByRole('button', { name: 'Итог' }).click();
      await page.getByText('дата закрытия', { exact: true }).waitFor();
      await assertNoPageOverflow(page);
      await tabs.getByRole('button', { name: 'Материалы' }).click();

      const helper = page.getByRole('button', { name: 'Джарвисмен', exact: true });
      const helperBox = await bounds(helper);
      if (width < 768) {
        const navBox = await bounds(page.locator('.nav'));
        assert.ok(helperBox.y >= navBox.y && helperBox.y + helperBox.height <= navBox.y + navBox.height,
          'Collapsed helper must live entirely inside bottom navigation');
        for (const item of await page.locator('.nav-items button').all()) {
          const box = await bounds(item);
          assert.ok(box.x + box.width <= helperBox.x + 1, 'Helper overlaps navigation button');
        }
      }
      await page.locator('main [data-doc]').first().click();
      const doc = page.locator('.doc-paper');
      await doc.waitFor();
      assert.equal(await helper.isVisible(), false, 'Helper must not cover an open document');
      const paper = await bounds(doc);
      for (const action of await doc.getByRole('button').all()) {
        const box = await bounds(action);
        assert.ok(box.x >= paper.x && box.x + box.width <= paper.x + paper.width,
          'Document action button extends beyond the paper');
      }
      await doc.getByRole('button', { name: 'К доске' }).click();
      await doc.waitFor({ state: 'hidden' });
      await helper.click();
      await page.locator('.jarvis-panel').waitFor();
      const panel = await bounds(page.locator('.jarvis-panel'));
      assert.ok(panel.x >= 0 && panel.x + panel.width <= width + 1 && panel.y >= 0 && panel.y + panel.height <= height + 1,
        'Open helper should be within the viewport');
    } finally {
      await page.close();
    }
  });
}

test('investigation board withholds clues and saves the proven verdict', async () => {
  const casesSource = await readFile(new URL('../packages/game-data/data.js', import.meta.url), 'utf8');
  const scope = vm.createContext({});
  vm.runInContext(casesSource, scope);
  const ids = Array.from(vm.runInContext('CASES.filter(c => c.playable && !isRetiredCase(c)).map(c => c.id)', scope));
  vm.runInContext(await readFile(new URL('../apps/player/js/investigation-content.js', import.meta.url), 'utf8'), scope);
  const proofValues = JSON.parse(vm.runInContext('JSON.stringify(Object.fromEntries(Object.entries(INVESTIGATION_TASKS).filter(([, t]) => t.checkpoint).map(([id,t]) => [id, t.tests[0].expect])))', scope));
  for (const [width, allSolved] of [[320, false], [1366, true]]) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion: 'reduce' });
    try {
      await page.addInitScript(({ allSolved, ids, proofValues }) => {
        if (localStorage.getItem('kodex-player-v1')) return;
        const storyCases = Object.fromEntries((allSolved ? ids : [ids[0]]).map(id => [id, {
          status: 'solved', stage: 'report', studied: [], code: 'print("Пример")', solvedAt: '2026-01-01', tries: 1,
          ...(Object.hasOwn(proofValues,id) ? { storyProof: { revision:'exhibition-2', value:proofValues[id] } } : {}),
        }]));
        localStorage.setItem('kodex-player-v1', JSON.stringify({
          loggedIn: true, onboarded: true, tourDone: true, investigationStarted:true, storyCases,
          cases:{ [ids[0]]:{status:'solved', code:'print("Старое решение")', studied:[], solves:1} },
        }));
      }, { allSolved, ids, proofValues });
      await page.goto(origin + '/apps/player/#/hub', { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: allSolved ? 'К финалу расследования' : 'Доска расследования', exact:true }).click();
      await page.locator('.investigation-board').getByRole('heading', { name: 'Дело о пропавшем финале', level: 1 }).waitFor();
      assert.equal(await page.locator('.investigation-chapters > li').count(), 8);
      await assertNoPageOverflow(page);
      if (!allSolved) {
        assert.match(await page.locator('.investigation-board').innerText(), /0 из 8 улик/i);
        assert.doesNotMatch(await page.locator('.investigation-board').innerText(), /Марина|З-31/);
        assert.equal(await page.locator('#investigation-report').count(), 0);
        await page.getByRole('button', { name: 'Продолжить расследование' }).click();
        await page.getByRole('button', { name: 'Черновой прогон' }).waitFor();
        assert.match(await page.locator('.investigation-context').innerText(), /Глава 1 · Практика 2\/18/i);
        await page.getByText('Дежурный переслал короткое', { exact: false }).waitFor();
        await assertNoPageOverflow(page);
        await page.locator('.story-fixture summary').click();
        await page.getByText('hall = "Роботы"', { exact: false }).waitFor();
      } else {
        const submit = page.getByRole('button', { name: 'Проверить версию' });
        await page.getByRole('radio', { name: 'Павел, техник' }).check();
        await page.getByRole('radio', { name: 'Три карточки из В-17 перевели в черновики' }).check();
        await page.getByRole('radio', { name: 'В заявке З-31 до переноса зафиксировали перепутанных авторов' }).check();
        await submit.click();
        await page.getByText('Не все части версии подтверждены.', { exact: false }).waitFor();
        await page.getByRole('radio', { name: 'Марина, куратор' }).check();
        await submit.click();
        await page.getByRole('heading', { name: 'Тайна раскрыта' }).waitFor();
        await page.reload();
        await page.getByRole('heading', { name: 'Тайна раскрыта' }).waitFor();
      }
    } finally { await page.close(); }
  }
});

test('a passed checkpoint feeds the board, but an archived completion does not', async () => {
  const page = await browser.newPage({ viewport: { width: 768, height: 900 }, reducedMotion: 'reduce' });
  try {
    await page.addInitScript(() => {
      if (localStorage.getItem('kodex-player-v1')) return;
      const ids = ['case-a01', 'case-a02', 'case-a03', ...Array.from({ length: 14 }, (_, i) =>
        'case-b' + String(i + 1).padStart(2, '0'))];
      const storyCases = Object.fromEntries(ids.map(id => [id, { status: 'solved', stage: 'report' }]));
      storyCases['case-b15'] = { status: 'active', stage: 'bench', attempts: 8, tries: 0, code: '# проверка интерфейса',
        studied: [], hintsUsed: [], cooldownUntil: 0 };
      localStorage.setItem('kodex-player-v1', JSON.stringify({
        loggedIn:true, onboarded:true, tourDone:true, investigationStarted:true, storyCases,
        cases:{ 'case-b15': { status:'solved', stage:'report', code:'# архивное решение', solvedAt:'2026-01-01', tries:2 } },
      }));
    });
    let requests = 0;
    await page.route('**/api/run', async route => {
      requests++;
      const { fnName, evidence } = route.request().postDataJSON();
      assert.equal(fnName, '');
      const canonical = evidence.at(-1);
      assert.equal(canonical.id, 'story-catalogue');
      assert.deepEqual(canonical.tests[0].vars, { before_count:6, after_count:3 });
      await route.fulfill({ json:{ compileError:null, lastResult:null,
        results:evidence.map(e => ({ evidenceId:e.id, pass:true })) } });
    });
    await page.goto(origin + '/apps/player/#/investigation', { waitUntil: 'domcontentloaded' });
    await page.getByText('Архив выставки · 0 из 8 улик').waitFor();
    await page.getByRole('button', { name:'Продолжить расследование' }).click();
    await page.getByRole('button', { name:'Отправить на проверку' }).click();
    await page.getByText('Улика из вашего кода', { exact:true }).waitFor();
    await page.getByRole('region', { name:'Что изменилось в деле' })
      .getByText('На доску уходит проверенный счётчик.', { exact:false }).waitFor();
    await page.getByRole('button', { name:'Открыть доску' }).click();
    await page.getByText('Архив выставки · 1 из 8 улик').waitFor();
    await page.getByText('Разница: 3', { exact:false }).waitFor();
    await page.reload();
    await page.getByText('Архив выставки · 1 из 8 улик').waitFor();
    assert.equal(requests, 1);
    const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem('kodex-player-v1')));
    assert.equal(persisted.cases['case-b15'].code, '# архивное решение');
    assert.equal(persisted.agent.credits, 20);
  } finally { await page.close(); }
});

test('a learner retries, solves the first three scenes, and sees the early finding', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 }, reducedMotion: 'reduce' });
  try {
    await page.addInitScript(() => {
      if (!localStorage.getItem('kodex-player-v1')) {
        localStorage.setItem('kodex-player-v1', JSON.stringify({ loggedIn:true, onboarded:true }));
      }
    });
    let requests = 0;
    await page.route('**/api/run', async route => {
      requests++;
      // Only run our fixed smoke-test snippets, not arbitrary submitted code.
      const body = route.request().postDataJSON();
      const code = [
        'print("неверная строка")', 'print("Проверка каталога")',
        'print("Зал: " + hall)', 'print(first_note)\nprint(second_note)',
      ][requests - 1];
      assert.equal(body.code.trim(), code);
      const run = spawnSync(process.env.PLAYWRIGHT_PYTHON_EXECUTABLE || 'python3', ['services/python-runner/harness.py'], {
        cwd, encoding:'utf8', input:JSON.stringify({ ...body, code }), timeout:5000,
      });
      assert.equal(run.status, 0, run.stderr);
      const result = JSON.parse(run.stdout.trim().split('\n').at(-1));
      await route.fulfill({ json:result });
    });
    await page.goto(origin + '/apps/player/#/hub', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name:'Открыть расследование' }).click();
    await page.locator('.investigation-prologue').getByRole('heading', { name:'Дело о пропавшем финале' }).waitFor();
    assert.match(await page.locator('.investigation-prologue').innerText(), /На месте трёх ученических проектов пустые ячейки/);
    assert.equal(await page.locator('.story-scene').count(), 0);
    await assertNoPageOverflow(page);
    await page.getByRole('button', { name:'Начать расследование' }).click();
    await page.getByRole('heading', { name:'Первая строка сводки' }).waitFor();
    await page.locator('.story-scene').getByText('Павел, дежурный техник', { exact:false }).waitFor();
    assert.match(await page.locator('#task-full').innerText(), /Напечатайте ровно одну строку/);
    await assertNoPageOverflow(page);
    const enterCode = async code => {
      const field = page.locator('.CodeMirror textarea');
      await field.press('Control+a');
      await page.keyboard.insertText(code);
    };
    await enterCode('print("неверная строка")');
    await page.getByRole('button', { name:'Отправить на проверку' }).click();
    await page.getByRole('button', { name:'Вернуться на верстак' }).click();
    await page.getByRole('heading', { name:'Первая строка сводки' }).waitFor();
    await enterCode('print("Проверка каталога")');
    await page.getByRole('button', { name:'Отправить на проверку' }).click();
    await page.getByRole('region', { name:'Что изменилось в деле' })
      .getByText('Штаб принял сводку.', { exact:false }).waitFor();
    await page.getByRole('button', { name:'Следующая сцена' }).click();
    await page.getByRole('heading', { name:'Зал проверки' }).waitFor();
    await page.getByText('Дежурный переслал короткое', { exact:false }).waitFor();
    assert.match(await page.locator('.story-scene').innerText(), /Сцена 2 из 53/i);
    await page.reload();
    await page.getByRole('heading', { name:'Зал проверки' }).waitFor();
    await enterCode('print("Зал: " + hall)');
    await page.getByRole('button', { name:'Отправить на проверку' }).click();
    await page.getByRole('button', { name:'Следующая сцена' }).click();
    await page.getByRole('heading', { name:'Две карточки журнала' }).waitFor();
    await enterCode('print(first_note)\nprint(second_note)');
    await page.getByRole('button', { name:'Отправить на проверку' }).click();
    await page.getByRole('region', { name:'Что изменилось в деле' })
      .getByText('Первая находка: снимок каталога сохранился.', { exact:false }).waitFor();
    await page.getByRole('button', { name:'Следующая сцена' }).click();
    await page.getByRole('heading', { name:'Полный снимок каталога' }).waitFor();
    assert.equal(requests, 4);
    const state = await page.evaluate(() => JSON.parse(localStorage.getItem('kodex-player-v1')));
    assert.equal(state.investigationStarted, true);
    assert.equal(state.storyCases['case-a01'].status, 'solved');
    assert.equal(state.storyCases['case-a01'].attempts, 7);
  } finally { await page.close(); }
});

test('prologue preserves an existing draft and is available again from the board', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 800 }, reducedMotion: 'reduce' });
  try {
    await page.addInitScript(() => {
      if (!localStorage.getItem('kodex-player-v1')) {
        localStorage.setItem('kodex-player-v1', JSON.stringify({ loggedIn:true, onboarded:true,
          storyCases:{ 'case-a01':{status:'active',stage:'bench',studied:[], code:'# мой незаконченный код',attempts:5} } }));
      }
    });
    await page.goto(origin + '/apps/player/#/case/case-a01/bench', { waitUntil:'domcontentloaded' });
    await page.getByText('Ваши решения и черновики на месте.', { exact:false }).waitFor();
    await page.getByRole('button', { name:'Продолжить расследование' }).click();
    await page.getByRole('heading', { name:'Первая строка сводки' }).waitFor();
    await page.locator('.CodeMirror').getByText('# мой незаконченный код').waitFor();
    await page.getByRole('button', { name:'Доска расследования' }).click();
    await page.getByRole('button', { name:'Перечитать пролог' }).click();
    await page.getByRole('button', { name:'Продолжить расследование' }).click();
    await page.locator('.CodeMirror').getByText('# мой незаконченный код').waitFor();
    await assertNoPageOverflow(page);
    const state = await page.evaluate(() => JSON.parse(localStorage.getItem('kodex-player-v1')));
    assert.equal(state.storyCases['case-a01'].attempts, 5);
  } finally { await page.close(); }
});

test('the 53 scenes form a single click-through campaign ending at the verdict', { timeout:90000 }, async () => {
  const page = await browser.newPage({ viewport:{ width:1366, height:900 }, reducedMotion:'reduce' });
  try {
    await page.addInitScript(() => {
      if (!localStorage.getItem('kodex-player-v1')) {
        localStorage.setItem('kodex-player-v1', JSON.stringify({ loggedIn:true, onboarded:true }));
      }
    });
    let requests = 0;
    // Drive the real player through every screen. Python correctness is separate
    // from this navigation test; mirror a successful runner response and proof.
    await page.route('**/api/run', async route => {
      const { fnName, evidence } = route.request().postDataJSON();
      requests++;
      await route.fulfill({ json:{ compileError:null, lastResult:fnName ? evidence.at(-1).tests[0].expect : null,
        results:evidence.map(e => ({ evidenceId:e.id, pass:true })) } });
    });
    await page.goto(origin + '/apps/player/#/investigation', { waitUntil:'domcontentloaded' });
    await page.getByRole('button', { name:'Начать расследование' }).click();
    for (let n = 1; n <= 53; n++) {
      await page.locator('.story-scene').getByText(`Сцена ${n} из 53`, { exact:true }).waitFor();
      await page.getByRole('button', { name:'Отправить на проверку' }).click();
      await page.getByRole('region', { name:'Что изменилось в деле' }).waitFor();
      if (n < 53) await page.getByRole('button', { name:'Следующая сцена' }).click();
    }
    await page.getByLabel('График по вашему решению').locator('svg').waitFor();
    await page.getByRole('button', { name:'Собрать финальный отчёт' }).click();
    await page.getByText('Архив выставки · 8 из 8 улик').waitFor();
    await page.getByRole('radio', { name:'Марина, куратор' }).check();
    await page.getByRole('radio', { name:'Три карточки из В-17 перевели в черновики' }).check();
    await page.getByRole('radio', { name:'В заявке З-31 до переноса зафиксировали перепутанных авторов' }).check();
    await page.getByRole('button', { name:'Проверить версию' }).click();
    await page.getByRole('heading', { name:'Тайна раскрыта' }).waitFor();
    assert.equal(requests, 53);
  } finally { await page.close(); }
});

test('fresh mobile players can skip the intro, tap the editor, and retain a draft', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 680 }, isMobile: true, hasTouch: true });
  try {
    await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Пропустить заставку' }).click();
    await page.getByRole('button', { name: 'Принять приглашение' }).click();
    await page.locator('#kx-name').fill('Новый агент');
    await page.getByRole('button', { name: 'Создать досье' }).click();
    await page.getByRole('button', { name: 'К расследованию' }).click();
    await page.getByRole('button', { name: 'Начать расследование' }).click();
    await page.getByRole('button', { name: 'К редактору' }).tap();
    const editor = page.locator('.CodeMirror');
    const editable = editor.locator('.CodeMirror-code');
    await editable.tap();
    assert.equal(await editor.evaluate(el => el.CodeMirror.hasFocus()), true);
    assert.ok((await bounds(page.locator('.bench-editor-col'))).height >= 220);
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('print("Проверка каталога")');
    await page.getByText('черновик сохранён', { exact: false }).waitFor();
    await page.reload();
    await editor.waitFor();
    assert.equal(await editor.evaluate(el => el.CodeMirror.getValue()), 'print("Проверка каталога")');
    await assertNoPageOverflow(page);
  } finally { await page.close(); }
});

test('story case controls fit the first scene at narrow and tablet widths', async () => {
  for (const width of [320, 390, 767, 768, 800, 900, 1366]) {
    const page = await browser.newPage({ viewport: { width, height: width <= 390 ? 680 : 850 }, reducedMotion: 'reduce' });
    try {
      await page.addInitScript(() => {
        if (!localStorage.getItem('kodex-player-v1')) {
          localStorage.setItem('kodex-player-v1', JSON.stringify({ loggedIn:true, onboarded:true }));
        }
      });
      await page.goto(origin + '/apps/player/#/investigation/prologue', { waitUntil:'domcontentloaded' });
      await page.getByRole('button', { name:'Начать расследование' }).click();
      await page.locator('.CodeMirror').waitFor();
      await page.getByRole('button', { name:'Покинуть кабинет' }).click({ trial: true });
      const stage = await bounds(page.locator('.stagebar'));
      for (const button of await page.locator('.stagebar button').all()) {
        const box = await bounds(button);
        assert.ok(box.x >= 0 && box.x + box.width <= width + 1);
        assert.ok(box.y + box.height <= stage.y + stage.height + 1);
      }
      const col = await bounds(page.locator('.bench-editor-col'));
      const editor = await bounds(page.locator('.CodeMirror'));
      const helper = await bounds(page.getByRole('button', { name: 'Джарвисмен', exact: true }));
      assert.ok(editor.height >= 219 && col.y + col.height + 1 >= editor.y + editor.height,
        `Editor at ${width}px must fit its column: ${JSON.stringify({ editor, col })}`);
      if (width >= 768) assert.ok(helper.x + helper.width <= editor.x);
      await assertNoPageOverflow(page);
      await page.getByRole('button', { name:'Черновой прогон' }).click({ trial:true });
      await page.getByRole('button', { name:'Отправить на проверку' }).click({ trial:true });
      if (width === 768) {
        let run = 0;
        await page.route('**/api/run', async route => {
          const { evidence } = route.request().postDataJSON();
          run += 1;
          await route.fulfill({ json: { compileError:null, lastResult:null,
            results:evidence.map(row => ({ evidenceId:row.id, pass:run > 1 })) } });
        });
        await page.getByRole('button', { name:'Отправить на проверку' }).click();
        await page.getByRole('button', { name:'Вернуться на верстак' }).waitFor();
        await assertNoPageOverflow(page);
        await page.getByRole('button', { name:'Вернуться на верстак' }).click();
        await page.getByRole('button', { name:'Отправить на проверку' }).click();
        await page.getByRole('region', { name:'Что изменилось в деле' }).waitFor();
        await assertNoPageOverflow(page);
      }
    } finally { await page.close(); }
  }
});
