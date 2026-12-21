/**
 * Template Welcome Email AMC (Sky-Blue).
 * Struktur <table> + inline CSS agar konsisten di Gmail, Apple Mail, dan Outlook.
 * Blok <style> di <head> hanya peningkatan opsional (mobile & dark mode); tanpanya email tetap rapi.
 */

export const WELCOME_SUBJECT = 'Selamat Datang di Al Muthi Creative (AMC) — Akun Anda Siap Digunakan';

const LINKS = {
  order: 'https://order.amc.web.id',
  snk: 'https://snk.amc.web.id',
  wa: 'https://wa.me/628197642010',
  telegram: 'https://t.me/infoamc0',
  site: 'https://amc.web.id',
};

const COLORS = {
  sky: '#0EA5E9',
  skyDark: '#0284C7',
  skyLight: '#38BDF8',
  skyInk: '#0369A1', // sky-700: dipakai untuk teks/tombol agar kontras >= 4.5:1 (WCAG AA)
  bg: '#F0F9FF',
  card: '#FFFFFF',
  border: '#E0F2FE',
  text: '#0F172A',
  muted: '#475569',
};

const FONT_STACK = "'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/`/g, '&#96;');
}

/** Rapikan input bebas: buang karakter kontrol/baris baru dan potong panjangnya. */
function cleanInput(value, maxLen) {
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F\u2028\u2029]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function describeSignupMethod(method) {
  const m = String(method || '').toLowerCase();
  return m === 'google' || m === 'google.com' ? 'Akun Google' : 'Email & Password';
}

function infoCard(number, title, body) {
  return `
              <tr>
                <td style="padding:0 0 12px 0;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="amc-soft" style="border-collapse:separate;background:${COLORS.bg};border:1px solid ${COLORS.border};border-radius:14px;">
                    <tr>
                      <td valign="top" width="44" class="amc-card-num" style="padding:16px 0 16px 16px;">
                        <div class="amc-badge" style="width:32px;height:32px;line-height:32px;border-radius:9px;background:${COLORS.border};color:${COLORS.skyInk};font-family:${FONT_STACK};font-size:13px;font-weight:800;text-align:center;">${number}</div>
                      </td>
                      <td valign="top" class="amc-card-body" style="padding:14px 16px 16px 12px;font-family:${FONT_STACK};">
                        <p class="amc-text" style="margin:0 0 4px 0;font-size:15px;line-height:22px;font-weight:700;color:${COLORS.text};">${title}</p>
                        <p class="amc-muted" style="margin:0;font-size:14px;line-height:21px;color:${COLORS.muted};">${body}</p>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>`;
}

function detailRow(label, value, isLast = false) {
  const border = isLast ? '' : `border-bottom:1px solid ${COLORS.border};`;
  return `
                    <tr>
                      <td class="amc-muted amc-dl-label" style="padding:10px 12px 10px 0;${border}font-family:${FONT_STACK};font-size:13px;line-height:20px;color:${COLORS.muted};width:40%;vertical-align:top;">${label}</td>
                      <td class="amc-text amc-dl-value" style="padding:10px 0;${border}font-family:${FONT_STACK};font-size:14px;line-height:20px;color:${COLORS.text};font-weight:600;text-align:right;word-break:break-word;">${value}</td>
                    </tr>`;
}

/**
 * @param {{ displayName?: string, username?: string, email: string, method?: string, referralCode?: string }} input
 * @returns {{ subject: string, html: string, text: string }}
 */
