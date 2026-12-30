// Prefer Cloudflare's verified Worker context. Other runtimes must verify the signed JWT.
const keyLifetime = 60 * 60 * 1000;
const keyCache = new Map();
const decoder = new TextDecoder('utf-8', { fatal: true });

function decode(segment) {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) throw new Error('Invalid JWT segment');
  return Uint8Array.from(atob(segment.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
}

async function signingKeys(issuer, refresh = false) {
  const cached = keyCache.get(issuer);
  if (cached?.pending) return cached.pending;
  if (!refresh && cached?.expires > Date.now()) return cached.keys;

  const pending = (async () => {
    const response = await fetch(issuer + '/cdn-cgi/access/certs', {
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error('Access signing keys unavailable');
    const { keys } = await response.json();
    if (!Array.isArray(keys)) throw new Error('Invalid Access signing keys');
    keyCache.set(issuer, { keys, expires: Date.now() + keyLifetime });
    return keys;
  })();
  keyCache.set(issuer, { pending });
  try {
    return await pending;
  } catch (error) {
    keyCache.delete(issuer);
    throw error;
  }
}

function deny(reason) {
  // Log only a fixed reason code. Never include request headers or identity data.
  console.warn('Recall auth denied:', reason);
  return null;
}

export async function authenticate(request, env, ctx) {
  const domain = env.ACCESS_TEAM_DOMAIN?.trim().toLowerCase();
  const audience = env.ACCESS_AUD?.trim();
  if (!domain || !audience || !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(domain)) {
    console.error('Recall auth requires ACCESS_TEAM_DOMAIN (team.cloudflareaccess.com) and ACCESS_AUD.');
    return null;
  }

  // A native Access decision is authoritative. Never retry a rejected identity via headers.
  if (ctx?.access != null) {
    if (ctx.access.aud !== audience) return deny('access_audience_mismatch');
    try {
      const identity = await ctx.access.getIdentity();
      const email = typeof identity?.email === 'string' ? identity.email.trim() : '';
      return email ? email.toLowerCase() : deny('access_email_missing');
    } catch {
      return deny('access_identity_unavailable');
    }
  }

  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return ctx ? deny('access_context_and_token_missing') : null;
  const issuer = 'https://' + domain;

  let stage = 'jwt_decode';
  const reject = reason => ctx ? deny(reason) : null;
  try {
    const segments = token.split('.');
    if (segments.length !== 3) return reject(stage);
    const [header, payload, signature] = segments.map(decode);
    const { alg, kid } = JSON.parse(decoder.decode(header));
    if (alg !== 'RS256' || typeof kid !== 'string' || !kid) return reject('jwt_header');

    stage = 'jwt_keys_unavailable';
    const matches = key => key?.kid === kid && key.kty === 'RSA';
    let jwk = (await signingKeys(issuer)).find(matches);
    if (!jwk) jwk = (await signingKeys(issuer, true)).find(matches);
    if (!jwk) return reject('jwt_key_unknown');
    stage = 'jwt_signature';
    const algorithm = 'RSASSA-PKCS1-v1_5';
    const key = await crypto.subtle.importKey('jwk', jwk, { name: algorithm, hash: 'SHA-256' }, false, ['verify']);
    const signed = new TextEncoder().encode(segments[0] + '.' + segments[1]);
    if (!await crypto.subtle.verify(algorithm, key, signature, signed)) return reject(stage);

    stage = 'jwt_claims';
    const claims = JSON.parse(decoder.decode(payload));
    const now = Date.now() / 1000;
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== issuer || !audiences.includes(audience) ||
        !Number.isFinite(claims.exp) || claims.exp <= now ||
        (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || claims.nbf > now))) return reject(stage);

    const email = typeof claims.email === 'string' ? claims.email.trim() : '';
    if (email) return email.toLowerCase();
    return typeof claims.sub === 'string' && claims.sub.trim() ? claims.sub : reject('jwt_identity_missing');
  } catch {
    return reject(stage);
  }
}
