
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';

const PREFIX = '/api/public';
const COOKIE = 'kodex_public_session';
const CODE_TTL = 10 * 60_000;
const LIMIT_WINDOW = 10 * 60_000;
const SESSION_TTL = 30 * 24 * 60 * 60_000;
const MAX_CHECKS = 5;
const MAX_SENDS = 3;
const MAX_IP_SENDS = 20;
const MAX_IP_CHECKS = 40;
const MAX_SESSION_PER_ACCOUNT = 10;

const asMap = () => Object.create(null);
const emptyStore = () => ({ accounts: asMap(), challenges: asMap(), sessions: asMap(), progress: asMap(), limits: asMap() });
const plain = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const emailOf = input => {
  if (typeof input !== 'string') return null;
  const value = input.trim().toLowerCase();
  if (value.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_{}|~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value)) return null;
  const [local, domain] = value.split('@');
  if (local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..') ||
      domain.split('.').some(s => s.length > 63 || s.startsWith('-') || s.endsWith('-'))) return null;
  return value;
};

function answer(res, status, value, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(value));
  return true;
}
function json(req, limit) {
  return new Promise((resolve, reject) => {
    const data = [];
    let size = 0;
    req.on('error', reject);
    req.on('data', chunk => {
      size += chunk.length;
      if (size <= limit) data.push(chunk);
      else data.length = 0;
    });
    req.on('end', () => {
      if (size > limit) return resolve({ status: 413 });
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return resolve({ status: 415 });
      try {
        const payload = JSON.parse(Buffer.concat(data).toString('utf8'));
        resolve(plain(payload) ? { payload } : { status: 400 });
      } catch {
        resolve({ status: 400 });
      }
    });
  });
}
function sameLengthEqual(known, candidate) {
  return known.length === candidate.length && timingSafeEqual(Buffer.from(known), Buffer.from(candidate));
}
function cookieValue(req) {
  const values = (req.headers.cookie || '').split(';').map(v => v.trim()).filter(v => v.startsWith(COOKIE + '='));
  if (values.length !== 1) return null;
  const raw = values[0].slice(COOKIE.length + 1);
  return /^[a-f0-9]{64}$/.test(raw) ? raw : null;
}

function makeStore(dataDir) {
  const filename = join(dataDir, 'public-accounts-v1.json');
  let chain = Promise.resolve();
  return fn => {
    const work = chain.then(async () => {
      await mkdir(dataDir, { recursive: true, mode: 0o700 });
      let db;
      try {
        db = JSON.parse(await readFile(filename, 'utf8'));
        if (!plain(db) || !Object.keys(emptyStore()).every(k => plain(db[k]))) throw new Error('Public account store format invalid');
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
        db = emptyStore();
      }
      const { write = false, value } = fn(db);
      if (write) {
        const temp = filename + '.' + randomBytes(12).toString('hex') + '.tmp';
        try {
          const handle = await open(temp, 'wx', 0o600);
          try { await handle.writeFile(JSON.stringify(db), 'utf8'); await handle.sync(); }
          finally { await handle.close(); }
          await rename(temp, filename);
        } finally {
          await rm(temp, { force: true });
        }
      }
      return value;
    });
    chain = work.catch(() => {});
    return work;
  };
}

function prune(db, now) {
  for (const [k,v] of Object.entries(db.challenges)) if (v.expires <= now) delete db.challenges[k];
  for (const [k,v] of Object.entries(db.sessions)) if (v.expires <= now) delete db.sessions[k];
  for (const [k,v] of Object.entries(db.limits)) if (v.expires <= now) delete db.limits[k];
}
function withinLimit(db, key, now, max) {
  const entry = db.limits[key] || { count: 0, expires: now + LIMIT_WINDOW };
  if (entry.count >= max) return false;
  entry.count += 1;
  db.limits[key] = entry;
  return true;
}

/**
 * Standalone single-process public login and self-owned progress storage.
 * dataDir MUST be private (not served by static paths). Do not share it between workers.
 * sendCode is a required provider adapter; this module never mails without injection.
 * Persist a dedicated random 32+ byte secret across process restarts.
 * progress state is a client snapshot, never proof of entitlement or assessment.
 * sourceFor(req) may read a strict, trusted proxy address if network config sanitizes it.
 */
