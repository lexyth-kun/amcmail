/**
 * Multi-provider outbound email sender for AMC Mail.
 *
 * Supported providers:
 *  - cloudflare : Native Cloudflare Email Service (`env.EMAIL` [[send_email]] binding)
 *  - brevo      : Brevo Transactional Email API (free 300/day, multi-domain)
 *  - resend     : Resend Email API (free 3,000/month, up to 3 domains)
 *  - smtp       : Authenticated SMTPS (port 465 implicit TLS) / STARTTLS (port 587) via cloudflare:sockets
 */

import { normalizeEmailAddress } from './db.js';

const MAX_RECIPIENTS_TOTAL = 50;
const MAX_ATTACHMENTS = 10;
const MAX_TOTAL_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MiB decoded
const SMTP_TIMEOUT_MS = 20000;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: false });

export const SUPPORTED_PROVIDERS = ['auto', 'cloudflare', 'brevo', 'resend', 'smtp'];

export function sanitizeHeaderValue(value, maxLen = 998) {
  return String(value ?? '')
    .replace(/[\r\n\0]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function parseRecipientList(input) {
  let rawItems = [];
  if (Array.isArray(input)) {
    rawItems = input;
  } else if (typeof input === 'string') {
    rawItems = input.split(/[\n,;]+/);
  }

  const valid = [];
  const invalid = [];
  const seen = new Set();

  for (const item of rawItems) {
    const trimmed = String(item || '').trim();
    if (!trimmed) continue;

    // Support "Display Name <user@domain.com>" as well as bare "user@domain.com".
    const angleMatch = trimmed.match(/<([^<>]+)>/);
    const candidate = (angleMatch ? angleMatch[1] : trimmed).trim();
    const normalized = normalizeEmailAddress(candidate);
    if (!normalized) {
      invalid.push(trimmed);
      continue;
    }
    if (!seen.has(normalized.address)) {
      seen.add(normalized.address);
      valid.push(normalized.address);
    }
  }

  return { valid, invalid };
}

function estimateBase64Bytes(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  if (!clean) return 0;
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

export function validateAttachments(rawList) {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return { ok: true, attachments: [] };
  }
  if (rawList.length > MAX_ATTACHMENTS) {
    return {
      ok: false,
      error: `Maksimal ${MAX_ATTACHMENTS} file lampiran per email.`,
      code: 'TOO_MANY_ATTACHMENTS',
    };
  }

  let totalBytes = 0;
  const attachments = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const filename = sanitizeHeaderValue(item.filename || item.name || 'lampiran', 140)
      .replace(/["\\/]/g, '_') || 'lampiran';
    const mimeType = sanitizeHeaderValue(item.mimeType || item.type || 'application/octet-stream', 120)
      .replace(/[^a-zA-Z0-9.+/-]/g, '') || 'application/octet-stream';

    let contentBase64 = String(item.contentBase64 || item.content || '').trim();
    const dataUrlIdx = contentBase64.indexOf(';base64,');
    if (contentBase64.startsWith('data:') && dataUrlIdx >= 0) {
      contentBase64 = contentBase64.slice(dataUrlIdx + 8);
    }
    contentBase64 = contentBase64.replace(/\s+/g, '');

    if (!contentBase64) continue;
    if (!/^[A-Za-z0-9+/=]+$/.test(contentBase64)) {
      return {
        ok: false,
        error: `Format Base64 lampiran "${filename}" tidak valid.`,
        code: 'INVALID_ATTACHMENT',
      };
    }

    const sizeBytes = estimateBase64Bytes(contentBase64);
    totalBytes += sizeBytes;
    if (totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
      return {
        ok: false,
        error: 'Total ukuran lampiran melebihi batas 5 MB per email.',
        code: 'ATTACHMENTS_TOO_LARGE',
      };
    }

    attachments.push({ filename, mimeType, sizeBytes, contentBase64 });
  }

  return { ok: true, attachments };
}

export function stripHtmlToText(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function textToSimpleHtml(text) {
  const escaped = String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  const paragraphs = escaped
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px;line-height:1.6;">${p.replace(/\n/g, '<br>')}</p>`)
    .join('');
  return `<!DOCTYPE html><html><body style="font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:14px;color:#0f172a;margin:0;padding:16px;background:#ffffff;">${paragraphs || '<p></p>'}</body></html>`;
}

export function makeSentSnippet(textBody, htmlBody, maxLen = 180) {
  const raw = (textBody || stripHtmlToText(htmlBody) || '').replace(/\s+/g, ' ').trim();
  if (raw.length <= maxLen) return raw;
  return `${raw.slice(0, maxLen - 1).trim()}...`;
}

export function getProviderAvailability(config, env) {
  const hasCloudflareBinding = Boolean(env?.EMAIL && typeof env.EMAIL.send === 'function');
  const hasBrevo = Boolean(config.brevoApiKey);
  const hasResend = Boolean(config.resendApiKey);
  const hasSmtp = Boolean(config.smtpHost && config.smtpUser && config.smtpPass);

  const configuredProviders = [];
  if (hasBrevo) configuredProviders.push('brevo');
  if (hasResend) configuredProviders.push('resend');
  if (hasSmtp) configuredProviders.push('smtp');
  if (hasCloudflareBinding) configuredProviders.push('cloudflare');

  return {
    hasCloudflareBinding,
    hasBrevo,
    hasResend,
    hasSmtp,
    configuredProviders,
  };
}

export function resolveEffectiveProvider(config, env, overrideProvider = '') {
  const avail = getProviderAvailability(config, env);
  const requested = String(overrideProvider || config.provider || 'auto').trim().toLowerCase();

  if (requested && requested !== 'auto' && SUPPORTED_PROVIDERS.includes(requested)) {
    return { provider: requested, ...avail };
  }

  // In 'auto' mode, prefer external ESPs/SMTP when explicitly configured by Admin
  // (they send to any external address even on Cloudflare Workers Free plan),
  // then fall back to native Cloudflare Email Service binding.
  if (avail.hasBrevo) return { provider: 'brevo', ...avail };
  if (avail.hasResend) return { provider: 'resend', ...avail };
  if (avail.hasSmtp) return { provider: 'smtp', ...avail };
  if (avail.hasCloudflareBinding) return { provider: 'cloudflare', ...avail };

  return { provider: 'none', ...avail };
}

function formatCloudflareError(err, fromDomain) {
  const code = err && typeof err === 'object' && 'code' in err ? String(err.code || '') : '';
  const rawMsg = err?.message || String(err || 'Unknown error');

  switch (code) {
    case 'E_RECIPIENT_PLAN_RESTRICTED':
      return {
        code,
        status: 403,
        error:
          'Akun Cloudflare Workers Free hanya dapat mengirim ke Verified Destination Addresses. Untuk mengirim bebas ke Gmail/Outlook/semua alamat secara gratis, aktifkan Brevo API (300/hari) atau Resend API (3.000/bulan) di menu Pengaturan > Pengiriman Email, atau upgrade ke Workers Paid.',
        hint: 'CONFIGURE_EXTERNAL_PROVIDER_OR_UPGRADE',
      };
    case 'E_SENDER_DOMAIN_NOT_AVAILABLE':
    case 'E_SENDER_DOMAIN_NOT_CONFIGURED':
      return {
        code,
        status: 400,
        error: `Domain pengirim @${fromDomain} belum diaktifkan di Cloudflare Email Sending. Buka Cloudflare Dashboard > Compute > Email Service > Email Sending > Onboard Domain untuk @${fromDomain}, atau gunakan provider Brevo / Resend di Pengaturan.`,
        hint: 'ONBOARD_CLOUDFLARE_SENDING_DOMAIN',
      };
    case 'E_EMAIL_SENDING_NOT_READY':
      return {
        code,
        status: 503,
        error: `DNS Email Sending untuk @${fromDomain} masih dalam proses propagasi di Cloudflare. Tunggu 5–15 menit lalu coba kirim lagi.`,
      };
    case 'E_RECIPIENT_NOT_ALLOWED':
      return {
        code,
        status: 403,
        error: `Alamat tujuan ditolak oleh kebijakan Cloudflare Email Sending (belum diverifikasi di Destination Addresses atau domain @${fromDomain} belum onboard Email Sending).`,
      };
    case 'E_RECIPIENT_SUPPRESSED':
      return {
        code,
        status: 400,
        error: 'Alamat penerima atau pengirim masuk daftar supresi (bounce/keluhan) di Cloudflare Email Service.',
      };
    case 'E_RATE_LIMIT_EXCEEDED':
    case 'E_DAILY_LIMIT_EXCEEDED':
      return {
        code,
        status: 429,
        error: 'Batas pengiriman Cloudflare Email Service tercapai. Silakan coba lagi nanti.',
      };
    case 'E_CONTENT_TOO_LARGE':
      return {
        code,
        status: 413,
        error: 'Ukuran konten email beserta lampiran terlalu besar untuk Cloudflare Email Service.',
      };
    default:
      return {
        code: code || 'CLOUDFLARE_SEND_ERROR',
        status: 502,
        error: `Cloudflare Email Service gagal mengirim: ${rawMsg}`,
      };
  }
}

async function sendViaCloudflare(binding, payload) {
  if (!binding || typeof binding.send !== 'function') {
    return {
      ok: false,
      status: 503,
      code: 'CF_BINDING_MISSING',
      error:
        'Binding [[send_email]] (EMAIL) belum aktif pada Worker ini. Pastikan deploy terbaru sudah berjalan atau gunakan provider Brevo / Resend / SMTP di Pengaturan.',
    };
  }

  // Per Cloudflare workerd EmailAddress contract, object form requires non-empty `name`.
  // When no display name is provided, pass the plain email string instead.
  const fromField = payload.fromName
    ? { email: payload.fromAddress, name: payload.fromName }
    : payload.fromAddress;

  const message = {
    from: fromField,
    to: payload.to.length === 1 ? payload.to[0] : payload.to,
    subject: payload.subject,
    text: payload.textBody,
    html: payload.htmlBody,
  };

  if (payload.cc.length > 0) {
    message.cc = payload.cc.length === 1 ? payload.cc[0] : payload.cc;
  }
  if (payload.bcc.length > 0) {
    message.bcc = payload.bcc.length === 1 ? payload.bcc[0] : payload.bcc;
  }
  if (payload.replyTo) {
    message.replyTo = payload.replyTo;
  }

  const headers = {};
  if (payload.inReplyTo) headers['In-Reply-To'] = payload.inReplyTo;
  if (payload.references) headers['References'] = payload.references;
  if (Object.keys(headers).length > 0) {
    message.headers = headers;
  }

  if (payload.attachments.length > 0) {
    message.attachments = payload.attachments.map((att) => ({
      filename: att.filename,
      type: att.mimeType,
      content: att.contentBase64,
      disposition: 'attachment',
    }));
  }

  try {
    const result = await binding.send(message);
    return {
      ok: true,
      provider: 'cloudflare',
      messageId: String(result?.messageId || ''),
    };
  } catch (err) {
    const mapped = formatCloudflareError(err, payload.fromDomain);
    return { ok: false, provider: 'cloudflare', ...mapped };
  }
}

async function sendViaBrevo(apiKey, payload) {
  if (!apiKey) {
    return {
      ok: false,
      provider: 'brevo',
      status: 400,
      code: 'BREVO_KEY_MISSING',
      error: 'API Key Brevo belum diisi. Masukkan API Key Brevo di menu Pengaturan > Pengiriman Email (atau Secret BREVO_API_KEY).',
    };
  }

  const body = {
    sender: {
      email: payload.fromAddress,
      ...(payload.fromName ? { name: payload.fromName } : {}),
    },
    to: payload.to.map((email) => ({ email })),
    subject: payload.subject,
    htmlContent: payload.htmlBody,
    textContent: payload.textBody,
  };

  if (payload.cc.length > 0) {
    body.cc = payload.cc.map((email) => ({ email }));
  }
  if (payload.bcc.length > 0) {
    body.bcc = payload.bcc.map((email) => ({ email }));
  }
  if (payload.replyTo) {
    body.replyTo = { email: payload.replyTo };
  }

  const headers = {};
  if (payload.inReplyTo) headers['In-Reply-To'] = payload.inReplyTo;
  if (payload.references) headers['References'] = payload.references;
  if (Object.keys(headers).length > 0) {
    body.headers = headers;
  }

  if (payload.attachments.length > 0) {
    body.attachment = payload.attachments.map((att) => ({
      name: att.filename,
      content: att.contentBase64,
    }));
  }

  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'api-key': apiKey,
      },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = data?.message || data?.code || `HTTP ${res.status}`;
      let friendly = `Brevo menolak pengiriman: ${detail}`;
      if (res.status === 401) {
        friendly = 'API Key Brevo tidak valid atau sudah dicabut. Periksa kembali API Key di Pengaturan.';
      } else if (res.status === 429) {
        friendly = 'Kuota harian Brevo (300 email/hari di paket gratis) telah tercapai.';
      } else if (/sender|domain|unverified|not valid/i.test(String(detail))) {
        friendly = `Pengirim @${payload.fromDomain} belum diautentikasi di akun Brevo Anda (${detail}). Tambahkan & autentikasi domain di Brevo > Senders, Domains & IP.`;
      }
      return {
        ok: false,
        provider: 'brevo',
        status: res.status >= 400 && res.status < 500 ? res.status : 502,
        code: data?.code || 'BREVO_SEND_ERROR',
        error: friendly,
      };
    }

    return {
      ok: true,
      provider: 'brevo',
      messageId: String(data?.messageId || (Array.isArray(data?.messageIds) ? data.messageIds[0] : '') || ''),
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'brevo',
      status: 502,
      code: 'BREVO_NETWORK_ERROR',
      error: `Gagal menghubungi server Brevo: ${err?.message || 'Network error'}`,
    };
  }
}

async function sendViaResend(apiKey, payload) {
  if (!apiKey) {
    return {
      ok: false,
      provider: 'resend',
      status: 400,
      code: 'RESEND_KEY_MISSING',
      error: 'API Key Resend belum diisi. Masukkan API Key Resend di menu Pengaturan > Pengiriman Email (atau Secret RESEND_API_KEY).',
    };
  }

  const fromStr = payload.fromName
    ? `${payload.fromName.replace(/[<>"]/g, '')} <${payload.fromAddress}>`
    : payload.fromAddress;

  const body = {
    from: fromStr,
    to: payload.to,
    subject: payload.subject,
    html: payload.htmlBody,
    text: payload.textBody,
  };

  if (payload.cc.length > 0) body.cc = payload.cc;
  if (payload.bcc.length > 0) body.bcc = payload.bcc;
  if (payload.replyTo) body.reply_to = payload.replyTo;

  const headers = {};
  if (payload.inReplyTo) headers['In-Reply-To'] = payload.inReplyTo;
  if (payload.references) headers['References'] = payload.references;
  if (Object.keys(headers).length > 0) {
    body.headers = headers;
  }

  if (payload.attachments.length > 0) {
    body.attachments = payload.attachments.map((att) => ({
      filename: att.filename,
      content: att.contentBase64,
      content_type: att.mimeType,
    }));
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = data?.message || data?.name || `HTTP ${res.status}`;
      let friendly = `Resend menolak pengiriman: ${detail}`;
      if (res.status === 401) {
        friendly = 'API Key Resend tidak valid. Periksa kembali API Key di Pengaturan.';
      } else if (res.status === 403 && /domain|verify|testing/i.test(String(detail))) {
        friendly = `Domain @${payload.fromDomain} belum diverifikasi di Resend (${detail}). Tambahkan domain di resend.com/domains dan pasang record DNS (DNS-only) di Cloudflare.`;
      } else if (res.status === 429) {
        friendly = 'Batas pengiriman Resend (100/hari atau 3.000/bulan pada paket gratis) telah tercapai.';
      }
      return {
        ok: false,
        provider: 'resend',
        status: res.status >= 400 && res.status < 500 ? res.status : 502,
        code: data?.name || 'RESEND_SEND_ERROR',
        error: friendly,
      };
    }

    return {
      ok: true,
      provider: 'resend',
      messageId: String(data?.id || ''),
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'resend',
      status: 502,
      code: 'RESEND_NETWORK_ERROR',
      error: `Gagal menghubungi server Resend: ${err?.message || 'Network error'}`,
    };
  }
}

