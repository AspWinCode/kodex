
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPublicAccountHandler } from '../services/content-api/public/accounts.mjs';

const origin = 'http://kodex.test';
const secret = 'standalone-test-only-secret-for-public-auth';
const path = '/api/public';
async function fixture(t, options = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'kodex-public-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const messages = [];
  let handler;
  const restart = () => {
    handler = createPublicAccountHandler({
      dataDir, secret, publicOrigin: origin, secureCookies: false,
      sendCode: async message => { messages.push(message); },
      ...options,
    });
  };
  restart();
  const server = createServer(async (req, res) => {
    if (!await handler(req, res)) {
      res.writeHead(404);
      res.end(JSON.stringify({ error:'not_found' }));
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const http = async (endpoint, { method = 'GET', body, cookie, requestOrigin = origin } = {}) => {
    const headers = { origin:requestOrigin, ...(body ? { 'content-type':'application/json' } : {}),
      ...(cookie ? { cookie } : {}) };
    const response = await fetch(base + endpoint, { method, headers, body: body && JSON.stringify(body) });
    return { status:response.status, data:await response.json(), cookie: response.headers.get('set-cookie'),
      cache: response.headers.get('cache-control') };
  };
  const request = email => http(path + '/auth/request-code', { method:'POST', body:{ email } });
  const verify = (email, code, cookie) => http(path + '/auth/verify-code', { method:'POST', body:{ email, code }, cookie });
  async function login(email) {
    assert.equal((await request(email)).status, 202);
    const r = await verify(email, messages.at(-1).code);
    assert.equal(r.status, 200);
    return { account:r.data.account, cookie:r.cookie.split(';')[0], rawCookie:r.cookie };
  }
  return { dataDir, messages, restart, http, request, verify, login };
}

test('verified public identities persist independently across sessions and process recreation', async t => {
  const f = await fixture(t);
  const a = await f.login('  Test.A+work@example.org ');
  assert.equal(a.account.email, 'test.a+work@example.org');
  assert.match(a.rawCookie, /^kodex_public_session=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=/);
  assert.match(a.account.id, /^public_[0-9a-f]{32}$/);
  assert.equal((await f.http(path + '/auth/me', {cookie:'kodex_session=existing-lms-cookie'})).status, 401);
  assert.equal((await f.http(path + '/progress', {cookie:a.cookie})).cache, 'no-store');
  const save = await f.http(path + '/progress', {
    method:'PUT', cookie:a.cookie, body:{revision:0, state:{ scene:5 }, externalRef:'student-4' },
  });
  assert.deepEqual(save.data, { revision:1, state:{ scene:5 } });
  f.restart();
  assert.deepEqual((await f.http(path + '/auth/me', {cookie:a.cookie})).data.account, a.account);
  const aOtherDevice = await f.login('test.a+work@example.org');
  assert.equal(aOtherDevice.account.id,a.account.id);
  assert.deepEqual((await f.http(path + '/progress', {cookie:aOtherDevice.cookie})).data, save.data);
  const b = await f.login('other@example.org');
  assert.notEqual(b.account.id, a.account.id);
  assert.deepEqual((await f.http(path + '/progress?account=' + a.account.id, {cookie:b.cookie})).data, {revision:0,state:null});
  const raw = await readFile(join(f.dataDir, 'public-accounts-v1.json'), 'utf8');
  assert.ok(!raw.includes(a.cookie.split('=')[1]), 'raw session token must not be stored');
  assert.equal((await f.http(path + '/auth/logout',{method:'POST',cookie:a.cookie})).status,200);
  assert.equal((await f.http(path + '/auth/me', {cookie:a.cookie})).status,401);
  assert.equal((await f.http(path + '/auth/me', {cookie:aOtherDevice.cookie})).status,200);
});

test('wrong origin, expired codes and replay do not authenticate', async t => {
  let time = Date.now();
  const f = await fixture(t, { now:() => time });
  assert.equal((await f.http(path + '/auth/request-code', {
    method:'POST', body:{email:'a@example.org'}, requestOrigin:'https://other.invalid',
  })).status,403);
  assert.equal(f.messages.length, 0);
  assert.equal((await f.request('a@example.org')).status,202);
  const first = f.messages[0].code;
  time += 11 * 60_000;
  assert.equal((await f.verify('a@example.org',first)).status,401);
  assert.equal((await f.request('a@example.org')).status,202);
  const current = f.messages.at(-1).code;
  const outcomes = await Promise.all([f.verify('a@example.org',current),f.verify('a@example.org',current)]);
  assert.deepEqual(outcomes.map(x => x.status).sort(),[200,401]);
});

test('rapid requests and bad codes are limited; concurrent progress writes cannot overwrite', async t => {
  const f = await fixture(t);
  const email = 'a@example.org';
  for(let i=0;i<5;i++) assert.equal((await f.request(email)).status,202);
  assert.equal(f.messages.length, 3);
  const code = f.messages.at(-1).code;
  const wrong = code === '000000' ? '000001' : '000000';
  for(let i=0;i<5;i++) assert.equal((await f.verify(email,wrong)).status,401);
  assert.equal((await f.verify(email,code)).status,401);
  const {cookie} = await f.login('b@example.org');
  const writes = await Promise.all([1,2].map(scene => f.http(path + '/progress', {
    method:'PUT', cookie, body:{revision:0, state:{scene}},
  })));
  assert.deepEqual(writes.map(r => r.status).sort(),[200,409]);
  assert.equal(writes.find(r => r.status === 409).data.revision,1);
  assert.deepEqual((await f.http(path + '/progress',{cookie})).data,writes.find(r => r.status === 200).data);
});

test('unavailable mail never emits a login code and unknown paths are not claimed', async t => {
  const f = await fixture(t,{sendCode:async () => { throw new Error('test delivery failed'); }});
  assert.equal((await f.request('a@example.org')).status,503);
  assert.equal((await f.verify('a@example.org','000000')).status,401);
  assert.equal((await f.http('/api/auth/sso')).status,404);
  assert.equal((await f.http(path + '/auth/verify-code')).status,405);
});
