/**
 * Template struk/kwitansi pembayaran lunas (transaksional, dipicu pembayaran pelanggan).
 *
 *  - variant 'amc'    : Sky-Blue Al Muthi Creative (order.amc.web.id, QRIS GoPay Merchant).
 *  - variant 'studio' : Noir Obsidian + Warm Gold Adrian Muthi Studio (adrianmuthi.my.id/jasa, QRIS DANA Bisnis).
 *                       Tidak memakai satu pun warna biru AMC.
 *
 * Struktur <table> + inline CSS agar konsisten di Gmail, Apple Mail, dan Outlook.
 */

import { escapeHtml } from './welcome-template.js';

export const RECEIPT_VARIANTS = ['amc', 'studio'];

const FONT_STACK = "'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const AMC = {
  sky: '#0EA5E9',
  skyDark: '#0284C7',
  skyLight: '#38BDF8',
  skyInk: '#0369A1',
  bg: '#F0F9FF',
  card: '#FFFFFF',
  border: '#E0F2FE',
  text: '#0F172A',
  muted: '#475569',
  links: {
    order: 'https://order.amc.web.id',
    telegram: 'https://t.me/AMC_Bluebot',
    snk: 'https://snk.amc.web.id',
    site: 'https://amc.web.id',
    // order.amc.web.id/icons/icon-192.png dilayani sebagai HTML (fallback SPA); PNG resmi ada di sini.
    logo: 'https://pay.amc.web.id/assets/icon-192.png',
  },
};

const STUDIO = {
  noir: '#0B0D12',
  panel: '#12151C',
  line: '#262A33',
  gold: '#D4AF37',
  goldSoft: '#E6C65C',
  ivory: '#F5F1E6',
  muted: '#A8A296',
  links: {
    jasa: 'https://adrianmuthi.my.id/jasa',
    site: 'https://adrianmuthi.my.id',
  },
};

function cleanInput(value, maxLen) {
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F\u2028\u2029]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function formatRupiah(amount) {
  const n = Math.round(Number(amount) || 0);
  return 'Rp' + n.toLocaleString('id-ID').replace(/,/g, '.');
}

/** Waktu lunas dalam WIB, contoh: "21 Des 2026, 13.05 WIB". */
export function formatWib(epochSeconds) {
  const ms = Number(epochSeconds) * 1000;
  if (!Number.isFinite(ms) || ms <= 0) return '-';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const d = new Date(ms + 7 * 3600 * 1000);
  const pad = (v) => String(v).padStart(2, '0');
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}.${pad(d.getUTCMinutes())} WIB`;
}

function channelLabel(channel, variant) {
  if (variant === 'studio') return 'QRIS (DANA Bisnis)';
  return channel === 'QRIS_GOPAY' ? 'QRIS (GoPay Merchant)' : 'QRIS';
}

/** Normalisasi data struk. Semua teks dibersihkan; angka dipaksa bilangan bulat >= 0. */
export function normalizeReceipt(input = {}) {
  const variant = input.variant === 'studio' ? 'studio' : 'amc';
  const int = (v) => (Number.isSafeInteger(Number(v)) && Number(v) >= 0 ? Number(v) : 0);
  return {
    variant,
    txId: cleanInput(input.tx_id, 40),
    txType: cleanInput(input.tx_type, 10).toUpperCase(),
    orderCode: cleanInput(input.order_code, 64),
    item: cleanInput(input.item, 120) || (variant === 'studio' ? 'Layanan Studio' : 'Pesanan AMC'),
    customerName: cleanInput(input.customer_name, 60),
    email: cleanInput(input.email, 254),
    amount: int(input.amount),
    baseAmount: int(input.base_amount),
    uniqueCode: int(input.unique_code),
    feeAmount: int(input.fee_amount),
    creditAmount: int(input.credit_amount),
    channel: cleanInput(input.channel, 20),
    paidAt: int(input.paid_at),
  };
}

function row(label, value, styles, isLast) {
  const border = isLast ? '' : `border-bottom:1px solid ${styles.line};`;
  return `
                    <tr>
                      <td class="r-label" style="padding:10px 12px 10px 0;${border}font-family:${FONT_STACK};font-size:13px;line-height:20px;color:${styles.muted};width:42%;vertical-align:top;">${label}</td>
                      <td class="r-value" style="padding:10px 0;${border}font-family:${FONT_STACK};font-size:14px;line-height:20px;color:${styles.text};font-weight:600;text-align:right;word-break:break-word;">${value}</td>
                    </tr>`;
}

function rowsHtml(rows, styles) {
  return rows.map(([label, value], i) => row(label, value, styles, i === rows.length - 1)).join('');
}

const MOBILE_CSS = `
    @media only screen and (max-width: 620px) {
      .r-container { width: 100% !important; }
      .r-pad { padding-left: 20px !important; padding-right: 20px !important; }
      .r-h1 { font-size: 24px !important; line-height: 31px !important; }
      .r-total { font-size: 28px !important; line-height: 34px !important; }
      .r-cta a { display: block !important; }
      .r-label, .r-value { display: block !important; width: 100% !important; text-align: left !important; }
      .r-label { padding: 10px 0 2px 0 !important; border-bottom: 0 !important; }
      .r-value { padding: 0 0 10px 0 !important; }
    }`;

function shell({ title, preheader, bg, extraCss, body }) {
  return `<!DOCTYPE html>