/* =========================================================
 * RFC 5322 MIME Builder + SMTPS / STARTTLS Client (cloudflare:sockets)
 * ========================================================= */

function utf8ToBase64(str) {
  const bytes = textEncoder.encode(String(str || ''));
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function wrapBase64(b64, lineLen = 76) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  const lines = [];
  for (let i = 0; i < clean.length; i += lineLen) {
    lines.push(clean.slice(i, i + lineLen));
  }
  return lines.join('\r\n');
}

function encodeRfc2047(text) {
  const clean = sanitizeHeaderValue(text);
  if (!clean) return '';
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${utf8ToBase64(clean)}?=`;
}

function formatMimeAddress(email, name = '') {
  const cleanName = sanitizeHeaderValue(name).replace(/["<>]/g, '');
  if (!cleanName) return `<${email}>`;
  return `${encodeRfc2047(cleanName)} <${email}>`;
}

export function buildRawMimeMessage(payload) {
  const messageId = `<amc-${crypto.randomUUID()}@${payload.fromDomain}>`;
  const dateStr = new Date().toUTCString();
  const altBoundary = `----=_AMC_Alt_${crypto.randomUUID().slice(0, 12)}`;
  const mixBoundary = `----=_AMC_Mix_${crypto.randomUUID().slice(0, 12)}`;

  const headers = [
    `Date: ${dateStr}`,
    `Message-ID: ${messageId}`,
    `From: ${formatMimeAddress(payload.fromAddress, payload.fromName)}`,
    `To: ${payload.to.join(', ')}`,
  ];
  if (payload.cc.length > 0) {
    headers.push(`Cc: ${payload.cc.join(', ')}`);
  }
  if (payload.replyTo) {
    headers.push(`Reply-To: ${payload.replyTo}`);
  }
  headers.push(`Subject: ${encodeRfc2047(payload.subject)}`);
  if (payload.inReplyTo) {
    headers.push(`In-Reply-To: ${sanitizeHeaderValue(payload.inReplyTo)}`);
  }
  if (payload.references) {
    headers.push(`References: ${sanitizeHeaderValue(payload.references)}`);
  }
  headers.push('MIME-Version: 1.0');
  headers.push('X-Mailer: AMC Mail');

  const alternativeBody = [
    `--${altBoundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(utf8ToBase64(payload.textBody)),
    '',
    `--${altBoundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(utf8ToBase64(payload.htmlBody)),
    '',
    `--${altBoundary}--`,
  ].join('\r\n');

  let raw;
  if (payload.attachments.length === 0) {
    headers.push(`Content-Type: multipart/alternative; boundary="${altBoundary}"`);
    raw = `${headers.join('\r\n')}\r\n\r\n${alternativeBody}\r\n`;
  } else {
    headers.push(`Content-Type: multipart/mixed; boundary="${mixBoundary}"`);
    const parts = [
      `--${mixBoundary}`,
      `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
      '',
      alternativeBody,
    ];
    for (const att of payload.attachments) {
      const safeName = encodeRfc2047(att.filename).replace(/"/g, '_');
      parts.push(
        `--${mixBoundary}`,
        `Content-Type: ${att.mimeType}; name="${safeName}"`,
        `Content-Disposition: attachment; filename="${safeName}"`,
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(att.contentBase64)
      );
    }
    parts.push(`--${mixBoundary}--`, '');
    raw = `${headers.join('\r\n')}\r\n\r\n${parts.join('\r\n')}`;
  }

  return { messageId, raw };
}

