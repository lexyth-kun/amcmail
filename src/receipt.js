/**
 * Endpoint struk/kwitansi transaksional: POST /api/transactional/receipt
 *
 * Hanya dipanggil server-ke-server oleh Worker amc-pay setelah transaksi PAID.
 * Alur: tolak request browser (Origin) -> cek X-AMC-Internal-Key (AMC_RECEIPT_KEY) ->
 *       validasi payload -> kunci idempotensi D1 (kind='receipt', uid=<tx_id>) ->
 *       kirim via Cloudflare Email Sending (env.EMAIL), fallback provider lain bila gagal -> catat hasil.
 */

import { getOutboundSettings, normalizeEmailAddress } from './db.js';
import { sendOutboundEmail } from './email-sender.js';
import { buildReceiptEmail } from './receipt-template.js';
import {
  MAX_SEND_ATTEMPTS,
  claimSendSlot,
  ensureTransactionalTables,
  markSendResult,
  parseFromHeader,
} from './transactional.js';

export const RECEIPT_KIND = 'receipt';
export const DEFAULT_RECEIPT_FROM = 'Al Muthi Creative <info@amc.web.id>';
export const DEFAULT_STUDIO_FROM = 'Adrian Muthi Studio <info@amc.web.id>';
export const RECEIPT_REPLY_TO = 'info@amc.web.id';
const MAX_BODY_BYTES = 4096;
const DEFAULT_HOURLY_CAP = 300;
const TX_ID = /^AMCPAY-\d{8}-[A-Z2-9]{6}$/;

export function respond(data, status, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });
}

async function digest(value) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(value))));
}

