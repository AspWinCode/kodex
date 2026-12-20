import { randomBytes, timingSafeEqual } from 'node:crypto';

const sessions = new Map();
const TTL = 8 * 60 * 60 * 1000;
const COOKIE = 'kodex_session';

function sessionId(req) {
  return (req.headers.cookie || '').split(';').map(s => s.trim())
    .find(s => s.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
}

export function createStudentSession(res, externalRef) {
  const now = Date.now();
  for (const [id, session] of sessions) if (session.expires <= now) sessions.delete(id);
  const id = randomBytes(32).toString('hex');
  sessions.set(id, { externalRef, expires: now + TTL });
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', COOKIE + '=' + id + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + TTL / 1000 + secure);
}

export function studentOwnsProgress(req, externalRef) {
  const session = sessions.get(sessionId(req));
  return !!session && session.expires > Date.now() && session.externalRef === externalRef;
}

export function studioAuthorized(req) {
  const secret = process.env.STUDIO_API_TOKEN;
  const supplied = req.headers.authorization;
  if (!secret || typeof supplied !== 'string') return false;
  const expected = Buffer.from('Bearer ' + secret);
  const actual = Buffer.from(supplied);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