async function openSmtpConnection(host, port, mode = 'tls') {
  const secureTransport = mode === 'starttls' ? 'starttls' : 'on';

  try {
    const cfSockets = await import('cloudflare:sockets');
    if (cfSockets && typeof cfSockets.connect === 'function') {
      const sock = cfSockets.connect({ hostname: host, port }, { secureTransport });
      let reader = sock.readable.getReader();
      let writer = sock.writable.getWriter();

      return {
        readChunk: async () => {
          const { value, done } = await reader.read();
          if (done || !value) return null;
          return value;
        },
        writeText: async (txt) => {
          await writer.write(textEncoder.encode(txt));
        },
        upgradeTls: async () => {
          reader.releaseLock();
          writer.releaseLock();
          const tlsSock = sock.startTls();
          reader = tlsSock.readable.getReader();
          writer = tlsSock.writable.getWriter();
        },
        close: async () => {
          try { reader.releaseLock(); } catch {}
          try { writer.releaseLock(); } catch {}
          try { await sock.close(); } catch {}
        },
      };
    }
  } catch {
    // Fall back to Node.js tls/net when running outside Workers (e.g. unit tests).
  }

  const tlsMod = await import('node:tls');
  const netMod = await import('node:net');

  let sock =
    mode === 'starttls'
      ? await new Promise((resolve, reject) => {
          const s = netMod.connect({ host, port }, () => resolve(s));
          s.once('error', reject);
        })
      : await new Promise((resolve, reject) => {
          const s = tlsMod.connect({ host, port, servername: host }, () => resolve(s));
          s.once('error', reject);
        });

  const queue = [];
  let waiting = null;
  let ended = false;
  let sockErr = null;

  const attachListeners = (target) => {
    target.on('data', (chunk) => {
      const bytes = new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      if (waiting) {
        const res = waiting;
        waiting = null;
        res(bytes);
      } else {
        queue.push(bytes);
      }
    });
    target.on('end', () => {
      ended = true;
      if (waiting) {
        const res = waiting;
        waiting = null;
        res(null);
      }
    });
    target.on('error', (err) => {
      sockErr = err;
      if (waiting) {
        const res = waiting;
        waiting = null;
        res(null);
      }
    });
  };
  attachListeners(sock);

  return {
    readChunk: () =>
      new Promise((resolve, reject) => {
        if (queue.length > 0) return resolve(queue.shift());
        if (sockErr) return reject(sockErr);
        if (ended) return resolve(null);
        waiting = (val) => (sockErr ? reject(sockErr) : resolve(val));
      }),
    writeText: (txt) =>
      new Promise((resolve, reject) => {
        sock.write(txt, 'utf8', (err) => (err ? reject(err) : resolve()));
      }),
    upgradeTls: async () => {
      sock.removeAllListeners('data');
      sock.removeAllListeners('end');
      sock.removeAllListeners('error');
      sock = await new Promise((resolve, reject) => {
        const upgraded = tlsMod.connect({ socket: sock, servername: host }, () => resolve(upgraded));
        upgraded.once('error', reject);
      });
      attachListeners(sock);
    },
    close: async () => {
      try { sock.destroy(); } catch {}
    },
  };
}

