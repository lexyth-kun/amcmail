/**
 * Endpoint kode OTP: POST /api/transactional/otp
 *
 * Hanya dipanggil server-ke-server oleh Worker amc-pay, yang membuat, menyimpan, dan mengecek kodenya.
 * Kode tidak pernah ditulis ke D1 atau log di sini.
 */

import { getOutboundSettings, normalizeEmailAddress } from './db.js';
import { sendOutboundEmail } from './email-sender.js';
import { RECEIPT_REPLY_TO, DEFAULT_RECEIPT_FROM, deliver, readSmallJson, rejectOutsider, respond } from './receipt.js';
import { claimSendSlot, ensureTransactionalTables, markSendResult, parseFromHeader } from './transactional.js';

export const OTP_KIND = 'otp';
// Jatah provider dipakai bersama struk dan welcome email, jadi OTP tidak boleh menghabiskannya.
const DEFAULT_DAILY_CAP = 60;
const DAY_MS = 24 * 60 * 60 * 1000;
// Dibuat oleh scripts/make-wave-gif.py.
const WAVE_URL = 'https://mail.amc.web.id/assets/amc-wave.gif';
const FONT = "'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function buildOtpEmail(code) {
  const note = 'Berlaku 10 menit. Jangan berikan kode ini ke siapa pun, termasuk yang mengaku admin AMC.';
  const ignore = 'Kalau kamu tidak meminta kode ini, abaikan email ini.';
  const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Kode verifikasi AMC</title>
</head>
<body style="margin:0;padding:0;background:#F0F9FF;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F0F9FF;">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table role="presentation" width="480" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:480px;background:#FFFFFF;border:1px solid #E0F2FE;border-radius:20px;border-collapse:separate;">
          <tr>
            <td bgcolor="#38BDF8" style="background:#38BDF8;border-radius:19px 19px 0 0;font-size:0;line-height:0;">
              <img src="${WAVE_URL}" alt="Tangan melambai dari AMC" width="478" style="display:block;width:100%;height:auto;border-radius:19px 19px 0 0;border:0;">
            </td>
          </tr>
          <tr>
            <td style="padding:24px 28px 0 28px;font-family:${FONT};">
              <p style="margin:0 0 6px 0;font-size:13px;line-height:18px;font-weight:800;color:#0369A1;">Al Muthi Creative</p>
              <h1 style="margin:0 0 8px 0;font-size:22px;line-height:30px;font-weight:800;color:#0F172A;">Halo! Ini kode verifikasi kamu</h1>
              <p style="margin:0 0 20px 0;font-size:15px;line-height:23px;color:#475569;">Masukkan kode ini di order.amc.web.id untuk memakai kode referral.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px;">
              <div style="background:#F0F9FF;border:1px solid #E0F2FE;border-radius:14px;padding:18px 8px;text-align:center;font-family:${FONT};font-size:34px;line-height:42px;font-weight:800;letter-spacing:8px;color:#0369A1;">${code}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 28px 28px 28px;font-family:${FONT};font-size:14px;line-height:21px;color:#475569;">
              <p style="margin:0 0 10px 0;">${note}</p>
              <p style="margin:0;">${ignore}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
  const text = [`Kode verifikasi AMC: ${code}`, '', 'Masukkan kode ini di order.amc.web.id untuk memakai kode referral.', note, ignore].join('\n');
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