/** Perbandingan waktu-konstan lewat digest SHA-256 (panjang selalu 32 byte). */
export async function sameSecret(a, b) {
  const [x, y] = await Promise.all([digest(a), digest(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** Validasi payload dari amc-pay. Mengembalikan { ok, data } atau { ok:false, error }. */
export function validateReceiptPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'Payload tidak valid.' };
  const variant = body.variant;
  if (variant !== 'amc' && variant !== 'studio') return { ok: false, error: 'Varian struk tidak dikenal.' };
  const txId = String(body.tx_id || '');
  if (!TX_ID.test(txId)) return { ok: false, error: 'tx_id tidak valid.' };
  const email = normalizeEmailAddress(String(body.email || ''));
  if (!email) return { ok: false, error: 'Alamat email tidak valid.' };
  const amount = Number(body.amount);
  if (!Number.isSafeInteger(amount) || amount <= 0) return { ok: false, error: 'Nominal tidak valid.' };
  const paidAt = Number(body.paid_at);
  if (!Number.isSafeInteger(paidAt) || paidAt <= 0) return { ok: false, error: 'Waktu lunas tidak valid.' };
  const channel = String(body.channel || '');
  const txType = String(body.tx_type || '').toUpperCase();
  // Isolasi kanal: kwitansi studio hanya untuk STUDIO + QRIS_DANA, struk AMC tidak pernah untuk QRIS_DANA.
  if (variant === 'studio' && (txType !== 'STUDIO' || channel !== 'QRIS_DANA'))
    return { ok: false, error: 'Varian studio khusus transaksi STUDIO via QRIS_DANA.' };
  if (variant === 'amc' && (txType === 'STUDIO' || channel === 'QRIS_DANA'))
    return { ok: false, error: 'Varian AMC tidak boleh untuk transaksi STUDIO/QRIS_DANA.' };
  return { ok: true, data: { ...body, variant, tx_id: txId, tx_type: txType, email: email.address, amount, paid_at: paidAt, channel } };
}

export async function readSmallJson(request) {
  try {
    const text = await request.text();
    if (!text || text.length > MAX_BODY_BYTES) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Kirim lewat Cloudflare Email Sending dulu; bila binding gagal/tidak ada, pakai provider outbound eksisting. */
export async function deliver({ env, db, sendEmail, getOutboundConfig, payload }) {
  let outboundConfig = { provider: 'auto' };
  try {
    outboundConfig = (await getOutboundConfig(db, env)) || outboundConfig;
  } catch {
    // Pengaturan outbound opsional untuk jalur Cloudflare.
  }
  const attempts = [];
  if (env?.EMAIL && typeof env.EMAIL.send === 'function') attempts.push('cloudflare');
  attempts.push('');
  let last = { ok: false, code: 'NO_PROVIDER_CONFIGURED', error: 'Tidak ada provider email.' };
  for (const provider of attempts) {
    try {
      last = await sendEmail({ env, outboundConfig, requestPayload: { ...payload, provider } });
    } catch (err) {
      last = { ok: false, code: 'SEND_EXCEPTION', error: err?.message || 'Unknown error' };
    }
    if (last?.ok) return last;
    if (provider === 'cloudflare') console.warn('[receipt] Cloudflare Email Sending gagal, fallback:', last?.code || 'UNKNOWN');
    // Auto akan memilih cloudflare lagi bila hanya itu yang ada; tidak perlu dicoba dua kali.
    if (provider === 'cloudflare' && last?.code === 'NO_PROVIDER_CONFIGURED') break;
  }
  return last;
}

/** Tolak browser, metode selain POST, dan kunci yang salah. Mengembalikan null bila boleh lanjut. */
export async function rejectOutsider(request, env) {
  // Endpoint internal: browser (yang selalu mengirim Origin lintas domain) tidak pernah diizinkan.
  if (request.headers.get('Origin')) {
    return respond({ ok: false, error: 'Endpoint internal.', code: 'ORIGIN_NOT_ALLOWED' }, 403);
  }
  if (request.method.toUpperCase() !== 'POST') {
    return respond({ ok: false, error: 'Metode tidak diizinkan.', code: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'POST' });
  }
  const secret = String(env?.AMC_RECEIPT_KEY || '');
  if (secret.length < 32) {
    console.warn('[transactional] AMC_RECEIPT_KEY belum dipasang; email tidak dikirim.');
    return respond({ ok: false, error: 'Layanan email belum dikonfigurasi.', code: 'RECEIPT_KEY_MISSING' }, 503);
  }
  const provided = request.headers.get('X-AMC-Internal-Key') || '';
  if (!provided || !(await sameSecret(provided, secret))) {
    return respond({ ok: false, error: 'Kunci internal salah.', code: 'UNAUTHORIZED' }, 401);
  }
  return null;
}

/**
 * @param {Request} request
 * @param {object} env
 * @param {{ now?: () => number, sendEmail?: Function, getOutboundConfig?: Function }} [deps]
 */
export async function handleReceiptRequest(request, env, deps = {}) {
  const now = deps.now || Date.now;
  const sendEmail = deps.sendEmail || sendOutboundEmail;
  const getOutboundConfig = deps.getOutboundConfig || getOutboundSettings;

  const rejected = await rejectOutsider(request, env);
  if (rejected) return rejected;

  const checked = validateReceiptPayload(await readSmallJson(request));
  if (!checked.ok) return respond({ ok: false, error: checked.error, code: 'INVALID_PAYLOAD' }, 400);
  const data = checked.data;

  const db = env.DB;
  await ensureTransactionalTables(db);

  // Rem darurat global, kecuali untuk retry transaksi yang sudah tercatat.
  const existing = await db
    .prepare('SELECT 1 AS hit FROM transactional_email_log WHERE kind = ?1 AND uid = ?2')
    .bind(RECEIPT_KIND, data.tx_id)
    .first();
  if (!existing) {
    const cap = Math.max(1, Number(env?.RECEIPT_HOURLY_CAP || DEFAULT_HOURLY_CAP));
    const recent = await db
      .prepare('SELECT COUNT(*) AS n FROM transactional_email_log WHERE kind = ?1 AND created_at > ?2')
      .bind(RECEIPT_KIND, now() - 60 * 60 * 1000)
      .first();
    if (Number(recent?.n || 0) >= cap) {
      return respond({ ok: false, error: 'Antrean email penuh.', code: 'GLOBAL_LIMIT', retryable: true }, 429, {
        'Retry-After': '600',
      });
    }
  }

  // Kunci idempotensi receipt:<tx_id>: 1 transaksi = maksimal 1 struk lunas.
  const claim = await claimSendSlot(db, { kind: RECEIPT_KIND, uid: data.tx_id, email: data.email, nowMs: now() });
  if (!claim.claimed) {
    if (claim.reason === 'exhausted') {
      return respond({ ok: false, error: 'Batas percobaan kirim struk habis.', code: 'RETRY_LIMIT_REACHED' }, 409);
    }
    return respond({ ok: true, alreadySent: true }, 200);
  }

  const { subject, html, text } = buildReceiptEmail(data);
  const studio = data.variant === 'studio';
  const from =
    parseFromHeader(studio ? env?.RECEIPT_STUDIO_FROM_EMAIL : env?.RECEIPT_FROM_EMAIL) ||
    parseFromHeader(studio ? DEFAULT_STUDIO_FROM : DEFAULT_RECEIPT_FROM);

  const result = await deliver({
    env,
    db,
    sendEmail,
    getOutboundConfig,
    payload: {
      fromAddress: from.address,
      fromName: from.name,
      to: [data.email],
      replyTo: RECEIPT_REPLY_TO,
      subject,
      textBody: text,
      htmlBody: html,
    },
  });

  await markSendResult(db, claim.id, {
    ok: Boolean(result?.ok),
    provider: result?.provider && result.provider !== 'none' ? result.provider : null,
    errorMessage: result?.ok ? null : `${result?.code || 'SEND_FAILED'}: ${result?.error || ''}`,
    nowMs: now(),
  });

  if (result?.ok) return respond({ ok: true, sent: true, provider: result.provider }, 200);
  return respond(
    {
      ok: false,
      error: 'Struk gagal dikirim.',
      code: result?.code === 'NO_PROVIDER_CONFIGURED' ? 'NO_PROVIDER_CONFIGURED' : 'SEND_FAILED',
      retryable: claim.attempts < MAX_SEND_ATTEMPTS,
    },
    result?.code === 'NO_PROVIDER_CONFIGURED' ? 503 : 502
  );
}
