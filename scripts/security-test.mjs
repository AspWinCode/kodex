import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { once } from 'node:events';

test('student isolation and Studio authorization', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'kodex-security-'));
  const listener = net.createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const secret = 'test-sso-secret';
  const child = spawn(process.execPath, ['services/content-api/server.mjs'], {
    env: { ...process.env, NODE_ENV: 'test', PORT: String(port), KODEX_DATA_DIR: dir,
      SSO_KODEX_SHARED_SECRET: secret, STUDIO_API_TOKEN: 'test-studio-token',
      LMS_PROGRESS_SYNC_URL: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    await Promise.race([
      once(child.stdout, 'data'),
      once(child, 'exit').then(() => { throw new Error('server exited'); }),
    ]);
    const base = 'http://127.0.0.1:' + port;
    const request = (url, options) => fetch(base + url, options);
    const enc = x => Buffer.from(JSON.stringify(x)).toString('base64url');
    const header = enc({ alg: 'HS256' });
    const payload = enc({ iss: 'tirskix-lms', aud: 'kodex', external_ref: 'lp-student-1',
      exp: Math.floor(Date.now() / 1000) + 60, jti: 'unique-test-id' });
    const signature = createHmac('sha256', secret).update(header + '.' + payload).digest('base64url');
    const token = [header, payload, signature].join('.');
    assert.equal((await request('/api/lms-progress/lp-student-1')).status, 401);
    const login = await request('/api/auth/sso?token=' + token, { redirect: 'manual' });
    assert.equal(login.status, 302);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    assert.match(login.headers.get('set-cookie'), /HttpOnly/);
    assert.equal((await request('/api/auth/sso?token=' + token, { redirect: 'manual' })).status, 401);
    const headers = { cookie, 'Content-Type': 'application/json' };
    assert.equal((await request('/api/lms-progress/lp-student-1', {
      method: 'PUT', headers, body: JSON.stringify({ state: { agent: { credits: 5 } } }),
    })).status, 200);
    assert.equal((await request('/api/lms-progress/lp-student-1', { headers })).status, 200);
    for (const method of ['GET', 'PUT', 'DELETE']) {
      assert.equal((await request('/api/lms-progress/lp-student-2', { method, headers })).status, 401);
    }
    for (const url of ['/api/content?all=1', '/api/content/test', '/api/analytics', '/api/generate-draft']) {
      assert.equal((await request(url)).status, 401);
    }
    assert.equal((await request('/api/content?all=1', {
      headers: { Authorization: 'Bearer test-studio-token' },
    })).status, 200);
    assert.equal((await request('/api/content')).status, 200);
    assert.equal((await request('/services/content-api/data/lms-progress.json')).status, 404);
    assert.equal((await request('/api/internal/lms-progress/lp-student-1')).status, 401);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, 'exit').catch(() => {});
    }
    await rm(dir, { recursive: true, force: true });
  }
});