<html lang="id" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="x-apple-disable-message-reformatting">
  ${extraCss.meta}
  <title>${escapeHtml(title)}</title>
  <style>${MOBILE_CSS}${extraCss.css}
  </style>
</head>
<body class="r-body" style="margin:0;padding:0;background:${bg};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${bg};">${escapeHtml(preheader)}</div>
${body}
</body>
</html>`;
}

/* ------------------------------------------------------------------ */
/* Varian AMC (Sky-Blue)                                               */
/* ------------------------------------------------------------------ */

function buildAmc(r) {
  const deposit = r.txType === 'DEPOSIT';
  const subject = `Struk Pembayaran Lunas ${r.txId} — Al Muthi Creative`;
  const preheader = `Pembayaran ${formatRupiah(r.amount)} untuk ${r.item} sudah kami terima. Simpan email ini sebagai bukti pembayaran.`;
  const paidAt = formatWib(r.paidAt);
  const method = channelLabel(r.channel, 'amc');
  const s = { line: AMC.border, muted: AMC.muted, text: AMC.text };
  const linkStyle = `color:${AMC.skyInk};font-weight:700;text-decoration:none;`;

  const rows = [
    ['No. Invoice', escapeHtml(r.txId)],
    ...(r.orderCode ? [[deposit ? 'ID Deposit' : 'ID Pesanan', escapeHtml(r.orderCode)]] : []),
    [deposit ? 'Jenis' : 'Item / Paket', escapeHtml(r.item)],
    ...(r.customerName ? [['Atas Nama', escapeHtml(r.customerName)]] : []),
    ...(r.baseAmount && r.baseAmount !== r.amount ? [['Harga', formatRupiah(r.baseAmount)]] : []),
    ...(r.feeAmount ? [['Biaya Layanan', formatRupiah(r.feeAmount)]] : []),
    ...(r.uniqueCode ? [['Kode Unik', formatRupiah(r.uniqueCode)]] : []),
    ...(deposit && r.creditAmount ? [['Saldo Masuk', formatRupiah(r.creditAmount)]] : []),
    ['Metode', escapeHtml(method)],
    ['Waktu Lunas', escapeHtml(paidAt)],
  ];

  const body = `  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="r-outer" style="background:${AMC.bg};">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="r-container r-card" style="width:600px;max-width:600px;background:${AMC.card};border:1px solid ${AMC.border};border-radius:20px;border-collapse:separate;overflow:hidden;">
          <tr>
            <td height="5" style="height:5px;line-height:5px;font-size:0;background:${AMC.sky};background-image:linear-gradient(90deg,${AMC.skyLight},${AMC.sky},${AMC.skyDark});">&nbsp;</td>
          </tr>
          <tr>
            <td class="r-pad" style="padding:28px 36px 8px 36px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td valign="middle" style="padding-right:10px;">
                    <img src="${AMC.links.logo}" alt="Al Muthi Creative (AMC)" width="44" height="44" style="display:block;width:44px;height:44px;border-radius:12px;border:0;outline:none;text-decoration:none;">
                  </td>
                  <td valign="middle" style="font-family:${FONT_STACK};">
                    <p class="r-text" style="margin:0;font-size:14px;line-height:18px;font-weight:800;letter-spacing:1.4px;color:${AMC.text};">AL MUTHI CREATIVE</p>
                    <p class="r-muted" style="margin:2px 0 0 0;font-size:12px;line-height:16px;color:${AMC.muted};">Struk pembayaran</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="r-pad" style="padding:18px 36px 0 36px;font-family:${FONT_STACK};">
              <span style="display:inline-block;padding:6px 12px;border-radius:999px;background:#DCFCE7;border:1px solid #BBF7D0;color:#166534;font-size:12px;line-height:16px;font-weight:700;">&#10003;&nbsp; Pembayaran Lunas</span>
              <h1 class="r-h1 r-text" style="margin:16px 0 6px 0;font-size:26px;line-height:34px;font-weight:800;color:${AMC.text};letter-spacing:-0.4px;">Terima kasih${r.customerName ? ', ' + escapeHtml(r.customerName) : ''}!</h1>
              <p class="r-muted" style="margin:0 0 18px 0;font-size:15px;line-height:24px;color:${AMC.muted};">${deposit ? 'Deposit saldo Anda sudah kami terima dan otomatis masuk ke Saldo AMC.' : 'Pembayaran pesanan Anda sudah kami terima. Pesanan diproses otomatis; pantau statusnya di Riwayat.'}</p>
              <p class="r-muted" style="margin:0;font-size:12px;line-height:16px;letter-spacing:1px;text-transform:uppercase;color:${AMC.muted};">Total dibayar</p>
              <p class="r-total" style="margin:4px 0 20px 0;font-size:32px;line-height:40px;font-weight:800;color:${AMC.skyInk};">${formatRupiah(r.amount)}</p>
            </td>
          </tr>
          <tr>
            <td class="r-pad" style="padding:0 36px 24px 36px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="r-soft" style="border-collapse:separate;background:${AMC.bg};border:1px solid ${AMC.border};border-radius:14px;">
                <tr>
                  <td style="padding:6px 18px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rowsHtml(rows, s)}
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="r-pad r-cta" align="center" style="padding:0 36px 24px 36px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;">
                <tr>
                  <td align="center" bgcolor="${AMC.skyInk}" style="border-radius:999px;background:${AMC.skyInk};">
                    <a href="${AMC.links.order}" target="_blank" rel="noopener" style="display:inline-block;padding:15px 34px;border-radius:999px;background:${AMC.skyInk};color:#FFFFFF;font-family:${FONT_STACK};font-size:16px;line-height:20px;font-weight:700;text-decoration:none;">Buka Riwayat Pesanan &rarr;</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="r-pad" style="padding:0 36px 28px 36px;font-family:${FONT_STACK};">
              <p class="r-muted" style="margin:0 0 6px 0;font-size:14px;line-height:21px;color:${AMC.muted};">Butuh bantuan? Bot Telegram: <a href="${AMC.links.telegram}" class="r-link" style="${linkStyle}">t.me/AMC_Bluebot</a></p>
              <p class="r-muted" style="margin:0 0 14px 0;font-size:14px;line-height:21px;color:${AMC.muted};">Ketentuan garansi: <a href="${AMC.links.snk}" class="r-link" style="${linkStyle}">snk.amc.web.id</a></p>
              <p class="r-muted" style="margin:0;font-size:12px;line-height:19px;color:${AMC.muted};">Email ini dikirim otomatis oleh <strong>info@amc.web.id</strong> sebagai bukti pembayaran ${escapeHtml(r.txId)}. Email ini bukan promosi dan hanya dikirim satu kali per transaksi.</p>
            </td>
          </tr>
        </table>
        <p class="r-muted" style="margin:16px 0 0 0;font-family:${FONT_STACK};font-size:12px;line-height:18px;color:${AMC.muted};">&copy; ${new Date().getUTCFullYear()} Al Muthi Creative &middot; <a href="${AMC.links.site}" class="r-link" style="${linkStyle}font-weight:600;">amc.web.id</a></p>
      </td>
    </tr>
  </table>`;

  const html = shell({
    title: subject,
    preheader,
    bg: AMC.bg,
    extraCss: {
      meta: '<meta name="color-scheme" content="light dark">\n  <meta name="supported-color-schemes" content="light dark">',
      css: `
    @media (prefers-color-scheme: dark) {
      .r-body, .r-outer { background: #0B1220 !important; }
      .r-card { background: #111A2E !important; border-color: #1E3A5F !important; }
      .r-soft { background: #0F2340 !important; border-color: #1E3A5F !important; }
      .r-text, .r-h1, .r-value { color: #F1F5F9 !important; }
      .r-muted, .r-label { color: #CBD5E1 !important; }
      .r-link, .r-total { color: #7DD3FC !important; }
      .r-label, .r-value { border-color: #1E3A5F !important; }
    }`,
    },
    body,
  });

  const text = [
    `PEMBAYARAN LUNAS — AL MUTHI CREATIVE`,
    '',
    `Terima kasih${r.customerName ? ', ' + r.customerName : ''}!`,
    deposit
      ? 'Deposit saldo Anda sudah kami terima dan otomatis masuk ke Saldo AMC.'
      : 'Pembayaran pesanan Anda sudah kami terima. Pesanan diproses otomatis; pantau statusnya di Riwayat.',
    '',
    `Total dibayar : ${formatRupiah(r.amount)}`,
    ...rows.map(([label, value]) => `${label.padEnd(14)}: ${label === 'Metode' ? method : label === 'Waktu Lunas' ? paidAt : decodeText(value)}`),
    '',
    `Buka Riwayat Pesanan: ${AMC.links.order}`,
    `Bot Telegram: ${AMC.links.telegram}`,
    `Ketentuan garansi: ${AMC.links.snk}`,
    '',
    '--',
    `Email ini dikirim otomatis oleh info@amc.web.id sebagai bukti pembayaran ${r.txId}. Email ini bukan promosi dan hanya dikirim satu kali per transaksi.`,
  ].join('\n');

  return { subject, html, text };
}

/* ------------------------------------------------------------------ */
/* Varian Studio (Noir Obsidian + Warm Gold)                           */
/* ------------------------------------------------------------------ */

function buildStudio(r) {
  const subject = `Kwitansi Lunas ${r.orderCode || r.txId} — Adrian Muthi Studio`;
  const preheader = `Pembayaran ${formatRupiah(r.amount)} untuk ${r.item} sudah lunas. Simpan email ini sebagai kwitansi.`;
  const paidAt = formatWib(r.paidAt);
  const method = channelLabel(r.channel, 'studio');
  const s = { line: STUDIO.line, muted: STUDIO.muted, text: STUDIO.ivory };
  const linkStyle = `color:${STUDIO.gold};font-weight:700;text-decoration:none;`;

  const rows = [
    ['Kode Order', escapeHtml(r.orderCode || '-')],
    ['Layanan', escapeHtml(r.item)],
    ...(r.customerName ? [['Atas Nama', escapeHtml(r.customerName)]] : []),
    ['Nominal', formatRupiah(r.amount)],
    ['Status', 'LUNAS'],
    ['Metode', escapeHtml(method)],
    ['No. Referensi', escapeHtml(r.txId)],
    ['Waktu Lunas', escapeHtml(paidAt)],
  ];

  const body = `  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${STUDIO.noir};">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="r-container" style="width:600px;max-width:600px;background:${STUDIO.panel};border:1px solid ${STUDIO.line};border-radius:18px;border-collapse:separate;overflow:hidden;">
          <tr>
            <td height="3" style="height:3px;line-height:3px;font-size:0;background:${STUDIO.gold};">&nbsp;</td>
          </tr>
          <tr>
            <td class="r-pad" style="padding:30px 36px 6px 36px;font-family:${FONT_STACK};">
              <p style="margin:0;font-size:12px;line-height:16px;font-weight:700;letter-spacing:3px;text-transform:uppercase;color:${STUDIO.gold};">Adrian Muthi Studio</p>
              <p style="margin:4px 0 0 0;font-size:12px;line-height:16px;color:${STUDIO.muted};">Kwitansi pembayaran</p>
            </td>
          </tr>
          <tr>
            <td class="r-pad" style="padding:20px 36px 0 36px;font-family:${FONT_STACK};">
              <span style="display:inline-block;padding:6px 12px;border-radius:999px;border:1px solid ${STUDIO.gold};color:${STUDIO.gold};font-size:12px;line-height:16px;font-weight:700;letter-spacing:1.5px;">LUNAS</span>
              <h1 class="r-h1" style="margin:16px 0 6px 0;font-size:26px;line-height:34px;font-weight:800;color:${STUDIO.ivory};letter-spacing:-0.3px;">Terima kasih${r.customerName ? ', ' + escapeHtml(r.customerName) : ''}.</h1>
              <p style="margin:0 0 18px 0;font-size:15px;line-height:24px;color:${STUDIO.muted};">Pembayaran untuk layanan studio sudah lunas. Adrian akan menghubungi Anda lewat WhatsApp untuk langkah berikutnya.</p>
              <p style="margin:0;font-size:12px;line-height:16px;letter-spacing:1px;text-transform:uppercase;color:${STUDIO.muted};">Total dibayar</p>
              <p class="r-total" style="margin:4px 0 20px 0;font-size:32px;line-height:40px;font-weight:800;color:${STUDIO.goldSoft};">${formatRupiah(r.amount)}</p>
            </td>
          </tr>
          <tr>
            <td class="r-pad" style="padding:0 36px 24px 36px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:${STUDIO.noir};border:1px solid ${STUDIO.line};border-radius:12px;">
                <tr>
                  <td style="padding:6px 18px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rowsHtml(rows, s)}
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="r-pad r-cta" align="center" style="padding:0 36px 24px 36px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;">
                <tr>
                  <td align="center" bgcolor="${STUDIO.gold}" style="border-radius:999px;background:${STUDIO.gold};">
                    <a href="${STUDIO.links.jasa}" target="_blank" rel="noopener" style="display:inline-block;padding:15px 34px;border-radius:999px;background:${STUDIO.gold};color:${STUDIO.noir};font-family:${FONT_STACK};font-size:16px;line-height:20px;font-weight:800;text-decoration:none;">Cek &amp; Cetak Kwitansi &rarr;</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="r-pad" style="padding:0 36px 28px 36px;font-family:${FONT_STACK};">
              <p style="margin:0;font-size:12px;line-height:19px;color:${STUDIO.muted};">Email ini dikirim otomatis sebagai kwitansi pembayaran ${escapeHtml(r.orderCode || r.txId)} di <a href="${STUDIO.links.jasa}" style="${linkStyle}">adrianmuthi.my.id/jasa</a>. Email ini bukan promosi dan hanya dikirim satu kali per transaksi.</p>
            </td>
          </tr>
        </table>
        <p style="margin:16px 0 0 0;font-family:${FONT_STACK};font-size:12px;line-height:18px;color:${STUDIO.muted};">&copy; ${new Date().getUTCFullYear()} Adrian Ali Muthi &middot; <a href="${STUDIO.links.site}" style="${linkStyle}font-weight:600;">adrianmuthi.my.id</a></p>
      </td>
    </tr>
  </table>`;

  const html = shell({
    title: subject,
    preheader,
    bg: STUDIO.noir,
    // Desain gelap tetap: minta klien email tidak membalik warnanya.
    extraCss: { meta: '<meta name="color-scheme" content="dark">\n  <meta name="supported-color-schemes" content="dark">', css: '' },
    body,
  });

  const text = [
    'KWITANSI LUNAS — ADRIAN MUTHI STUDIO',
    '',
    `Terima kasih${r.customerName ? ', ' + r.customerName : ''}.`,
    'Pembayaran untuk layanan studio sudah lunas. Adrian akan menghubungi Anda lewat WhatsApp untuk langkah berikutnya.',
    '',
    ...rows.map(([label, value]) => `${label.padEnd(14)}: ${label === 'Metode' ? method : label === 'Waktu Lunas' ? paidAt : decodeText(value)}`),
    '',
    `Cek & cetak kwitansi: ${STUDIO.links.jasa}`,
    '',
    '--',
    `Email ini dikirim otomatis sebagai kwitansi pembayaran ${r.orderCode || r.txId}. Email ini bukan promosi dan hanya dikirim satu kali per transaksi.`,
  ].join('\n');

  return { subject, html, text };
}

function decodeText(value) {
  return String(value)
    .replace(/&#96;/g, '`')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

/**
 * @param {object} input Data dari amc-pay (lihat normalizeReceipt).
 * @returns {{ subject: string, html: string, text: string }}
 */
export function buildReceiptEmail(input) {
  const r = normalizeReceipt(input);
  return r.variant === 'studio' ? buildStudio(r) : buildAmc(r);
}
