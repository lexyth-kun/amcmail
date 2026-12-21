/**
 * Verifikasi Firebase Auth ID Token (RS256) murni dengan Web Crypto API.
 *
 * - Public key diambil dari JWKS resmi Google untuk Firebase Auth dan di-cache
 *   in-memory sesuai header Cache-Control max-age.
 * - Tidak butuh secret / service account apa pun.
 * - Identitas (uid, email) SELALU diambil dari payload token yang sudah terverifikasi,
 *   tidak pernah dari body request client.
 */

import { normalizeEmailAddress } from './db.js';

export const FIREBASE_PROJECT_ID = 'amcreative-283ad';
export const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const IAT_SKEW_SECONDS = 300;
const DEFAULT_CACHE_SECONDS = 3600;
const MIN_REFETCH_INTERVAL_MS = 60 * 1000;
const MAX_TOKEN_LENGTH = 8192;

export class FirebaseAuthError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'FirebaseAuthError';
    this.code = code;
  }
}

const textDecoder = new TextDecoder();

let jwksCache = { keys: new Map(), expiresAt: 0, fetchedAt: 0 };

/** Hanya untuk test: kosongkan cache JWKS in-memory. */
export function resetJwksCache() {
  jwksCache = { keys: new Map(), expiresAt: 0, fetchedAt: 0 };
}

