// Run: npm install --no-save --package-lock=false playwright && npx playwright install chromium
// Optional system browser: PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium node scripts/layout-test.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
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
  for (const [width, allSolved] of [[320, false], [1366, true]]) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion: 'reduce' });
    try {
      await page.addInitScript(({ allSolved, ids }) => {
        if (localStorage.getItem('kodex-player-v1')) return;
        const cases = Object.fromEntries((allSolved ? ids : [ids[0]]).map(id => [id, {
          status: 'solved', stage: 'report', studied: [], code: 'print("Пример")', solvedAt: '2026-01-01', tries: 1,
        }]));
        localStorage.setItem('kodex-player-v1', JSON.stringify({
          loggedIn: true, onboarded: true, tourDone: true, cases,
        }));
      }, { allSolved, ids });
      await page.goto(origin + '/apps/player/#/hub', { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Доска расследования' }).click();
      await page.locator('.investigation-board').getByRole('heading', { name: 'Дело о пропавшем финале', level: 1 }).waitFor();
      assert.equal(await page.locator('.investigation-chapters > li').count(), 8);
      await assertNoPageOverflow(page);
      if (!allSolved) {
        assert.match(await page.locator('.investigation-board').innerText(), /0 из 8 улик/i);
        assert.doesNotMatch(await page.locator('.investigation-board').innerText(), /Марина|З-31/);
        assert.equal(await page.locator('#investigation-report').count(), 0);
        await page.getByRole('button', { name: 'Открыть следующую практику' }).click();
        await page.getByRole('button', { name: 'Сразу к заданию' }).click();
        await page.getByRole('button', { name: 'Черновой прогон' }).waitFor();
        assert.match(await page.locator('.investigation-context').innerText(), /Глава 1 · Практика 2\/18/i);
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
