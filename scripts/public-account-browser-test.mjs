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


test('external account imports guest once and restores server state on another browser', async () => {
  let remote = null, revision = 0;
  async function mock(page) {
    let signedIn = false;
    await page.route('**/api/public/**', async route => {
      const endpoint = new URL(route.request().url()).pathname;
      const send = (json, status = 200) => route.fulfill({ json, status });
      const account = { id: 'testing', email:'tester@example.com' };
      if (endpoint.endsWith('/config')) return send({ accountsEnabled: true });
      if (endpoint.endsWith('/auth/me')) return signedIn ? send({ account }) : send({}, 401);
      if (endpoint.endsWith('/auth/request-code')) return send({ ok: true });
      if (endpoint.endsWith('/auth/verify-code')) {
        assert.equal(route.request().postDataJSON().code, '123456');
        signedIn = true;
        return send({ account });
      }
      if (endpoint.endsWith('/auth/logout')) { signedIn = false; return send({ ok:true }); }
      if (endpoint.endsWith('/progress')) {
        if (!signedIn) return send({}, 401);
        if (route.request().method() === 'PUT') {
          const data = route.request().postDataJSON();
          if (data.revision !== revision) return send({}, 409);
          assert.equal(data.state.lmsExternalRef, undefined);
          remote = data.state;
          revision++;
        }
        return send({ revision, state: remote });
      }
      return route.abort();
    });
  }
  async function login(page) {
    await page.getByRole('button', { name:'Сохранить прогресс' }).click();
    await page.getByLabel('Почта').fill('tester@example.com');
    await page.getByRole('button', { name:'Получить код' }).click();
    await page.getByLabel('Код из письма').fill('123456');
    await page.getByRole('button', { name:'Войти', exact:true }).click();
    await page.getByRole('button', { name:'Аккаунт', exact:true }).waitFor();
  }
  const first = await browser.newPage({ viewport:{ width:320, height:680 }, reducedMotion:'reduce' });
  const second = await browser.newPage({ viewport:{ width:768, height:800 }, reducedMotion:'reduce' });
  try {
    await mock(first);
    await mock(second);
    for (const [page, callsign] of [[first, 'ПЕРВЫЙ ГОСТЬ'], [second, 'ДРУГОЙ ГОСТЬ']]) {
      await page.addInitScript(callsign => {
        if (!localStorage.getItem('kodex-player-v1')) localStorage.setItem('kodex-player-v1', JSON.stringify({
          loggedIn:true, onboarded:true,
          agent:{ callsign, reputation:0, credits:20, hintTokens:1, badges:[], streak:0 },
        }));
      }, callsign);
      await page.goto(origin + '/apps/player/#/investigation/prologue');
      await login(page);
    }
    assert.equal(remote.agent.callsign, 'ПЕРВЫЙ ГОСТЬ');
    await second.locator('.topbar-agent').getByText('ПЕРВЫЙ ГОСТЬ').waitFor();
    assert.equal(await second.evaluate(() => JSON.parse(localStorage.getItem('kodex-player-v1')).agent.callsign), 'ДРУГОЙ ГОСТЬ');
    await second.getByRole('button', { name:'Аккаунт',exact:true }).click();
    await second.getByRole('button', { name:'Выйти',exact:true }).click();
    await second.locator('.topbar-agent').getByText('ДРУГОЙ ГОСТЬ').waitFor();
    await second.getByRole('button', { name:'Сохранить прогресс',exact:true }).waitFor();
  } finally { await first.close(); await second.close(); }
});
