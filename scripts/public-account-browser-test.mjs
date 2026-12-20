// Run: npm install --no-save --package-lock=false playwright && npx playwright install chromium
// Optional system browser: PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium node scripts/public-account-browser-test.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
  // The actual app and HTTP account handlers run together; only email delivery is replaced.
  const preload = 'data:text/javascript;base64,' + Buffer.from("import {writeFile} from 'node:fs/promises';\nconst liveFetch=globalThis.fetch;\nglobalThis.fetch=async (url, opts) => {\n  if (String(url)!==process.env.KODEX_PUBLIC_EMAIL_RELAY_URL) return liveFetch(url,opts);\n  const msg=JSON.parse(opts.body);\n  if (msg.to!=='tester@example.com'||msg.template!=='kodex-sign-in') throw Error('Unexpected local relay payload');\n  await writeFile(process.env.KODEX_TEST_MAIL_FILE,msg.variables.code,{mode:0o600});\n  return new Response(null,{status:204});\n};").toString('base64');
  server = spawn(process.execPath, ['--import',preload,'services/content-api/server.mjs'], {
    cwd, env: { ...process.env, NODE_ENV:'test', PORT:String(port), KODEX_DATA_DIR:dir,
      KODEX_PUBLIC_ACCOUNTS_ENABLED:'1', KODEX_PUBLIC_BETA_ENABLED:'1', KODEX_PUBLIC_ORIGIN:origin,
      STUDIO_API_TOKEN:'beta-browser-studio',
      KODEX_PUBLIC_ACCOUNTS_SECRET:'local-browser-test-secret-not-for-production',
      KODEX_PUBLIC_EMAIL_RELAY_URL:'https://test-relay.invalid/', KODEX_PUBLIC_EMAIL_RELAY_TOKEN:'fake-relay-token',
      KODEX_TEST_MAIL_FILE:join(dir,'latest-test-code') }, stdio:['ignore','pipe','pipe'],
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
  async function login(page) {
    await page.getByRole('button', { name:'Сохранить прогресс' }).click();
    await page.getByLabel('Почта').fill('tester@example.com');
    const requestCode = page.waitForResponse(r => r.url().endsWith('/auth/request-code'));
    await page.getByRole('button', { name:'Получить код' }).click();
    assert.equal((await requestCode).status(), 202);
    await page.getByLabel('Код из письма').fill(await readFile(join(dir,'latest-test-code'),'utf8'));
    await page.getByRole('button', { name:'Войти', exact:true }).click();
    await page.getByRole('button', { name:'Аккаунт', exact:true }).waitFor();
  }
  const first = await browser.newPage({ viewport:{ width:320, height:680 }, reducedMotion:'reduce' });
  const second = await browser.newPage({ viewport:{ width:768, height:800 }, reducedMotion:'reduce' });
  try {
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
    const remote=await first.request.get(origin + '/api/public/progress');
    assert.equal(remote.status(), 200);
    assert.equal((await remote.json()).state.agent.callsign, 'ПЕРВЫЙ ГОСТЬ');
    await second.locator('.topbar-agent').getByText('ПЕРВЫЙ ГОСТЬ').waitFor();
    assert.equal(await second.evaluate(() => JSON.parse(localStorage.getItem('kodex-player-v1')).agent.callsign), 'ДРУГОЙ ГОСТЬ');
    await second.getByRole('button', { name:'Аккаунт',exact:true }).click();
    await second.getByRole('button', { name:'Выйти',exact:true }).click();
    await second.locator('.topbar-agent').getByText('ДРУГОЙ ГОСТЬ').waitFor();
    await second.getByRole('button', { name:'Сохранить прогресс',exact:true }).waitFor();
  } finally { await first.close(); await second.close(); }
});

test('social visitor goes from a free prologue to the first scene without signing up', async () => {
  const page = await browser.newPage({ viewport:{ width:320, height:680 }, reducedMotion:'reduce' });
  try {
    await page.goto(origin + '/apps/player/?utm_source=vk&utm_medium=social&utm_campaign=kodex_beta#/investigation/prologue');
    await page.getByText('Все 53 сцены бесплатны в бете.', { exact:false }).waitFor();
    assert.equal(await page.locator('#kx-name').count(),0);
    await page.getByRole('button',{name:'Начать расследование'}).click();
    await page.getByRole('heading',{name:'Первая строка сводки'}).waitFor();
    assert.equal((await page.request.get(origin + '/api/public/auth/me')).status(), 401);
    const sizes=await page.evaluate(() => [document.documentElement.clientWidth,document.documentElement.scrollWidth]);
    assert.deepEqual(sizes,[320,320]);
    await page.reload();
    await page.getByRole('heading',{name:'Первая строка сводки'}).waitFor();
    const res=await page.request.get(origin+'/api/analytics',{headers:{authorization:'Bearer beta-browser-studio'}});
    const {betaMilestonesBySource:stats}=await res.json();
    assert.equal(stats.vk.prologue,1);
    assert.equal(stats.vk.start,1);
  } finally { await page.close(); }
});

test('first checkpoint offers an optional trial lesson while scene 19 remains open', async () => {
  const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
  try {
    await page.addInitScript(() => {
      const ids=['a01','a02','a03',...Array.from({length:14},(_,i)=>'b'+String(i+1).padStart(2,'0'))];
      const storyCases=Object.fromEntries(ids.map(id=>['case-'+id,{status:'solved',stage:'report'}]));
      storyCases['case-b15']={status:'active',stage:'bench',attempts:8,tries:0,hintsUsed:[],cooldownUntil:0,code:'print("check")',studied:[]};
      if (!localStorage.getItem('kodex-player-v1')) localStorage.setItem('kodex-player-v1',
        JSON.stringify({loggedIn:true,onboarded:true,investigationStarted:true,storyCases}));
    });
    await page.route('**/api/run',route=>{
      const {evidence}=route.request().postDataJSON();
      return route.fulfill({json:{compileError:null,lastResult:null,results:evidence.map(row=>({evidenceId:row.id,pass:true}))}});
    });
    await page.goto(origin+'/apps/player/#/case/case-b15/bench');
    await page.getByRole('button',{name:'Отправить на проверку'}).click();
    const cta=page.getByRole('link',{name:'Бесплатный пробный урок'});
    try { await cta.waitFor({timeout:5000}); } catch (e) {
      throw new Error((await page.locator('body').innerText()).slice(-1800), {cause:e});
    }
    const trial=new URL(await cta.getAttribute('href'));
    assert.equal(trial.hostname,'tirskix-academy.com');
    assert.equal(trial.searchParams.get('utm_source'),'kodex');
    await page.getByRole('button',{name:'Следующая сцена'}).click();
    await page.locator('.story-scene').getByText('Сцена 19 из 53',{exact:true}).waitFor();
    assert.equal((await page.request.get(origin+'/api/public/auth/me')).status(),401);
  } finally {await page.close();}
});