function base64UrlToBytes(input) {
  const str = String(input || '');
  if (!/^[A-Za-z0-9_-]*$/.test(str)) {
    throw new FirebaseAuthError('TOKEN_MALFORMED', 'Format token tidak valid.');
  }
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeJsonSegment(segment) {
  try {
    const parsed = JSON.parse(textDecoder.decode(base64UrlToBytes(segment)));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    return parsed;
  } catch (err) {
    if (err instanceof FirebaseAuthError) throw err;
    throw new FirebaseAuthError('TOKEN_MALFORMED', 'Format token tidak valid.');
  }
}

export function parseCacheMaxAge(cacheControl) {
  const match = String(cacheControl || '').match(/max-age=(\d+)/i);
  const seconds = match ? Number(match[1]) : NaN;
  return Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_CACHE_SECONDS;
}

async function fetchJwks(fetchImpl, nowMs) {
  const res = await fetchImpl(FIREBASE_JWKS_URL, { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    throw new FirebaseAuthError('JWKS_UNAVAILABLE', 'Gagal mengambil kunci publik Firebase.');
  }
  const data = await res.json();
  const keys = new Map();
  for (const jwk of Array.isArray(data?.keys) ? data.keys : []) {
    if (!jwk || jwk.kty !== 'RSA' || !jwk.kid || !jwk.n || !jwk.e) continue;
    if (jwk.alg && jwk.alg !== 'RS256') continue;
    try {
      const key = await crypto.subtle.importKey(
        'jwk',
        { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify']
      );
      keys.set(jwk.kid, key);
    } catch {
      // Lewati kunci yang tidak bisa diimpor tanpa menggagalkan kunci lain.
    }
  }
  if (keys.size === 0) {
    throw new FirebaseAuthError('JWKS_UNAVAILABLE', 'Kunci publik Firebase kosong.');
  }
  const maxAge = parseCacheMaxAge(res.headers?.get?.('cache-control'));
  jwksCache = { keys, expiresAt: nowMs + maxAge * 1000, fetchedAt: nowMs };
  return keys;
}

async function getSigningKey(kid, fetchImpl, nowMs) {
  const cacheValid = jwksCache.keys.size > 0 && nowMs < jwksCache.expiresAt;
  if (cacheValid && jwksCache.keys.has(kid)) return jwksCache.keys.get(kid);

  // Refetch bila cache kedaluwarsa, atau kid belum dikenal (rotasi kunci).
  // Dibatasi agar kid acak dari penyerang tidak memaksa fetch berulang.
  const canRefetch = !cacheValid || nowMs - jwksCache.fetchedAt >= MIN_REFETCH_INTERVAL_MS;
  if (canRefetch) {
    const keys = await fetchJwks(fetchImpl, nowMs);
    if (keys.has(kid)) return keys.get(kid);
  }
  throw new FirebaseAuthError('TOKEN_KID_UNKNOWN', 'Kunci penanda tangan token tidak dikenali.');
}

export function extractBearerToken(request) {
  const header = request?.headers?.get?.('Authorization') || '';
  const match = header.match(/^Bearer\s+([A-Za-z0-9._-]+)\s*$/);
  return match ? match[1] : '';
}

/**
 * @param {string} idToken
 * @param {{ projectId?: string, fetchImpl?: typeof fetch, now?: number }} [options]
 * @returns {Promise<{ uid: string, email: string, name: string, signInProvider: string, emailVerified: boolean, authTime: number }>}
 */
export async function verifyFirebaseIdToken(idToken, options = {}) {
  const projectId = options.projectId || FIREBASE_PROJECT_ID;
  const fetchImpl = options.fetchImpl || fetch;
  const nowMs = Number.isFinite(options.now) ? options.now : Date.now();
  const nowSec = Math.floor(nowMs / 1000);

  const token = String(idToken || '').trim();
  if (!token) throw new FirebaseAuthError('TOKEN_MISSING', 'Token autentikasi tidak ditemukan.');
  if (token.length > MAX_TOKEN_LENGTH) throw new FirebaseAuthError('TOKEN_MALFORMED', 'Format token tidak valid.');

  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => !p)) {
    throw new FirebaseAuthError('TOKEN_MALFORMED', 'Format token tidak valid.');
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeJsonSegment(headerB64);
  const payload = decodeJsonSegment(payloadB64);

  if (header.alg !== 'RS256') throw new FirebaseAuthError('TOKEN_BAD_ALG', 'Algoritma token tidak didukung.');
  if (typeof header.kid !== 'string' || !header.kid) {
    throw new FirebaseAuthError('TOKEN_KID_UNKNOWN', 'Kunci penanda tangan token tidak dikenali.');
  }

  // Verifikasi tanda tangan lebih dulu sebelum mempercayai claim apa pun.
  const key = await getSigningKey(header.kid, fetchImpl, nowMs);
  const signature = base64UrlToBytes(signatureB64);
  const signedData = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const valid = await crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, key, signature, signedData);
  if (!valid) throw new FirebaseAuthError('TOKEN_BAD_SIGNATURE', 'Tanda tangan token tidak valid.');

  if (payload.aud !== projectId) throw new FirebaseAuthError('TOKEN_BAD_AUDIENCE', 'Audience token tidak sesuai.');
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new FirebaseAuthError('TOKEN_BAD_ISSUER', 'Issuer token tidak sesuai.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 128) {
    throw new FirebaseAuthError('TOKEN_BAD_SUBJECT', 'Subject token tidak valid.');
  }
  if (!Number.isFinite(payload.exp) || payload.exp <= nowSec) {
    throw new FirebaseAuthError('TOKEN_EXPIRED', 'Token sudah kedaluwarsa. Silakan masuk ulang.');
  }
  if (!Number.isFinite(payload.iat) || payload.iat > nowSec + IAT_SKEW_SECONDS) {
    throw new FirebaseAuthError('TOKEN_BAD_IAT', 'Waktu penerbitan token tidak valid.');
  }
  if (payload.auth_time !== undefined && (!Number.isFinite(payload.auth_time) || payload.auth_time > nowSec + IAT_SKEW_SECONDS)) {
    throw new FirebaseAuthError('TOKEN_BAD_AUTH_TIME', 'Waktu autentikasi token tidak valid.');
  }

  const emailNorm = typeof payload.email === 'string' ? normalizeEmailAddress(payload.email) : null;
  if (!emailNorm) throw new FirebaseAuthError('TOKEN_NO_EMAIL', 'Akun belum memiliki alamat email yang valid.');

  return {
    uid: payload.sub,
    email: emailNorm.address,
    name: typeof payload.name === 'string' ? payload.name : '',
    signInProvider: String(payload.firebase?.sign_in_provider || ''),
    emailVerified: payload.email_verified === true,
    authTime: Number.isFinite(payload.auth_time) ? payload.auth_time : payload.iat,
  };
}
