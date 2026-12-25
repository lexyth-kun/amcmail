/**
 * Endpoint email lupa password: POST /api/transactional/reset
 *
 * Hanya dipanggil server-ke-server oleh Worker amc-pay. Tautannya dibuat Firebase, dan tidak pernah
 * ditulis ke D1 atau log karena siapa pun yang memegangnya bisa mengganti password.
 */

import { LINKS, hostOf } from '../public/js/site.js';
import { getOutboundSettings, normalizeEmailAddress } from './db.js';
import { sendOutboundEmail } from './email-sender.js';
import { RECEIPT_REPLY_TO, DEFAULT_RECEIPT_FROM, deliver, readSmallJson, rejectOutsider, respond } from './receipt.js';
import { claimSendSlot, ensureTransactionalTables, markSendResult, parseFromHeader } from './transactional.js';
import { FONT, waveEmail } from './wave-email.js';

export const RESET_KIND = 'reset';
// Jatah provider dipakai bersama struk, OTP, dan welcome email.
const DEFAULT_DAILY_CAP = 40;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Hanya tautan reset milik project Firebase AMC yang boleh dikirim atas nama AMC. */
export function safeResetLink(value) {
  try {
    const url = new URL(String(value));
    const ok =
      url.origin === 'https://amcreative-283ad.firebaseapp.com' &&
      url.pathname === '/__/auth/action' &&
      url.searchParams.get('mode') === 'resetPassword' &&
      url.searchParams.get('oobCode');
    if (!ok) return '';
    url.searchParams.set('lang', 'id');
    return url.href;
  } catch {
    return '';
  }
}

export function buildResetEmail(link) {
  const intro = `Ada permintaan ganti password untuk akun ${hostOf(LINKS.order)} dengan email ini. Klik tombol di bawah untuk membuat password baru.`;
  const note = 'Tautan ini berlaku 1 jam dan hanya bisa dipakai sekali. Jangan teruskan email ini ke siapa pun, termasuk yang mengaku admin AMC.';
  const ignore = 'Kalau kamu tidak memintanya, abaikan email ini. Password kamu tetap sama.';
  const html = waveEmail({
    title: 'Ganti password akun AMC',
    heading: 'Buat password baru',
    intro,
    box: `<a href="${link.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" target="_blank" rel="noopener" style="display:block;background:#0369A1;border-radius:14px;padding:16px 12px;text-align:center;font-family:${FONT};font-size:16px;line-height:22px;font-weight:800;color:#FFFFFF;text-decoration:none;">Ganti password</a>`,
    note,
    ignore,
  });
  const text = ['Buat password baru untuk akun AMC', '', intro.replace('Klik tombol di bawah', 'Buka tautan ini'), link, '', note, ignore].join('\n');
  return { subject: 'Ganti password akun AMC kamu', html, text };
}

/**
 * @param {Request} request
 * @param {object} env
 * @param {{ now?: () => number, sendEmail?: Function, getOutboundConfig?: Function }} [deps]
 */
export async function handleResetRequest(request, env, deps = {}) {
  const now = deps.now || Date.now;
  const rejected = await rejectOutsider(request, env);
  if (rejected) return rejected;

  const body = await readSmallJson(request);
  const id = String(body?.id || '');
  const link = safeResetLink(body?.link);
  const email = normalizeEmailAddress(String(body?.email || ''));
  if (!/^[0-9a-f-]{36}$/.test(id) || !link || !email) {
    return respond({ ok: false, error: 'Payload tidak valid.', code: 'INVALID_PAYLOAD' }, 400);
  }

  const db = env.DB;
  await ensureTransactionalTables(db);
  const cap = Math.max(1, Number(env?.RESET_DAILY_CAP || DEFAULT_DAILY_CAP));
  const recent = await db
    .prepare('SELECT COUNT(*) AS n FROM transactional_email_log WHERE kind = ?1 AND created_at > ?2')
    .bind(RESET_KIND, now() - DAY_MS)
    .first();
  if (Number(recent?.n || 0) >= cap) {
    console.warn('[reset] Batas harian reset tercapai.');
    return respond({ ok: false, error: 'Batas email harian tercapai.', code: 'GLOBAL_LIMIT' }, 429, { 'Retry-After': '3600' });
  }
  const claim = await claimSendSlot(db, { kind: RESET_KIND, uid: id, email: email.address, nowMs: now() });
  if (!claim.claimed) return respond({ ok: true, alreadySent: true }, 200);

  const { subject, html, text } = buildResetEmail(link);
  const from = parseFromHeader(env?.RECEIPT_FROM_EMAIL) || parseFromHeader(DEFAULT_RECEIPT_FROM);
  const result = await deliver({
    env,
    db,
    sendEmail: deps.sendEmail || sendOutboundEmail,
    getOutboundConfig: deps.getOutboundConfig || getOutboundSettings,
    payload: {
      fromAddress: from.address,
      fromName: from.name,
      to: [email.address],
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
  if (result?.ok) return respond({ ok: true, sent: true }, 200);
  return respond({ ok: false, error: 'Email reset gagal dikirim.', code: 'SEND_FAILED' }, 502);
}