async function sendViaSmtp(smtpConfig, payload) {
  const host = String(smtpConfig.smtpHost || '').trim();
  const port = Number(smtpConfig.smtpPort || 465);
  const user = String(smtpConfig.smtpUser || '').trim();
  const pass = String(smtpConfig.smtpPass || '');

  if (!host || !user || !pass) {
    return {
      ok: false,
      provider: 'smtp',
      status: 400,
      code: 'SMTP_CONFIG_INCOMPLETE',
      error: 'Konfigurasi SMTP belum lengkap (Host, Username, dan Password wajib diisi di Pengaturan).',
    };
  }
  if (port === 25) {
    return {
      ok: false,
      provider: 'smtp',
      status: 400,
      code: 'SMTP_PORT_25_BLOCKED',
      error: 'Cloudflare Workers memblokir port 25. Gunakan port 465 (SMTPS / Implicit TLS, disarankan) atau 587 (STARTTLS).',
    };
  }

  const useStartTls =
    smtpConfig.smtpSecure === 'starttls'
      ? true
      : smtpConfig.smtpSecure === 'tls'
        ? false
        : port === 587 || port === 2525;
  let conn = null;
  let buffer = '';

  const withTimeout = (promise, label) =>
    Promise.race([
      promise,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`Timeout SMTP saat ${label} (${SMTP_TIMEOUT_MS / 1000}s)`)), SMTP_TIMEOUT_MS)
      ),
    ]);

  const readResponse = async () => {
    const lines = [];
    while (true) {
      let nlIdx = buffer.indexOf('\n');
      while (nlIdx === -1) {
        const chunk = await withTimeout(conn.readChunk(), 'membaca respons server');
        if (!chunk) {
          throw new Error('Koneksi SMTP terputus sebelum respons selesai.');
        }
        buffer += textDecoder.decode(chunk, { stream: true });
        nlIdx = buffer.indexOf('\n');
      }
      const line = buffer.slice(0, nlIdx).replace(/\r$/, '');
      buffer = buffer.slice(nlIdx + 1);
      lines.push(line);
      // RFC 5321 multiline reply ends when char at index 3 is a space (e.g. "250 OK").
      if (/^\d{3}(?: |$)/.test(line)) {
        const code = Number(line.slice(0, 3));
        return { code, text: lines.join('\n') };
      }
    }
  };

  const sendCommand = async (cmd, expectedCodes) => {
    await withTimeout(conn.writeText(`${cmd}\r\n`), cmd.split(' ')[0]);
    const resp = await readResponse();
    if (!expectedCodes.includes(resp.code)) {
      const err = new Error(`SMTP ${resp.code}: ${resp.text}`);
      err.smtpCode = resp.code;
      throw err;
    }
    return resp;
  };

  try {
    conn = await withTimeout(
      openSmtpConnection(host, port, useStartTls ? 'starttls' : 'tls'),
      `menghubungkan ke ${host}:${port}`
    );

    const greeting = await readResponse();
    if (greeting.code !== 220) {
      throw new Error(`Greeting SMTP tidak valid (${greeting.code}): ${greeting.text}`);
    }

    const ehloHost = payload.fromDomain || 'amc.web.id';
    await sendCommand(`EHLO ${ehloHost}`, [250]);

    if (useStartTls) {
      await sendCommand('STARTTLS', [220]);
      await withTimeout(conn.upgradeTls(), 'STARTTLS handshake');
      buffer = '';
      await sendCommand(`EHLO ${ehloHost}`, [250]);
    }

    // Try AUTH PLAIN first; fall back to AUTH LOGIN if rejected.
    const plainToken = utf8ToBase64(`\u0000${user}\u0000${pass}`);
    try {
      await sendCommand(`AUTH PLAIN ${plainToken}`, [235]);
    } catch {
      await sendCommand('AUTH LOGIN', [334]);
      await sendCommand(utf8ToBase64(user), [334]);
      await sendCommand(utf8ToBase64(pass), [235]);
    }

    await sendCommand(`MAIL FROM:<${payload.fromAddress}>`, [250]);
    const allRecipients = [...new Set([...payload.to, ...payload.cc, ...payload.bcc])];
    for (const rcpt of allRecipients) {
      await sendCommand(`RCPT TO:<${rcpt}>`, [250, 251]);
    }

    await sendCommand('DATA', [354]);
    const { messageId, raw } = buildRawMimeMessage(payload);
    // RFC 5321 dot-stuffing: escape lines beginning with '.'
    const stuffed = raw.replace(/\r\n\./g, '\r\n..').replace(/^\./, '..');
    await withTimeout(conn.writeText(`${stuffed}\r\n.\r\n`), 'mengirim isi email');
    const dataResp = await readResponse();
    if (dataResp.code !== 250) {
      throw new Error(`SMTP DATA ditolak (${dataResp.code}): ${dataResp.text}`);
    }

    try {
      await sendCommand('QUIT', [221]);
    } catch {}

    return {
      ok: true,
      provider: 'smtp',
      messageId,
    };
  } catch (err) {
    const rawMsg = err?.message || String(err);
    let friendly = `Gagal mengirim lewat SMTP (${host}:${port}): ${rawMsg}`;
    if (err?.smtpCode === 535) {
      friendly = `Autentikasi SMTP ditolak (535). Periksa kembali Username/Password atau App Password SMTP Anda.`;
    } else if (err?.smtpCode === 550) {
      friendly = `Server SMTP menolak pengirim/penerima (550): ${rawMsg}`;
    }
    return {
      ok: false,
      provider: 'smtp',
      status: err?.smtpCode === 535 ? 401 : 502,
      code: err?.smtpCode ? `SMTP_${err.smtpCode}` : 'SMTP_SEND_ERROR',
      error: friendly,
    };
  } finally {
    if (conn) await conn.close();
  }
}

