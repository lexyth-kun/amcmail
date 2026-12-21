/**
 * Endpoint email transaksional AMC: POST /api/transactional/welcome
 *
 * Alur: CORS ketat -> rate limit per IP (D1) -> verifikasi Firebase ID Token ->
 *       kunci idempotensi D1 (1x seumur hidup per uid) -> kirim via email-sender.js -> catat hasil.
 *
 * Alamat tujuan SELALU email dari token terverifikasi, tidak pernah dari body request.
 */

import { getOutboundSettings, normalizeEmailAddress } from './db.js';
import { sendOutboundEmail } from './email-sender.js';
import { FirebaseAuthError, extractBearerToken, verifyFirebaseIdToken } from './firebase-auth.js';
import { buildWelcomeEmail } from './welcome-template.js';

export const WELCOME_KIND = 'welcome';
export const DEFAULT_WELCOME_FROM = 'Al Muthi Creative <info@amc.web.id>';
export const WELCOME_REPLY_TO = 'info@amc.web.id';

const PROD_ORIGINS = new Set(['https://order.amc.web.id', 'https://amc.web.id']);
const LOCAL_ORIGIN_REGEX = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/;

export const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
export const RATE_LIMIT_MAX = 10;
export const MAX_SEND_ATTEMPTS = 3;
export const STALE_SENDING_MS = 10 * 60 * 1000;
const DEFAULT_HOURLY_CAP = 100;
const DEFAULT_MAX_AUTH_AGE_SECONDS = 3600;
const MAX_BODY_BYTES = 4096;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function isLocalDev(env, requestUrl) {
  if (String(env?.TRANSACTIONAL_ALLOW_LOCALHOST || '').toLowerCase() === 'true') return true;
  try {
    const host = new URL(requestUrl).hostname;
    return host === 'localhost' || host === '127.0.0.1';
  } catch {
    return false;
  }
}

export function isAllowedOrigin(origin, env, requestUrl) {
  if (!origin) return false;
  if (PROD_ORIGINS.has(origin)) return true;
  return LOCAL_ORIGIN_REGEX.test(origin) && isLocalDev(env, requestUrl);
}

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

function respond(data, status, cors = {}, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...cors,
      ...extra,
    },
  });
}

async function sha256Hex(input) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function parseFromHeader(value) {
  const raw = String(value || '').trim();
  const angle = raw.match(/^\s*"?([^"<>]*?)"?\s*<([^<>\s]+)>\s*$/);
  const name = angle ? angle[1].trim() : '';
  const address = angle ? angle[2] : raw;
  const norm = normalizeEmailAddress(address);
  return norm ? { name, address: norm.address } : null;
}

const URL_LIKE = /(https?:|www\.|:\/\/|[a-z0-9-]+\.[a-z]{2,})/i;

/** Nama tampilan dari client: hanya huruf/angka/spasi dan tanda baca nama, tanpa pola URL/domain. */
export function sanitizeDisplayName(value) {
  const clean = String(value ?? '')
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N} .'\-_]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
    .trim();
  if (!clean || URL_LIKE.test(clean)) return '';
  return clean;
}

export function sanitizeUsername(value) {
  const clean = String(value ?? '').trim().replace(/^@+/, '').toLowerCase();
  return /^[a-z0-9][a-z0-9._-]{0,31}$/.test(clean) && !URL_LIKE.test(clean) ? clean : '';
}

export function sanitizeReferralCode(value) {
  const clean = String(value ?? '').trim();
  return /^[A-Za-z0-9_-]{2,32}$/.test(clean) ? clean.toUpperCase() : '';
}

async function readSmallJson(request) {
  try {
    const text = await request.text();
    if (!text) return {};
    if (text.length > MAX_BODY_BYTES) return null;
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* D1                                                                   */
/* ------------------------------------------------------------------ */

const ensuredDbs = new WeakSet();

/** Pola repo: tabel dibuat otomatis bila migrasi 0008 belum dijalankan. Sama persis dengan migrasi. */
export async function ensureTransactionalTables(db) {
  if (ensuredDbs.has(db)) return;
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS transactional_email_log (
         id TEXT PRIMARY KEY,
         kind TEXT NOT NULL,
         uid TEXT NOT NULL,
         email TEXT NOT NULL,
         provider TEXT,
         status TEXT NOT NULL CHECK (status IN ('sending', 'sent', 'failed')),
         error_message TEXT,
         attempts INTEGER NOT NULL DEFAULT 1,
         created_at INTEGER NOT NULL,
         updated_at INTEGER,
         sent_at INTEGER,
         UNIQUE (kind, uid)
       )`
    ),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_transactional_email_log_created_at ON transactional_email_log (created_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_transactional_email_log_email_kind ON transactional_email_log (email, kind)'),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS transactional_rate_limit (
         bucket TEXT PRIMARY KEY,
         count INTEGER NOT NULL DEFAULT 0,
         window_start INTEGER NOT NULL
       )`
    ),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_transactional_rate_limit_window ON transactional_rate_limit (window_start)'),
  ]);
  ensuredDbs.add(db);
}

