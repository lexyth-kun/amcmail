// Membawa kunci 2FA dan login dari mail.amc.web.id ke mail.almuthi.id.
// Keduanya hanya tersimpan di browser pelanggan, jadi pengalihan biasa akan membuatnya tampak hilang.
// Data dikirim langsung antar tab, tidak pernah lewat alamat halaman atau server.
import { LINKS, MAIL_ORIGINS, hostOf } from './site.js';

const [OLD, NEW] = MAIL_ORIGINS;
const KEYS = { saved: 'amc_mail_saved_2fa', shares: 'amc_mail_2fa_shares', token: 'amc_mail_user_token', active: 'amc_mail_active_address', theme: 'amc_mail_theme' };
const DONE = 'amc_mail_sudah_pindah';
const HASH = '#pindah';

const read = (key) => { try { return localStorage.getItem(key) || ''; } catch { return ''; } };
const list = (raw) => { try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

/** Menambah yang belum ada. Data di alamat baru tidak pernah ditimpa. */
export function merge(current, incoming, key) {
  const known = new Set(current.map((x) => x?.[key]));
  const extra = (Array.isArray(incoming) ? incoming : []).filter((x) => x && typeof x[key] === 'string' && x[key] && !known.has(x[key]) && known.add(x[key]));
  return [...current, ...extra.slice(0, 500)];
}

function panel(text, button) {
  document.getElementById('amc-pindah')?.remove();
  const box = document.createElement('dialog');
  box.id = 'amc-pindah';
  box.setAttribute('aria-labelledby', 'amc-pindah-judul');
  box.style.cssText = 'max-width:min(400px,calc(100vw - 32px));padding:24px;border:0;border-radius:16px;background:#fff;color:#0f172a;font:16px/1.5 system-ui,sans-serif;box-shadow:0 24px 60px rgba(15,23,42,.25)';
  const h = document.createElement('h2'), p = document.createElement('p');
  h.id = 'amc-pindah-judul';
  h.textContent = 'AMC Mail pindah alamat';
  h.style.cssText = 'margin:0 0 8px;font-size:20px;line-height:1.3;color:#0f172a';
  p.textContent = text;
  p.style.cssText = 'margin:0;color:#334155';
  p.setAttribute('role', 'status');
  box.append(h, p);
  if (button) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = button.label;
    b.style.cssText = 'margin-top:20px;width:100%;min-height:48px;border:0;border-radius:12px;background:#0369a1;color:#fff;font:600 16px system-ui,sans-serif;cursor:pointer';
    b.addEventListener('click', button.run);
    box.append(b);
  }
  box.addEventListener('cancel', (e) => e.preventDefault());
  document.body.append(box);
  box.showModal();
}

function leave() {
  const here = location.pathname + location.search;
  const data = { saved: list(read(KEYS.saved)), shares: list(read(KEYS.shares)), token: read(KEYS.token), active: read(KEYS.active), theme: read(KEYS.theme) };
  const nothing = !data.saved.length && !data.shares.length && !data.token;
  if (nothing || read(DONE)) return location.replace(NEW + here + location.hash);
  let tab = null;
  addEventListener('message', (e) => {
    if (e.origin !== NEW || !tab || e.source !== tab) return;
    if (e.data?.type === 'amc-mail:siap') tab.postMessage({ type: 'amc-mail:data', data }, NEW);
    if (e.data?.type === 'amc-mail:tersimpan') {
      try { localStorage.setItem(DONE, '1'); } catch {}
      panel(`Sudah selesai. Lanjutkan di ${hostOf(NEW)}, tab ini boleh ditutup.`);
    }
  });
  const open = () => {
    tab = window.open(NEW + here + HASH, '_blank');
    if (!tab) panel('Browser menahan tab baru. Izinkan pop-up untuk halaman ini, lalu tekan lagi.', { label: 'Coba lagi', run: open });
  };
  panel(`Alamat barunya ${hostOf(NEW)}. Tekan tombol di bawah supaya login dan kunci 2FA di perangkat ini ikut terbawa.`, { label: 'Pindahkan dan lanjut', run: open });
}

function arrive() {
  const old = window.opener;
  history.replaceState(null, '', location.pathname + location.search);
  if (!old) return;
  addEventListener('message', (e) => {
    if (e.origin !== OLD || e.source !== old || e.data?.type !== 'amc-mail:data') return;
    const d = e.data.data ?? {};
    try {
      localStorage.setItem(KEYS.saved, JSON.stringify(merge(list(read(KEYS.saved)), d.saved, 'secret')));
      localStorage.setItem(KEYS.shares, JSON.stringify(merge(list(read(KEYS.shares)), d.shares, 'id')));
      for (const k of ['token', 'active', 'theme']) if (!read(KEYS[k]) && typeof d[k] === 'string' && d[k]) localStorage.setItem(KEYS[k], d[k]);
    } catch { return; } // Penyimpanan penuh atau diblokir: tab lama tetap menampilkan tombolnya.
    old.postMessage({ type: 'amc-mail:tersimpan' }, OLD);
    location.reload();
  });
  old.postMessage({ type: 'amc-mail:siap' }, OLD);
}

// Baru aktif setelah alamat utama di site.js diganti ke almuthi.id.
if (typeof location !== 'undefined') {
  if (location.origin === OLD && LINKS.mail === NEW) leave();
  else if (location.origin === NEW && location.hash === HASH) arrive();
}
