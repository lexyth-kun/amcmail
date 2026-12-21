import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  FIREBASE_JWKS_URL,
  FirebaseAuthError,
  extractBearerToken,
  parseCacheMaxAge,
  resetJwksCache,
  verifyFirebaseIdToken,
} from '../src/firebase-auth.js';
import { b64url, basePayload, createKeyPair, makeJwksFetch, signToken } from './helpers/jwt.mjs';

const NOW_MS = Date.UTC(2026, 11, 21, 4, 0, 0);
const NOW = Math.floor(NOW_MS / 1000);

const goodKey = await createKeyPair('kid-good');
const rogueKey = await createKeyPair('kid-good'); // kid sama, kunci beda (pemalsuan)
const otherKey = await createKeyPair('kid-unknown');

beforeEach(() => resetJwksCache());

async function verify(token, fetchImpl = makeJwksFetch([goodKey.jwk]), now = NOW_MS) {
  return verifyFirebaseIdToken(token, { fetchImpl, now });
}

async function expectCode(promise, code) {
  await assert.rejects(promise, (err) => {
    assert.ok(err instanceof FirebaseAuthError, `harus FirebaseAuthError, dapat ${err}`);
    assert.equal(err.code, code);
    return true;
  });
}

test('token valid -> identitas dari payload terverifikasi', async () => {
  let fetchedUrl = '';
  const fetchImpl = makeJwksFetch([goodKey.jwk], { onFetch: (u) => (fetchedUrl = u) });
  const token = await signToken(goodKey, basePayload(NOW));
  const res = await verify(token, fetchImpl);
  assert.equal(fetchedUrl, FIREBASE_JWKS_URL);
  assert.deepEqual(res, {
    uid: 'uid_test_123',
    email: 'pelanggan.baru@gmail.com',
    name: 'Rizky Pratama',
    signInProvider: 'password',
    emailVerified: false,
    authTime: NOW - 5,
  });
});

test('JWKS di-cache sesuai max-age dan di-refetch setelah kedaluwarsa', async () => {
  const fetchImpl = makeJwksFetch([goodKey.jwk], { maxAge: 100 });
  const token = await signToken(goodKey, basePayload(NOW));
  await verify(token, fetchImpl);
  await verify(token, fetchImpl, NOW_MS + 50_000);
  assert.equal(fetchImpl.calls(), 1, 'masih dalam max-age, tidak fetch ulang');
  const later = await signToken(goodKey, basePayload(NOW + 200));
  await verify(later, fetchImpl, NOW_MS + 200_000);
  assert.equal(fetchImpl.calls(), 2, 'lewat max-age, fetch ulang');
});

test('parseCacheMaxAge', () => {
  assert.equal(parseCacheMaxAge('public, max-age=21600, must-revalidate'), 21600);
  assert.equal(parseCacheMaxAge(''), 3600);
});

test('token kedaluwarsa ditolak', async () => {
  const token = await signToken(goodKey, basePayload(NOW, { iat: NOW - 7200, auth_time: NOW - 7200, exp: NOW - 1 }));
  await expectCode(verify(token), 'TOKEN_EXPIRED');
});

test('exp tepat = now ditolak (harus exp > now)', async () => {
  const token = await signToken(goodKey, basePayload(NOW, { exp: NOW }));
  await expectCode(verify(token), 'TOKEN_EXPIRED');
});

test('audience salah ditolak', async () => {
  const token = await signToken(goodKey, basePayload(NOW, { aud: 'project-lain' }));
  await expectCode(verify(token), 'TOKEN_BAD_AUDIENCE');
});

test('issuer salah ditolak', async () => {
  const token = await signToken(goodKey, basePayload(NOW, { iss: 'https://securetoken.google.com/project-lain' }));
  await expectCode(verify(token), 'TOKEN_BAD_ISSUER');
});

test('iat terlalu jauh di masa depan ditolak (> now + 300)', async () => {
  const token = await signToken(goodKey, basePayload(NOW, { iat: NOW + 301 }));
  await expectCode(verify(token), 'TOKEN_BAD_IAT');
  const ok = await signToken(goodKey, basePayload(NOW, { iat: NOW + 299 }));
  assert.equal((await verify(ok)).uid, 'uid_test_123');
});

test('sub kosong ditolak', async () => {
  const token = await signToken(goodKey, basePayload(NOW, { sub: '' }));
  await expectCode(verify(token), 'TOKEN_BAD_SUBJECT');
});

test('email tidak ada / tidak valid ditolak', async () => {
  await expectCode(verify(await signToken(goodKey, basePayload(NOW, { email: undefined }))), 'TOKEN_NO_EMAIL');
  await expectCode(verify(await signToken(goodKey, basePayload(NOW, { email: 'bukan-email' }))), 'TOKEN_NO_EMAIL');
});

test('tanda tangan dari kunci palsu (kid sama) ditolak', async () => {
  const token = await signToken(rogueKey, basePayload(NOW));
  await expectCode(verify(token), 'TOKEN_BAD_SIGNATURE');
});

test('payload diutak-atik setelah ditandatangani ditolak', async () => {
  const token = await signToken(goodKey, basePayload(NOW));
  const [h, , s] = token.split('.');
  const forged = b64url(JSON.stringify(basePayload(NOW, { sub: 'uid_korban', email: 'korban@gmail.com' })));
  await expectCode(verify(`${h}.${forged}.${s}`), 'TOKEN_BAD_SIGNATURE');
});

test('kid tidak dikenal ditolak', async () => {
  const token = await signToken(otherKey, basePayload(NOW));
  await expectCode(verify(token), 'TOKEN_KID_UNKNOWN');
});

test('alg selain RS256 (none / HS256) ditolak sebelum verifikasi', async () => {
  const p = b64url(JSON.stringify(basePayload(NOW)));
  const none = `${b64url(JSON.stringify({ alg: 'none', kid: 'kid-good' }))}.${p}.c2ln`;
  const hs = `${b64url(JSON.stringify({ alg: 'HS256', kid: 'kid-good' }))}.${p}.c2ln`;
  await expectCode(verify(none), 'TOKEN_BAD_ALG');
  await expectCode(verify(hs), 'TOKEN_BAD_ALG');
});

test('token kosong / rusak ditolak', async () => {
  await expectCode(verify(''), 'TOKEN_MISSING');
  await expectCode(verify('abc.def'), 'TOKEN_MALFORMED');
  await expectCode(verify('a.b.c'), 'TOKEN_MALFORMED');
  await expectCode(verify('!!!.###.$$$'), 'TOKEN_MALFORMED');
});

test('JWKS gagal diambil -> JWKS_UNAVAILABLE', async () => {
  const token = await signToken(goodKey, basePayload(NOW));
  const failing = async () => new Response('down', { status: 503 });
  await expectCode(verify(token, failing), 'JWKS_UNAVAILABLE');
});

test('extractBearerToken', () => {
  const req = (v) => new Request('https://x.test', { headers: v ? { Authorization: v } : {} });
  assert.equal(extractBearerToken(req('Bearer abc.def.ghi')), 'abc.def.ghi');
  assert.equal(extractBearerToken(req('bearer abc')), '');
  assert.equal(extractBearerToken(req('Basic abc')), '');
  assert.equal(extractBearerToken(req('')), '');
});