export async function sendOutboundEmail({ env, outboundConfig, requestPayload }) {
  const fromNorm = normalizeEmailAddress(requestPayload.fromAddress || '');
  if (!fromNorm) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_FROM',
      error: 'Alamat pengirim (From) tidak valid. Gunakan format username@domain.',
    };
  }

  const toParsed = parseRecipientList(requestPayload.to);
  const ccParsed = parseRecipientList(requestPayload.cc);
  const bccParsed = parseRecipientList(requestPayload.bcc);

  if (toParsed.invalid.length > 0) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TO',
      error: `Alamat tujuan tidak valid: ${toParsed.invalid.join(', ')}`,
    };
  }
  if (ccParsed.invalid.length > 0) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_CC',
      error: `Alamat CC tidak valid: ${ccParsed.invalid.join(', ')}`,
    };
  }
  if (bccParsed.invalid.length > 0) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_BCC',
      error: `Alamat BCC tidak valid: ${bccParsed.invalid.join(', ')}`,
    };
  }
  if (toParsed.valid.length === 0) {
    return {
      ok: false,
      status: 400,
      code: 'EMPTY_TO',
      error: 'Masukkan minimal satu alamat email tujuan (Kepada).',
    };
  }
  const totalRecipients = toParsed.valid.length + ccParsed.valid.length + bccParsed.valid.length;
  if (totalRecipients > MAX_RECIPIENTS_TOTAL) {
    return {
      ok: false,
      status: 400,
      code: 'TOO_MANY_RECIPIENTS',
      error: `Maksimal ${MAX_RECIPIENTS_TOTAL} total penerima (To + CC + BCC) per email.`,
    };
  }

  let replyTo = '';
  if (requestPayload.replyTo && String(requestPayload.replyTo).trim()) {
    const rtNorm = normalizeEmailAddress(requestPayload.replyTo);
    if (!rtNorm) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_REPLY_TO',
        error: 'Format alamat Reply-To tidak valid.',
      };
    }
    replyTo = rtNorm.address;
  }

  const subject = sanitizeHeaderValue(requestPayload.subject || '', 300);
  if (!subject) {
    return {
      ok: false,
      status: 400,
      code: 'EMPTY_SUBJECT',
      error: 'Subjek email wajib diisi.',
    };
  }

  const rawText = String(requestPayload.textBody || '').trim();
  const rawHtml = String(requestPayload.htmlBody || '').trim();
  if (!rawText && !rawHtml) {
    return {
      ok: false,
      status: 400,
      code: 'EMPTY_BODY',
      error: 'Isi pesan email tidak boleh kosong.',
    };
  }

  const textBody = rawText || stripHtmlToText(rawHtml);
  const htmlBody = rawHtml || textToSimpleHtml(rawText);

  const attCheck = validateAttachments(requestPayload.attachments);
  if (!attCheck.ok) {
    return { ok: false, status: 400, code: attCheck.code, error: attCheck.error };
  }

  const fromName = sanitizeHeaderValue(
    requestPayload.fromName !== undefined ? requestPayload.fromName : outboundConfig.defaultFromName || '',
    120
  );

  const inReplyTo = sanitizeHeaderValue(requestPayload.inReplyTo || '', 300);
  const references = sanitizeHeaderValue(requestPayload.references || '', 900);

  const normalizedPayload = {
    fromAddress: fromNorm.address,
    fromDomain: fromNorm.domain,
    fromName,
    to: toParsed.valid,
    cc: ccParsed.valid,
    bcc: bccParsed.valid,
    replyTo,
    subject,
    textBody,
    htmlBody,
    inReplyTo,
    references,
    attachments: attCheck.attachments,
  };

  const resolved = resolveEffectiveProvider(outboundConfig, env, requestPayload.provider || '');

  if (resolved.provider === 'none') {
    return {
      ok: false,
      status: 503,
      code: 'NO_PROVIDER_CONFIGURED',
      provider: 'none',
      payload: normalizedPayload,
      error:
        'Belum ada layanan pengiriman email yang aktif. Aktifkan Cloudflare Email Sending atau masukkan API Key Brevo / Resend / SMTP di Pengaturan > Pengiriman Email.',
    };
  }

  let sendResult;
  if (resolved.provider === 'cloudflare') {
    sendResult = await sendViaCloudflare(env?.EMAIL, normalizedPayload);
  } else if (resolved.provider === 'brevo') {
    sendResult = await sendViaBrevo(outboundConfig.brevoApiKey, normalizedPayload);
  } else if (resolved.provider === 'resend') {
    sendResult = await sendViaResend(outboundConfig.resendApiKey, normalizedPayload);
  } else if (resolved.provider === 'smtp') {
    sendResult = await sendViaSmtp(outboundConfig, normalizedPayload);
  } else {
    sendResult = {
      ok: false,
      status: 400,
      code: 'UNKNOWN_PROVIDER',
      provider: resolved.provider,
      error: `Provider pengiriman "${resolved.provider}" tidak dikenal.`,
    };
  }

  return {
    ...sendResult,
    provider: sendResult.provider || resolved.provider,
    payload: normalizedPayload,
  };
}
