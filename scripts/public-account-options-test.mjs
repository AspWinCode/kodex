import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readPublicAccountOptions, createRelayCodeSender } from '../services/content-api/public-account-options.mjs';

const root = path.resolve('example-kodex');
const data = path.join(root, 'data');
const env = { NODE_ENV:'production', KODEX_PUBLIC_ACCOUNTS_ENABLED:'1',
  KODEX_PUBLIC_ORIGIN:'https://kodex.example', KODEX_PUBLIC_ACCOUNTS_SECRET:'x'.repeat(32),
  KODEX_PUBLIC_EMAIL_RELAY_URL:'https://relay.example/send', KODEX_PUBLIC_EMAIL_RELAY_TOKEN:'test-only-token' };

test('accounts are default off; unsafe production configuration is rejected', () => {
  assert.equal(readPublicAccountOptions({}, root, data), null);
  const conf = readPublicAccountOptions(env, root, data);
  assert.equal(conf.publicOrigin, 'https://kodex.example');
  assert.equal(conf.secureCookies, true);
  assert.equal(conf.dataDir, path.join(data,'public-accounts'));
  assert.throws(() => readPublicAccountOptions({...env, KODEX_PUBLIC_ORIGIN:'http://127.0.0.1:4173'}, root, data));
  assert.throws(() => readPublicAccountOptions({...env, SSO_KODEX_SHARED_SECRET:env.KODEX_PUBLIC_ACCOUNTS_SECRET}, root, data));
  assert.throws(() => readPublicAccountOptions(env, root, path.join(root,'apps','player')));
  assert.equal(readPublicAccountOptions({...env, NODE_ENV:'test', KODEX_PUBLIC_ORIGIN:'http://127.0.0.1:4173'}, root, data).secureCookies, false);
});

test('email sender posts only to its configured relay without following redirects', async () => {
  let request;
  const send = createRelayCodeSender({url:env.KODEX_PUBLIC_EMAIL_RELAY_URL,token:'test-only-token',
    fetchImpl:async (...args) => {request=args;return {ok:true};} });
  await send({email:'student@example.org',code:'123456'});
  const [url,opts] = request;
  assert.equal(url, 'https://relay.example/send');
  assert.equal(opts.redirect,'error');
  assert.deepEqual(JSON.parse(opts.body),{template:'kodex-sign-in',to:'student@example.org',variables:{code:'123456'}});
  assert.throws(() => createRelayCodeSender({url:'https://relay.example/send?token=x',token:'x'}));
});