export function createPublicAccountHandler({
  dataDir, sendCode, secret, publicOrigin, secureCookies = true, now = Date.now,
  sourceFor = req => req.socket.remoteAddress || 'unknown',
} = {}) {
  if (!dataDir || typeof sendCode !== 'function' ||
      !(typeof secret === 'string' || Buffer.isBuffer(secret)) || Buffer.byteLength(secret) < 32) {
    throw new TypeError('Public account storage, mail adapter and dedicated secret are required');
  }
  const parsedOrigin = new URL(publicOrigin);
  if (parsedOrigin.origin !== publicOrigin || !['https:', 'http:'].includes(parsedOrigin.protocol) ||
      (secureCookies && parsedOrigin.protocol !== 'https:')) throw new TypeError('Invalid public origin');
  const useStore = makeStore(dataDir);
  const mac = (label, text) => createHmac('sha256', secret).update(label).update('\0').update(text).digest('hex');
  const sessionHeader = (token, age) => COOKIE + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + age +
    (secureCookies ? '; Secure' : '');
  function findSession(db, req, time) {
    const token = cookieValue(req);
    if (!token) return null;
    const id = mac('session', token);
    const session = db.sessions[id];
    if (!session || session.expires <= time) return null;
    const account = db.accounts[session.addressKey];
    return account ? { id, account } : null;
  }

  return async function handlePublicAccount(req, res) {
    const pathname = (req.url || '').split('?')[0];
    const endpoints = {
      [PREFIX + '/auth/request-code']: ['POST'],
      [PREFIX + '/auth/verify-code']: ['POST'],
      [PREFIX + '/auth/me']: ['GET'],
      [PREFIX + '/auth/logout']: ['POST'],
      [PREFIX + '/progress']: ['GET','PUT'],
    };
    if (!Object.hasOwn(endpoints, pathname)) return false;
    const allowed = endpoints[pathname];
    if (!allowed.includes(req.method)) return answer(res, 405, { error: 'method_not_allowed' }, { Allow: allowed.join(', ') });
    if (req.method !== 'GET' && req.headers.origin !== publicOrigin) return answer(res, 403, { error: 'origin_not_allowed' });
    try {
      if (pathname === PREFIX + '/auth/request-code' || pathname === PREFIX + '/auth/verify-code') {
        const body = await json(req, 2048);
        if (!body.payload) return answer(res, body.status, { error: 'invalid_body' });
        const email = emailOf(body.payload.email);
        if (!email) return answer(res, 400, { error: 'invalid_email' });
        const addressKey = mac('address', email);
        const source = mac('source', String(sourceFor(req) || 'unknown').slice(0, 100));
        if (pathname.endsWith('/request-code')) {
          const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
          const nonce = randomBytes(16).toString('hex');
          const shouldSend = await useStore(db => {
            const time = now();
            prune(db, time);
            if (!withinLimit(db, 'send-source:' + source, time, MAX_IP_SENDS) ||
                !withinLimit(db, 'send-address:' + addressKey, time, MAX_SENDS)) return { write: true, value: false };
            db.challenges[addressKey] = {
              nonce, digest: mac('verify', addressKey + ':' + nonce + ':' + code),
              expires: time + CODE_TTL, failures: 0,
            };
            return { write: true, value: true };
          });
          if (shouldSend) {
            try { await sendCode({ email, code }); } catch {
              await useStore(db => {
                if (db.challenges[addressKey]?.nonce !== nonce) return {};
                delete db.challenges[addressKey];
                return { write: true };
              });
              return answer(res, 503, { error: 'mail_unavailable' });
            }
          }
          return answer(res, 202, { ok: true });
        }
        const code = body.payload.code;
        if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return answer(res, 400, { error: 'invalid_code' });
        const login = await useStore(db => {
          const time = now();
          prune(db, time);
          if (!withinLimit(db, 'check-source:' + source, time, MAX_IP_CHECKS)) return { write: true };
          const challenge = db.challenges[addressKey];
          if (!challenge || challenge.failures >= MAX_CHECKS) return { write: true };
          const digest = mac('verify', addressKey + ':' + challenge.nonce + ':' + code);
          if (!sameLengthEqual(challenge.digest, digest)) {
            challenge.failures += 1;
            return { write: true };
          }
          delete db.challenges[addressKey];
          const account = db.accounts[addressKey] ||= { id: 'public_' + randomBytes(16).toString('hex'), email };
          const token = randomBytes(32).toString('hex');
          const prior = findSession(db, req, time);
          if (prior) delete db.sessions[prior.id];
          const sessions = Object.entries(db.sessions).filter(([,v]) => v.addressKey === addressKey)
            .sort((a,b) => a[1].expires - b[1].expires);
          for (const [old] of sessions.slice(0, Math.max(0, sessions.length - MAX_SESSION_PER_ACCOUNT + 1))) delete db.sessions[old];
          db.sessions[mac('session', token)] = { addressKey, expires: time + SESSION_TTL };
          return { write: true, value: { token, account } };
        });
        if (!login) return answer(res, 401, { error: 'invalid_or_expired_code' });
        return answer(res, 200, { account: login.account }, { 'Set-Cookie': sessionHeader(login.token, SESSION_TTL / 1000) });
      }
      if (pathname.endsWith('/logout')) {
        await useStore(db => {
          const session = findSession(db, req, now());
          if (!session) return {};
          delete db.sessions[session.id];
          return { write: true };
        });
        return answer(res, 200, { ok: true }, { 'Set-Cookie': sessionHeader('', 0) });
      }
      const account = await useStore(db => ({ value: findSession(db, req, now())?.account }));
      if (!account) return answer(res, 401, { error: 'authentication_required' });
      if (pathname.endsWith('/me')) return answer(res, 200, { account });
      if (req.method === 'GET') {
        const progress = await useStore(db => ({
          value: db.progress[account.id] || { revision: 0, state: null },
        }));
        return answer(res, 200, progress);
      }

      const body = await json(req, 512 * 1024);
      if (!body.payload) return answer(res, body.status, { error: 'invalid_body' });
      const { revision, state } = body.payload;
      if (!plain(state) || !Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER) {
        return answer(res, 400, { error: 'invalid_snapshot' });
      }
      const result = await useStore(db => {
        if (findSession(db, req, now())?.account.id !== account.id) return { value: { status: 401, error: 'authentication_required' } };
        const current = db.progress[account.id]?.revision || 0;
        if (revision !== current) return { value: { status: 409, error: 'revision_conflict', revision: current } };
        const saved = { revision: current + 1, state };
        db.progress[account.id] = saved;
        return { write: true, value: { status: 200, ...saved } };
      });
      const { status, ...payload } = result;
      return answer(res, status, payload);
    } catch {
      return answer(res, 503, { error: 'public_accounts_unavailable' });
    }
  };
}
