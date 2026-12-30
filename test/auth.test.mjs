// Exercises Access authentication with locally signed JWTs and a fake JWKS.
import assert from 'node:assert/strict';
import test from 'node:test';
import { authenticate } from '../src/backend/lib/auth.mjs';
import { createWorker } from '../src/backend/worker.mjs';

const env = { ACCESS_TEAM_DOMAIN: 'recall-test.cloudflareaccess.com', ACCESS_AUD: 'recall-aud' };
const issuer = 'https://' + env.ACCESS_TEAM_DOMAIN;
const algorithm = {
  name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256',
};
const trusted = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
const untrusted = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
const jwk = { ...await crypto.subtle.exportKey('jwk', trusted.publicKey), kid: 'trusted' };

async function token(overrides = {}, privateKey = trusted.privateKey, kid = jwk.kid) {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: issuer, aud: ['other', env.ACCESS_AUD], exp: now + 60, nbf: now - 60,
    email: 'Learner@Example.COM', sub: 'subject-id', ...overrides,
  };
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const input = encode({ alg: 'RS256', kid }) + '.' + encode(claims);
  const signature = await crypto.subtle.sign(algorithm.name, privateKey, new TextEncoder().encode(input));
  return input + '.' + Buffer.from(signature).toString('base64url');
}

function request(jwt, headers = {}) {
  if (jwt) headers['Cf-Access-Jwt-Assertion'] = jwt;
  return new Request('https://recall.example/?DEV_AUTH_USER=forged', { headers });
}

test('Access authentication validates signatures and claims', async t => {
  let fetches = 0;
  let keys = [jwk];
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, issuer + '/cdn-cgi/access/certs');
    fetches += 1;
    return Response.json({ keys });
  });
  await t.test('valid JWT lowercases email and falls back to sub', async () => {
    assert.equal(await authenticate(request(await token()), env), 'learner@example.com');
    assert.equal(await authenticate(request(await token({ email: undefined, nbf: undefined })), env), 'subject-id');
    assert.equal(fetches, 1);
  });
  await t.test('rejects a wrong signature', async () => {
    assert.equal(await authenticate(request(await token({}, untrusted.privateKey)), env), null);
  });
  await t.test('rejects expiry, future nbf, wrong audience, and wrong issuer', async () => {
    for (const claims of [{ exp: 1 }, { nbf: 4_000_000_000 }, { aud: ['wrong'] }, { iss: 'https://other.example' }]) {
      assert.equal(await authenticate(request(await token(claims)), env), null);
    }
  });
  await t.test('rejects missing and malformed assertions and ignores plain identity headers', async () => {
    assert.equal(await authenticate(request(null, { 'Cf-Access-Authenticated-User-Email': 'forged' }), env), null);
    assert.equal(await authenticate(request('bad.token'), env), null);
  });
  await t.test('refreshes signing keys once when a kid is missing', async () => {
    keys = [...keys, { ...jwk, kid: 'rotated' }];
    assert.equal(await authenticate(request(await token({}, trusted.privateKey, 'rotated')), env), 'learner@example.com');
    assert.equal(fetches, 2);
    assert.equal(await authenticate(request(await token({}, trusted.privateKey, 'unknown')), env), null);
    assert.equal(fetches, 3);
  });
});

test('missing configuration fails closed, including for assets and config', async t => {
  const log = t.mock.method(console, 'error', () => {});
  assert.equal(await authenticate(request(await token()), { ACCESS_TEAM_DOMAIN: env.ACCESS_TEAM_DOMAIN }), null);
  const worker = createWorker(new Map([['/index.html', 'YXBw']]));
  for (const path of ['/', '/api/config']) {
    const response = await worker.fetch(new Request('https://recall.example' + path, {
      headers: { DEV_AUTH_USER: 'forged' },
    }), { DEV_AUTH_USER: 'local' });
    assert.equal(response.status, 401);
    assert.match((await response.json()).error, /Cloudflare Access/);
  }
  assert.equal(log.mock.callCount(), 3);
});

test('Worker accepts the verified Access identity for this application without a JWT header', async () => {
  const worker = createWorker(new Map([['/index.html', 'YXBw']]));
  const ctx = { access: {
    aud: env.ACCESS_AUD,
    async getIdentity() { return { email: ' Learner@Example.COM ' }; },
  } };
  const req = request(null, { 'Cf-Access-Authenticated-User-Email': 'untrusted@example.org' });
  assert.equal(await authenticate(req, env, ctx), 'learner@example.com');
  for (const path of ['/', '/api/config']) {
    const response = await worker.fetch(new Request('https://recall.example' + path), env, ctx);
    assert.equal(response.status, 200);
  }
});

test('native Access failures deny access even when a valid signed token is supplied', async t => {
  const log = t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', async () => Response.json({ keys: [jwk] }));
  const req = request(await token());
  assert.equal(await authenticate(req, env), 'learner@example.com');
  const worker = createWorker(new Map([['/index.html', 'YXBw']]));
  for (const access of [
    { aud: 'other', getIdentity: async () => ({ email: 'learner@example.com' }) },
    { aud: env.ACCESS_AUD, getIdentity: async () => undefined },
    { aud: env.ACCESS_AUD, getIdentity: async () => ({ email: '   ' }) },
    { aud: env.ACCESS_AUD, getIdentity: async () => { throw Error('sensitive details'); } },
  ]) {
    const response = await worker.fetch(req, env, { access });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'Cloudflare Access authentication required.' });
  }
  assert.deepEqual(log.mock.calls.map(call => call.arguments[1]), [
    'access_audience_mismatch', 'access_email_missing', 'access_email_missing', 'access_identity_unavailable',
  ]);
});
