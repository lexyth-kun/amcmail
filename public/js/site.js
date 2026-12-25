// Alamat situs AMC. Dipakai halaman (app.js) dan Worker (src/), dan bisa dibuka publik: jangan menaruh rahasia di sini.

// Alamat utama untuk semua tautan. Tautan tetap di index.html dan checkout.html ditulis sama.
export const MAIN_DOMAIN = 'almuthi.id';

export const LINKS = {
  site: `https://${MAIN_DOMAIN}`,
  order: `https://order.${MAIN_DOMAIN}`,
  mail: `https://mail.${MAIN_DOMAIN}`,
  pay: `https://pay.${MAIN_DOMAIN}`,
  snk: `https://snk.${MAIN_DOMAIN}`,
};

// Daftar izin ditulis lengkap dan tidak ikut MAIN_DOMAIN, karena alamat lama dan baru diterima bersamaan.
export const MAIL_ORIGINS = ['https://mail.amc.web.id', 'https://mail.almuthi.id'];
export const STORE_ORIGINS = ['https://order.amc.web.id', 'https://amc.web.id', 'https://order.almuthi.id', 'https://almuthi.id'];

/** Alamat AMC Mail yang sedang dibuka, atau alamat utama bila asalnya tidak dikenal. */
export const selfOrigin = (current) => (MAIL_ORIGINS.includes(current) ? current : LINKS.mail);

export const hostOf = (link) => new URL(link).host;