/** Fixed-window counter atomik per IP. Mengembalikan { allowed, count, retryAfterSec }. */
export async function consumeRateLimit(db, ip, nowMs, { windowMs = RATE_LIMIT_WINDOW_MS, max = RATE_LIMIT_MAX } = {}) {
  const bucket = `welcome:${await sha256Hex(`amc-transactional:${ip || 'unknown'}`)}`;
  const expiredBefore = nowMs - windowMs;
  const row = await db
    .prepare(
      `INSERT INTO transactional_rate_limit (bucket, count, window_start) VALUES (?1, 1, ?2)
       ON CONFLICT(bucket) DO UPDATE SET
         count = CASE WHEN transactional_rate_limit.window_start <= ?3 THEN 1 ELSE transactional_rate_limit.count + 1 END,
         window_start = CASE WHEN transactional_rate_limit.window_start <= ?3 THEN ?2 ELSE transactional_rate_limit.window_start END
       RETURNING count, window_start`
    )
    .bind(bucket, nowMs, expiredBefore)
    .first();
  const count = Number(row?.count || 1);
  const windowStart = Number(row?.window_start || nowMs);
  const retryAfterSec = Math.max(1, Math.ceil((windowStart + windowMs - nowMs) / 1000));
  return { allowed: count <= max, count, retryAfterSec };
}

export async function purgeTransactionalRateLimits(db, nowMs = Date.now()) {
  await ensureTransactionalTables(db);
  const res = await db
    .prepare('DELETE FROM transactional_rate_limit WHERE window_start < ?1')
    .bind(nowMs - 24 * 60 * 60 * 1000)
    .run();
  return Number(res?.meta?.changes || 0);
}

/**
 * Kunci idempotensi. Hasil:
 *  - { claimed: true, row }                 -> boleh kirim sekarang
 *  - { claimed: false, reason: 'already' }  -> sudah terkirim / sedang dikirim
 *  - { claimed: false, reason: 'exhausted'} -> gagal berulang, batas retry habis
 */
export async function claimSendSlot(db, { kind, uid, email, nowMs }) {
  const id = crypto.randomUUID();
  const insert = await db
    .prepare(
      `INSERT OR IGNORE INTO transactional_email_log
         (id, kind, uid, email, provider, status, error_message, attempts, created_at, updated_at, sent_at)
       VALUES (?1, ?2, ?3, ?4, NULL, 'sending', NULL, 1, ?5, ?5, NULL)`
    )
    .bind(id, kind, uid, email, nowMs)
    .run();
  if (Number(insert?.meta?.changes || 0) === 1) {
    return { claimed: true, id, attempts: 1 };
  }

  const row = await db
    .prepare('SELECT id, status, attempts, updated_at, created_at FROM transactional_email_log WHERE kind = ?1 AND uid = ?2')
    .bind(kind, uid)
    .first();
  if (!row) return { claimed: false, reason: 'already' };

  const attempts = Number(row.attempts || 1);
  const lastTouch = Number(row.updated_at || row.created_at || 0);
  const staleSending = row.status === 'sending' && nowMs - lastTouch > STALE_SENDING_MS;
  const retryableFailed = row.status === 'failed';

  if (row.status === 'sent' || (row.status === 'sending' && !staleSending)) {
    return { claimed: false, reason: 'already' };
  }
  if ((retryableFailed || staleSending) && attempts >= MAX_SEND_ATTEMPTS) {
    return { claimed: false, reason: 'exhausted' };
  }

  // Compare-and-swap: hanya satu request paralel yang bisa mengambil slot retry.
  const update = await db
    .prepare(
      `UPDATE transactional_email_log
         SET status = 'sending', attempts = attempts + 1, email = ?1, error_message = NULL, updated_at = ?2
       WHERE id = ?3 AND status = ?4 AND attempts = ?5`
    )
    .bind(email, nowMs, row.id, row.status, attempts)
    .run();
  if (Number(update?.meta?.changes || 0) === 1) {
    return { claimed: true, id: row.id, attempts: attempts + 1 };
  }
  return { claimed: false, reason: 'already' };
}

