// Pembuat Firebase-like ID token RS256 untuk test (kunci RSA dibuat on-the-fly).

const enc = new TextEncoder();

export function b64url(input) {
  const bytes = typeof input === 'string' ? enc.encode(input) : new Uint8Array(input);
  return Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function createKeyPair(kid) {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify']
  );
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  return { kid, privateKey: pair.privateKey, jwk: { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', use: 'sig', kid } };
}

export async function signToken(key, payload, headerOverrides = {}) {
  const header = { alg: 'RS256', kid: key.kid, typ: 'JWT', ...headerOverrides };
  const h = b64url(JSON.stringify(header));
  const p = b64url(JSON.stringify(payload));
  const sig = await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, key.privateKey, enc.encode(`${h}.${p}`));
  return `${h}.${p}.${b64url(sig)}`;
}

export function basePayload(nowSec, overrides = {}) {
  return {
    iss: 'https://securetoken.google.com/amcreative-283ad',
    aud: 'amcreative-283ad',
    auth_time: nowSec - 5,
    user_id: 'uid_test_123',
    sub: 'uid_test_123',
    iat: nowSec - 5,
    exp: nowSec + 3600,
    email: 'Pelanggan.Baru@Gmail.com',
    email_verified: false,
    name: 'Rizky Pratama',
    firebase: { identities: {}, sign_in_provider: 'password' },
    ...overrides,
  };
}

export function makeJwksFetch(jwks, { maxAge = 19000, onFetch } = {}) {
  let calls = 0;
  const fn = async (url) => {
    calls += 1;
    onFetch?.(url);
    return new Response(JSON.stringify({ keys: jwks }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${maxAge}, must-revalidate` },
    });
  };
  fn.calls = () => calls;
  return fn;
}
