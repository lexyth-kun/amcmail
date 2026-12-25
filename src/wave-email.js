import { LINKS } from '../public/js/site.js';

// Dibuat oleh scripts/make-wave-gif.py.
export const WAVE_URL = `${LINKS.mail}/assets/amc-wave.gif`;
export const FONT = "'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** Baris paling atas kartu email. inner = lebar kartu dikurangi garis tepi. */
export const waveBanner = (inner) => `<tr>
            <td bgcolor="#38BDF8" style="background:#38BDF8;border-radius:19px 19px 0 0;font-size:0;line-height:0;">
              <img src="${WAVE_URL}" alt="Tangan melambai dari AMC" width="${inner}" style="display:block;width:100%;height:auto;border-radius:19px 19px 0 0;border:0;">
            </td>
          </tr>`;

/** Kerangka email singkat AMC. Semua isian harus sudah aman untuk HTML. */
export function waveEmail({ title, heading, intro, box, note, ignore }) {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background:#F0F9FF;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F0F9FF;">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table role="presentation" width="480" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:480px;background:#FFFFFF;border:1px solid #E0F2FE;border-radius:20px;border-collapse:separate;">
          ${waveBanner(478)}
          <tr>
            <td style="padding:24px 28px 0 28px;font-family:${FONT};">
              <p style="margin:0 0 6px 0;font-size:13px;line-height:18px;font-weight:800;color:#0369A1;">Al Muthi Creative</p>
              <h1 style="margin:0 0 8px 0;font-size:22px;line-height:30px;font-weight:800;color:#0F172A;">${heading}</h1>
              <p style="margin:0 0 20px 0;font-size:15px;line-height:23px;color:#475569;">${intro}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px;">
              ${box}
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
}