export async function markSendResult(db, id, { ok, provider, errorMessage, nowMs }) {
  if (ok) {
    await db
      .prepare(
        `UPDATE transactional_email_log
           SET status = 'sent', provider = ?1, error_message = NULL, sent_at = ?2, updated_at = ?2
         WHERE id = ?3`
      )
      .bind(provider || null, nowMs, id)
      .run();
    return;
  }
  await db
    .prepare(
      `UPDATE transactional_email_log
         SET status = 'failed', provider = ?1, error_message = ?2, updated_at = ?3
       WHERE id = ?4`
    )
    .bind(provider || null, String(errorMessage || 'Gagal mengirim email').slice(0, 500), nowMs, id)
    .run();
}

/* ------------------------------------------------------------------ */
/* Handler                                                              */
/* ------------------------------------------------------------------ */

/**
 * @param {Request} request
 * @param {object} env
 * @param {{ now?: () => number, verifyToken?: Function, sendEmail?: Function, getOutboundConfig?: Function }} [deps]
 */
export async function handleWelcomeRequest(request, env, deps = {}) {
  const now = deps.now || Date.now;
  const verifyToken = deps.verifyToken || ((token) => verifyFirebaseIdToken(token));
  const sendEmail = deps.sendEmail || sendOutboundEmail;
  const getOutboundConfig = deps.getOutboundConfig || getOutboundSettings;

  const method = request.method.toUpperCase();
  const origin = request.headers.get('Origin') || '';
  const originAllowed = isAllowedOrigin(origin, env, request.url);
  const cors = originAllowed ? corsHeaders(origin) : {};

  // Browser selalu mengirim Origin pada request lintas domain; origin asing ditolak.
  if (origin && !originAllowed) {
    return respond({ ok: false, error: 'Origin tidak diizinkan.', code: 'ORIGIN_NOT_ALLOWED' }, 403, { Vary: 'Origin' });
  }

  if (method === 'OPTIONS') {
    if (!originAllowed) {
      return respond({ ok: false, error: 'Origin tidak diizinkan.', code: 'ORIGIN_NOT_ALLOWED' }, 403, { Vary: 'Origin' });
    }
    return new Response(null, { status: 204, headers: cors });
  }

  if (method !== 'POST') {
    return respond({ ok: false, error: 'Metode tidak diizinkan.', code: 'METHOD_NOT_ALLOWED' }, 405, cors, { Allow: 'POST, OPTIONS' });
  }

  const db = env.DB;
  await ensureTransactionalTables(db);

  // 1) Rate limit per IP sebelum pekerjaan mahal (verifikasi token / kirim email).
  const ip = request.headers.get('CF-Connecting-IP') || '';
  const rl = await consumeRateLimit(db, ip, now());
  if (!rl.allowed) {
    return respond(
      { ok: false, error: 'Terlalu banyak permintaan. Silakan coba lagi beberapa menit lagi.', code: 'RATE_LIMITED' },
      429,
      cors,
      { 'Retry-After': String(rl.retryAfterSec) }
    );
  }

  // 2) Verifikasi Firebase ID Token.
  const token = extractBearerToken(request);
  if (!token) {
    return respond({ ok: false, error: 'Token autentikasi tidak ditemukan.', code: 'TOKEN_MISSING' }, 401, cors);
  }
  let verified;
  try {
    verified = await verifyToken(token);
  } catch (err) {
    if (err instanceof FirebaseAuthError && err.code === 'JWKS_UNAVAILABLE') {
      return respond({ ok: false, error: 'Layanan verifikasi sementara tidak tersedia.', code: 'AUTH_UNAVAILABLE' }, 503, cors);
    }
    const code = err instanceof FirebaseAuthError ? err.code : 'TOKEN_INVALID';
    return respond({ ok: false, error: 'Token autentikasi tidak valid atau sudah kedaluwarsa.', code }, 401, cors);
  }

  // Welcome email hanya untuk sesi yang baru saja login/daftar.
  const maxAuthAge = Number(env?.WELCOME_MAX_AUTH_AGE_SECONDS || DEFAULT_MAX_AUTH_AGE_SECONDS);
  const nowSec = Math.floor(now() / 1000);
  if (Number.isFinite(verified.authTime) && nowSec - verified.authTime > maxAuthAge) {
    return respond({ ok: true, sent: false, skipped: 'SESSION_NOT_FRESH' }, 200, cors);
  }

  const body = (await readSmallJson(request)) || {};
  const recipient = verified.email;

  // 3) Satu alamat email hanya menerima 1 welcome email, walau dibuat ulang dengan uid berbeda.
  const dupEmail = await db
    .prepare(
      `SELECT 1 AS hit FROM transactional_email_log
        WHERE email = ?1 AND kind = ?2 AND uid <> ?3 AND status IN ('sent', 'sending') LIMIT 1`
    )
    .bind(recipient, WELCOME_KIND, verified.uid)
    .first();
  if (dupEmail) {
    return respond({ ok: true, alreadySent: true }, 200, cors);
  }

  // 4) Rem darurat global agar kuota provider tidak terkuras.
  const hourlyCap = Math.max(1, Number(env?.WELCOME_HOURLY_CAP || DEFAULT_HOURLY_CAP));
  const recent = await db
    .prepare('SELECT COUNT(*) AS n FROM transactional_email_log WHERE kind = ?1 AND created_at > ?2')
    .bind(WELCOME_KIND, now() - 60 * 60 * 1000)
    .first();
  const existingForUid = await db
    .prepare('SELECT 1 AS hit FROM transactional_email_log WHERE kind = ?1 AND uid = ?2')
    .bind(WELCOME_KIND, verified.uid)
    .first();
  if (!existingForUid && Number(recent?.n || 0) >= hourlyCap) {
    return respond(
      { ok: false, error: 'Antrean email sedang penuh. Silakan coba lagi nanti.', code: 'GLOBAL_LIMIT' },
      429,
      cors,
      { 'Retry-After': '600' }
    );
  }

  // 5) Kunci idempotensi.
  const claim = await claimSendSlot(db, { kind: WELCOME_KIND, uid: verified.uid, email: recipient, nowMs: now() });
  if (!claim.claimed) {
    if (claim.reason === 'exhausted') {
      return respond(
        { ok: false, error: 'Batas percobaan kirim email selamat datang sudah habis.', code: 'RETRY_LIMIT_REACHED' },
        409,
        cors
      );
    }
    return respond({ ok: true, alreadySent: true }, 200, cors);
  }

  // 6) Susun & kirim email lewat mesin outbound eksisting.
  const signInProvider = verified.signInProvider === 'google.com' ? 'google' : 'password';
  const { subject, html, text } = buildWelcomeEmail({
    displayName: sanitizeDisplayName(verified.name) || sanitizeDisplayName(body.displayName),
    username: sanitizeUsername(body.username),
    email: recipient,
    method: signInProvider,
    referralCode: sanitizeReferralCode(body.referralCode),
  });

  const from = parseFromHeader(env?.WELCOME_FROM_EMAIL) || parseFromHeader(DEFAULT_WELCOME_FROM);

  let result;
  try {
    const outboundConfig = await getOutboundConfig(db, env);
    result = await sendEmail({
      env,
      outboundConfig,
      requestPayload: {
        fromAddress: from.address,
        fromName: from.name,
        to: [recipient],
        replyTo: WELCOME_REPLY_TO,
        subject,
        textBody: text,
        htmlBody: html,
      },
    });
  } catch (err) {
    result = { ok: false, code: 'SEND_EXCEPTION', error: err?.message || 'Unknown error' };
  }

  await markSendResult(db, claim.id, {
    ok: Boolean(result?.ok),
    provider: result?.provider && result.provider !== 'none' ? result.provider : null,
    errorMessage: result?.ok ? null : `${result?.code || 'SEND_FAILED'}: ${result?.error || ''}`,
    nowMs: now(),
  });

  if (result?.ok) {
    return respond({ ok: true, sent: true, provider: result.provider }, 200, cors);
  }

  if (result?.code === 'NO_PROVIDER_CONFIGURED') {
    return respond(
      { ok: false, error: 'Layanan pengiriman email belum dikonfigurasi.', code: 'NO_PROVIDER_CONFIGURED' },
      503,
      cors
    );
  }
  return respond(
    {
      ok: false,
      error: 'Email selamat datang gagal dikirim. Silakan coba lagi nanti.',
      code: 'SEND_FAILED',
      retryable: claim.attempts < MAX_SEND_ATTEMPTS,
    },
    502,
    cors
  );
}
