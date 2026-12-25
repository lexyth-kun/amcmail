import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WELCOME_SUBJECT, buildWelcomeEmail, escapeHtml } from '../src/welcome-template.js';

test('subject profesional sesuai brief', () => {
  const { subject } = buildWelcomeEmail({ email: 'a@b.co' });
  assert.equal(subject, 'Selamat Datang di Al Muthi Creative (AMC) — Akun Anda Siap Digunakan');
  assert.equal(subject, WELCOME_SUBJECT);
});

test('escapeHtml menetralkan karakter HTML', () => {
  assert.equal(escapeHtml(`<a href="x" onclick='y'>&\``), '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&#96;');
});

test('semua input user di-escape (anti XSS / HTML injection)', () => {
  const { html } = buildWelcomeEmail({
    displayName: '<script>alert(1)</script>',
    username: '"><img src=x onerror=alert(2)>',
    email: 'x"><svg onload=alert(3)>@evil.com',
    method: 'password',
    referralCode: '<b>REF</b>',
  });
  assert.ok(!html.includes('<script>alert'), 'script mentah tidak boleh lolos');
  assert.ok(!/<img[^>]*onerror/i.test(html), 'img onerror tidak boleh lolos');
  assert.ok(!/<svg/i.test(html), 'svg tidak boleh lolos');
  assert.ok(!html.includes('<b>REF</b>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!/<script\b/i.test(html), 'template tidak memuat tag <script> sama sekali');
});

test('HTML memuat nama, email, CTA, referral 10% dan milestone 10 teman aktif', () => {
  const { html } = buildWelcomeEmail({
    displayName: 'Rizky Pratama',
    username: 'rizkyp',
    email: 'rizky@gmail.com',
    method: 'password',
    referralCode: 'AMC10RZ',
  });
  assert.ok(html.includes('Halo, Rizky Pratama!'));
  assert.ok(html.includes('rizky@gmail.com'));
  assert.ok(html.includes('href="https://order.almuthi.id"'));
  assert.ok(html.includes('Mulai Belanja di AMC &rarr;'));
  assert.ok(html.includes('Program Referral 10% + Bonus Rp10.000'));
  assert.ok(html.includes('setiap 10 teman aktif'));
  assert.ok(html.includes('Rp100.000'));
  assert.ok(html.includes('Email &amp; Password'));
  assert.ok(html.includes('Kode Referral Digunakan'));
  assert.ok(html.includes('AMC10RZ'));
  assert.ok(html.includes('Pendaftaran Berhasil'));
  assert.ok(html.includes('AL MUTHI CREATIVE'));
  assert.ok(html.includes('https://wa.me/628197642010'));
  assert.ok(html.includes('0819-764-2010'));
  assert.ok(html.includes('https://t.me/AMC_Bluebot'));
  assert.ok(html.includes('Bot Telegram:'));
  assert.ok(!html.includes('infoamc0'), 'tidak ada sisa channel lama');
  assert.ok(!html.includes('Channel Promo Telegram'));
  assert.ok(html.includes('https://snk.almuthi.id'));
  assert.ok(html.includes('info@amc.web.id'));
  assert.ok(html.includes('abaikan email ini'));
  assert.ok(!/<link\b[^>]*stylesheet/i.test(html), 'tanpa CSS eksternal');
});

test('header memakai logo PNG resmi AMC (HTTPS, ukuran & alt eksplisit)', () => {
  const { html } = buildWelcomeEmail({ email: 'a@b.co' });
  const imgs = html.match(/<img\b[^>]*>/gi) || [];
  assert.equal(imgs.length, 2, 'hanya animasi pembuka dan logo header');
  const [wave, logo] = imgs;
  assert.match(wave, /src="https:\/\/mail\.almuthi\.id\/assets\/amc-wave\.gif"/);
  assert.match(logo, /src="https:\/\/pay\.almuthi\.id\/assets\/icon-192\.png"/);
  assert.match(logo, /alt="Al Muthi Creative \(AMC\)"/);
  assert.match(logo, /width="44"/);
  assert.match(logo, /height="44"/);
  assert.match(logo, /style="display:block;width:44px;height:44px;border-radius:12px;border:0;outline:none;text-decoration:none;"/);
  assert.ok(!/>AMC<\/div>/.test(html), 'kotak teks AMC lama sudah diganti');
});

test('baris kode referral hanya tampil bila ada; metode Google terbaca', () => {
  const { html, text } = buildWelcomeEmail({ displayName: 'Sari', email: 'sari@gmail.com', method: 'google' });
  assert.ok(!html.includes('Kode Referral Digunakan'));
  assert.ok(!text.includes('Kode Referral'));
  assert.ok(html.includes('Akun Google'));
  assert.ok(text.includes('Akun Google'));
});

test('fallback sapaan: username lalu bagian lokal email', () => {
  assert.ok(buildWelcomeEmail({ username: '@budi_s', email: 'b@x.id' }).html.includes('Halo, budi_s!'));
  assert.ok(buildWelcomeEmail({ email: 'citra.ayu@x.id' }).html.includes('Halo, citra.ayu!'));
});

test('versi plain-text rapi: tanpa tag HTML/entity, memuat poin penting', () => {
  const { text } = buildWelcomeEmail({
    displayName: 'Rizky <b>Pratama</b>',
    email: 'rizky@gmail.com',
    method: 'password',
    referralCode: 'AMC10RZ',
  });
  assert.ok(text.startsWith('Halo, Rizky <b>Pratama</b>!'), 'plain-text menampilkan apa adanya (bukan HTML)');
  const withoutName = text.replace('Rizky <b>Pratama</b>', '');
  assert.ok(!/<[a-z/][^>]*>/i.test(withoutName), 'plain-text tidak memuat tag HTML dari template');
  assert.ok(!/&(amp|lt|gt|quot|#\d+);/.test(text), 'plain-text tidak memuat HTML entity');
  for (const needle of [
    'Email Terdaftar : rizky@gmail.com',
    'Metode Daftar   : Email & Password',
    'Kode Referral   : AMC10RZ',
    '10 teman aktif',
    'Mulai Belanja di AMC: https://order.almuthi.id',
    'https://wa.me/628197642010',
    '- Bot Telegram: https://t.me/AMC_Bluebot',
    'https://snk.almuthi.id',
  ]) {
    assert.ok(text.includes(needle), `plain-text memuat "${needle}"`);
  }
  assert.ok(!text.includes('infoamc0'), 'plain-text tanpa sisa channel lama');
  assert.ok(text.split('\n').every((line) => line.length <= 260), 'baris plain-text tidak kebablasan');
});

test('input dengan baris baru / karakter kontrol dirapikan', () => {
  const { text } = buildWelcomeEmail({ displayName: 'Ani\r\nBcc: x@y.z', email: 'ani@x.id' });
  assert.ok(text.startsWith('Halo, Ani Bcc: x@y.z!'));
});
