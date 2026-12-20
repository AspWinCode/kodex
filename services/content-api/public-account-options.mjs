// Server-only adapter; deliberately disabled until a private email relay is configured.
import path from 'node:path';

function exclusiveHttpsRelay(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Public account email relay must be a valid HTTPS URL'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('Public account email relay requires an HTTPS URL without embedded credentials or parameters');
  }
  return url.href;
}

function readPublicOrigin(value, isProduction) {
  let url;
  try { url = new URL(value); } catch { throw new Error('KODEX_PUBLIC_ORIGIN must be an origin'); }
  if (value !== url.origin || (url.protocol !== 'https:' && !(!isProduction &&
      url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
    throw new Error('KODEX_PUBLIC_ORIGIN must be an HTTPS origin (loopback HTTP is allowed outside production)');
  }
  return url;
}

export function createRelayCodeSender({ url, token, fetchImpl = globalThis.fetch }) {
  const target = exclusiveHttpsRelay(url);
  if (!token || /[\r\n]/.test(token)) throw new Error('Public account email relay token is missing or invalid');
  return async ({ email, code }) => {
    const response = await fetchImpl(target, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ template: 'kodex-sign-in', to: email, variables: { code } }),
      signal: AbortSignal.timeout(6000),
      redirect: 'error',
    });
    if (!response.ok) throw new Error('Public account email relay did not accept the request');
  };
}

export function readPublicAccountOptions(env, root, dataDir) {
  if (env.KODEX_PUBLIC_ACCOUNTS_ENABLED !== '1') return null;
  const origin = readPublicOrigin(env.KODEX_PUBLIC_ORIGIN, env.NODE_ENV === 'production');
  const secret = env.KODEX_PUBLIC_ACCOUNTS_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32 || secret === env.SSO_KODEX_SHARED_SECRET) {
    throw new Error('Public accounts require a separate secret of at least 32 bytes');
  }
  const privateDir = path.resolve(dataDir, 'public-accounts');
  for (const publicDir of [path.join(root, 'apps'), path.join(root, 'packages')]) {
    const relative = path.relative(publicDir, privateDir);
    if (!relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep))) {
      throw new Error('Public account data directory must not be under a static directory');
    }
  }
  return {
    publicOrigin: origin.origin,
    secureCookies: origin.protocol === 'https:',
    secret,
    dataDir: privateDir,
    sendCode: createRelayCodeSender({ url: env.KODEX_PUBLIC_EMAIL_RELAY_URL, token: env.KODEX_PUBLIC_EMAIL_RELAY_TOKEN }),
  };
}
