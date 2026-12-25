/**
 * Endpoint kode OTP: POST /api/transactional/otp
 *
 * Hanya dipanggil server-ke-server oleh Worker amc-pay, yang membuat, menyimpan, dan mengecek kodenya.
 * Kode tidak pernah ditulis ke D1 atau log di sini.
 */

import { LINKS, hostOf } from '../public/js/site.js';
import { getOutboundSettings, normalizeEmailAddress } from './db.js';
import { sendOutboundEmail } from './email-sender.js';
import { RECEIPT_REPLY_TO, DEFAULT_RECEIPT_FROM, deliver, readSmallJson, rejectOutsider, respond } from './receipt.js';
import { claimSendSlot, ensureTransactionalTables, markSendResult, parseFromHeader } from './transactional.js';
import { FONT, waveEmail } from './wave-email.js';

export const OTP_KIND = 'otp';
// Jatah provider dipakai bersama struk dan welcome email, jadi OTP tidak boleh menghabiskannya.
const DEFAULT_DAILY_CAP = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

export function buildOtpEmail(code) {
  const intro = `Masukkan kode ini di ${hostOf(LINKS.order)} untuk memakai kode referral.`;
  const note = 'Berlaku 10 menit. Jangan berikan kode ini ke siapa pun, termasuk yang mengaku admin AMC.';
  const ignore = 'Kalau kamu tidak meminta kode ini, abaikan email ini.';
  const html = waveEmail({
    title: 'Kode verifikasi AMC',
    heading: 'Halo! Ini kode verifikasi kamu',
    intro,
    box: `<div style="background:#F0F9FF;border:1px solid #E0F2FE;border-radius:14px;padding:18px 8px;text-align:center;font-family:${FONT};font-size:34px;line-height:42px;font-weight:800;letter-spacing:8px;color:#0369A1;">${code}</div>`,
    note,
    ignore,
  });
  const text = [`Kode verifikasi AMC: ${code}`, '', intro, note, ignore].join('\n');
  return { subject: `${code} adalah kode verifikasi AMC kamu`, html, text };
}

/**
 * @param {Request} request
 * @param {object} env
 * @param {{ now?: () => number, sendEmail?: Function, getOutboundConfig?: Function }} [deps]
 */
export async function handleOtpRequest(request, env, deps = {}) {
  const now = deps.now || Date.now;
  const rejected = await rejectOutsider(request, env);
  if (rejected) return rejected;

  const body = await readSmallJson(request);
  const id = String(body?.id || '');
  const code = String(body?.code || '');
  const email = normalizeEmailAddress(String(body?.email || ''));
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^\d{6}$/.test(code) || !email) {
    return respond({ ok: false, error: 'Payload tidak valid.', code: 'INVALID_PAYLOAD' }, 400);
  }

  const db = env.DB;
  await ensureTransactionalTables(db);
  const cap = Math.max(1, Number(env?.OTP_DAILY_CAP || DEFAULT_DAILY_CAP));
  const recent = await db
    .prepare('SELECT COUNT(*) AS n FROM transactional_email_log WHERE kind = ?1 AND created_at > ?2')
    .bind(OTP_KIND, now() - DAY_MS)
    .first();
  if (Number(recent?.n || 0) >= cap) {
    console.warn('[otp] Batas harian OTP tercapai.');
    return respond({ ok: false, error: 'Batas email harian tercapai.', code: 'GLOBAL_LIMIT' }, 429, { 'Retry-After': '3600' });
  }
  const claim = await claimSendSlot(db, { kind: OTP_KIND, uid: id, email: email.address, nowMs: now() });
  if (!claim.claimed) return respond({ ok: true, alreadySent: true }, 200);

  const { subject, html, text } = buildOtpEmail(code);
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
  return respond({ ok: false, error: 'Kode gagal dikirim.', code: 'SEND_FAILED' }, 502);
}