export function buildWelcomeEmail({ displayName, username, email, method, referralCode } = {}) {
  const cleanEmail = cleanInput(email, 254);
  const cleanName = cleanInput(displayName, 80);
  const cleanUsername = cleanInput(username, 40).replace(/^@+/, '');
  const cleanReferral = cleanInput(referralCode, 40);
  const methodLabel = describeSignupMethod(method);
  const greetingName = cleanName || cleanUsername || cleanEmail.split('@')[0] || 'Sobat AMC';
  const year = new Date().getUTCFullYear();

  const safe = {
    name: escapeHtml(greetingName),
    email: escapeHtml(cleanEmail),
    username: escapeHtml(cleanUsername),
    referral: escapeHtml(cleanReferral),
    method: escapeHtml(methodLabel),
  };

  const detailRows = [
    ['Email Terdaftar', safe.email],
    ...(cleanUsername ? [['Username', `@${safe.username}`]] : []),
    ['Metode Daftar', safe.method],
    ...(cleanReferral ? [['Kode Referral Digunakan', safe.referral]] : []),
  ];
  const detailRowsHtml = detailRows
    .map(([label, value], i) => detailRow(label, value, i === detailRows.length - 1))
    .join('');

  const linkStyle = `color:${COLORS.skyInk};font-weight:700;text-decoration:none;`;

  const cards = [
    infoCard(
      '01',
      'Belanja Otomatis 24 Jam',
      `Akses aplikasi AI, desain, &amp; layanan digital secara instan via QRIS &amp; Saldo di <a href="${LINKS.order}" class="amc-link" style="${linkStyle}">order.amc.web.id</a>.`
    ),
    infoCard(
      '02',
      'Program Referral 10% + Bonus Rp10.000',
      'Ajak teman topup Rp100.000, Anda otomatis dapat saldo Rp10.000 (10%) pada deposit pertamanya. Plus bonus ekstra Rp10.000 setiap 10 teman aktif.'
    ),
    infoCard(
      '03',
      'Transparan &amp; Bergaransi',
      `Cek panduan dan ketentuan garansi lengkap kapan saja di <a href="${LINKS.snk}" class="amc-link" style="${linkStyle}">snk.amc.web.id</a>.`
    ),
  ].join('');

  const preheader = 'Akun AMC Anda sudah aktif. Mulai belanja layanan digital otomatis 24 jam di order.amc.web.id.';

  const html = `<!DOCTYPE html>
<html lang="id" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <meta name="x-apple-disable-message-reformatting">
  <title>${escapeHtml(WELCOME_SUBJECT)}</title>
  <style>
    @media only screen and (max-width: 620px) {
      .amc-container { width: 100% !important; }
      .amc-pad { padding-left: 20px !important; padding-right: 20px !important; }
      .amc-h1 { font-size: 24px !important; line-height: 31px !important; }
      .amc-cta a { display: block !important; }
      .amc-dl-label, .amc-dl-value { display: block !important; width: 100% !important; text-align: left !important; }
      .amc-dl-label { padding: 10px 0 2px 0 !important; border-bottom: 0 !important; }
      .amc-dl-value { padding: 0 0 10px 0 !important; }
      .amc-card-num { padding-left: 14px !important; width: 36px !important; }
      .amc-card-body { padding-left: 10px !important; padding-right: 14px !important; }
    }
    @media (prefers-color-scheme: dark) {
      .amc-body, .amc-outer { background: #0B1220 !important; }
      .amc-card { background: #111A2E !important; border-color: #1E3A5F !important; }
      .amc-soft { background: #0F2340 !important; border-color: #1E3A5F !important; }
      .amc-badge { background: #1E3A5F !important; color: #7DD3FC !important; }
      .amc-text, .amc-h1 { color: #F1F5F9 !important; }
      .amc-muted { color: #CBD5E1 !important; }
      .amc-link { color: #7DD3FC !important; }
      .amc-divider { border-color: #1E3A5F !important; }
      .amc-dl-label, .amc-dl-value { border-color: #1E3A5F !important; }
    }
  </style>
</head>
<body class="amc-body" style="margin:0;padding:0;background:${COLORS.bg};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${COLORS.bg};">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="amc-outer" style="background:${COLORS.bg};">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="amc-container amc-card" style="width:600px;max-width:600px;background:${COLORS.card};border:1px solid ${COLORS.border};border-radius:20px;border-collapse:separate;overflow:hidden;">
          <tr>
            <td height="5" style="height:5px;line-height:5px;font-size:0;background:${COLORS.sky};background-image:linear-gradient(90deg,${COLORS.skyLight},${COLORS.sky},${COLORS.skyDark});">&nbsp;</td>
          </tr>
          <tr>
            <td class="amc-pad" style="padding:28px 36px 8px 36px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td valign="middle" style="font-family:${FONT_STACK};">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td valign="middle" style="padding-right:10px;">
                          <div style="width:40px;height:40px;line-height:40px;border-radius:11px;background:${COLORS.sky};background-image:linear-gradient(135deg,${COLORS.skyLight},${COLORS.skyDark});color:#FFFFFF;font-family:${FONT_STACK};font-size:14px;font-weight:800;letter-spacing:0.5px;text-align:center;">AMC</div>
                        </td>
                        <td valign="middle" style="font-family:${FONT_STACK};">
                          <p class="amc-text" style="margin:0;font-size:14px;line-height:18px;font-weight:800;letter-spacing:1.4px;color:${COLORS.text};">AL MUTHI CREATIVE</p>
                          <p class="amc-muted" style="margin:2px 0 0 0;font-size:12px;line-height:16px;color:${COLORS.muted};">amc.web.id</p>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:22px;">
                    <span style="display:inline-block;padding:6px 12px;border-radius:999px;background:#DCFCE7;border:1px solid #BBF7D0;color:#166534;font-family:${FONT_STACK};font-size:12px;line-height:16px;font-weight:700;">&#10003;&nbsp; Pendaftaran Berhasil</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="amc-pad" style="padding:16px 36px 0 36px;font-family:${FONT_STACK};">
              <h1 class="amc-h1" style="margin:0 0 10px 0;font-size:28px;line-height:36px;font-weight:800;color:${COLORS.text};letter-spacing:-0.4px;">Halo, ${safe.name}!</h1>
              <p class="amc-muted" style="margin:0 0 22px 0;font-size:15px;line-height:24px;color:${COLORS.muted};">Selamat bergabung di <strong class="amc-text" style="color:${COLORS.text};">Al Muthi Creative</strong>. Akun Anda sudah aktif dan siap dipakai untuk belanja layanan digital kapan saja.</p>
            </td>
          </tr>
          <tr>
            <td class="amc-pad" style="padding:0 36px 24px 36px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="amc-soft" style="border-collapse:separate;background:${COLORS.bg};border:1px solid ${COLORS.border};border-radius:14px;">
                <tr>
                  <td style="padding:6px 18px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${detailRowsHtml}
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="amc-pad" style="padding:0 36px 8px 36px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${cards}
              </table>
            </td>
          </tr>
          <tr>
            <td class="amc-pad amc-cta" align="center" style="padding:12px 36px 28px 36px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;">
                <tr>
                  <td align="center" bgcolor="${COLORS.skyInk}" style="border-radius:999px;background:${COLORS.skyInk};">
                    <a href="${LINKS.order}" target="_blank" rel="noopener" style="display:inline-block;padding:15px 34px;border-radius:999px;background:${COLORS.skyInk};color:#FFFFFF;font-family:${FONT_STACK};font-size:16px;line-height:20px;font-weight:700;text-decoration:none;">Mulai Belanja di AMC &rarr;</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="amc-pad" style="padding:0 36px;">
              <div class="amc-divider" style="border-top:1px solid ${COLORS.border};height:1px;line-height:1px;font-size:0;">&nbsp;</div>
            </td>
          </tr>
          <tr>
            <td class="amc-pad" style="padding:20px 36px 8px 36px;font-family:${FONT_STACK};">
              <p class="amc-text" style="margin:0 0 10px 0;font-size:14px;line-height:20px;font-weight:700;color:${COLORS.text};">Butuh bantuan cepat?</p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td class="amc-muted" style="padding:4px 0;font-family:${FONT_STACK};font-size:14px;line-height:21px;color:${COLORS.muted};">Bot WA Resmi: <a href="${LINKS.wa}" class="amc-link" style="${linkStyle}">0819-764-2010</a></td>
                </tr>
                <tr>
                  <td class="amc-muted" style="padding:4px 0;font-family:${FONT_STACK};font-size:14px;line-height:21px;color:${COLORS.muted};">Channel Promo Telegram: <a href="${LINKS.telegram}" class="amc-link" style="${linkStyle}">t.me/infoamc0</a></td>
                </tr>
                <tr>
                  <td class="amc-muted" style="padding:4px 0;font-family:${FONT_STACK};font-size:14px;line-height:21px;color:${COLORS.muted};">Syarat Garansi: <a href="${LINKS.snk}" class="amc-link" style="${linkStyle}">snk.amc.web.id</a></td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="amc-pad" style="padding:16px 36px 28px 36px;font-family:${FONT_STACK};">
              <p class="amc-muted" style="margin:0;font-size:12px;line-height:19px;color:${COLORS.muted};">Email ini dikirim otomatis oleh <strong>info@amc.web.id</strong> karena ada pendaftaran akun di <a href="${LINKS.order}" class="amc-link" style="${linkStyle}">order.amc.web.id</a> menggunakan alamat ${safe.email}. Jika Anda merasa tidak mendaftar, abaikan email ini.</p>
            </td>
          </tr>
        </table>
        <p class="amc-muted" style="margin:16px 0 0 0;font-family:${FONT_STACK};font-size:12px;line-height:18px;color:${COLORS.muted};">&copy; ${year} Al Muthi Creative &middot; <a href="${LINKS.site}" class="amc-link" style="${linkStyle}font-weight:600;">amc.web.id</a></p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textLines = [
    `Halo, ${greetingName}!`,
    '',
    'Selamat bergabung di Al Muthi Creative (AMC). Akun Anda sudah aktif dan siap dipakai untuk belanja layanan digital kapan saja.',
    '',
    'DETAIL AKUN',
    `- Email Terdaftar : ${cleanEmail}`,
    ...(cleanUsername ? [`- Username        : @${cleanUsername}`] : []),
    `- Metode Daftar   : ${methodLabel}`,
    ...(cleanReferral ? [`- Kode Referral   : ${cleanReferral}`] : []),
    '',
    '1) Belanja Otomatis 24 Jam',
    `   Akses aplikasi AI, desain, & layanan digital secara instan via QRIS & Saldo di ${LINKS.order}`,
    '',
    '2) Program Referral 10% + Bonus Rp10.000',
    '   Ajak teman topup Rp100.000, Anda otomatis dapat saldo Rp10.000 (10%) pada deposit pertamanya.',
    '   Plus bonus ekstra Rp10.000 setiap 10 teman aktif.',
    '',
    '3) Transparan & Bergaransi',
    `   Cek panduan dan ketentuan garansi lengkap kapan saja di ${LINKS.snk}`,
    '',
    `Mulai Belanja di AMC: ${LINKS.order}`,
    '',
    'BUTUH BANTUAN CEPAT?',
    `- Bot WA Resmi (0819-764-2010): ${LINKS.wa}`,
    `- Channel Promo Telegram: ${LINKS.telegram}`,
    `- Syarat Garansi: ${LINKS.snk}`,
    '',
    '--',
    `Email ini dikirim otomatis oleh info@amc.web.id karena ada pendaftaran akun di order.amc.web.id menggunakan alamat ${cleanEmail}. Jika Anda merasa tidak mendaftar, abaikan email ini.`,
    `(c) ${year} Al Muthi Creative - ${LINKS.site}`,
  ];

  return { subject: WELCOME_SUBJECT, html, text: textLines.join('\n') };
}
