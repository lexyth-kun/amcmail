import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleReceiptRequest, sameSecret, validateReceiptPayload } from '../src/receipt.js';
import { buildReceiptEmail, formatRupiah, formatWib } from '../src/receipt-template.js';
import { createD1 } from './helpers/d1-sqlite.mjs';

const ENDPOINT = 'https://mail.amc.web.id/api/transactional/receipt';
const KEY = 'k'.repeat(48);
const T0 = Date.UTC(2026, 11, 21, 6, 5, 0);
const PAID_AT = Math.floor(T0 / 1000);

const amcPayload = (over = {}) => ({
  variant: 'amc',
  tx_id: 'AMCPAY-20261221-ABCD23',
  tx_type: 'ORDER',
  email: 'pelanggan@gmail.com',
  order_code: 'AMC-ORD-1',
  item: 'Gemini AI Pro · 3 Bulan',
  customer_name: 'Budi',
  amount: 35123,
  base_amount: 35000,
  unique_code: 123,
  fee_amount: 0,
  channel: 'QRIS_GOPAY',
  paid_at: PAID_AT,
  ...over,
});
const studioPayload = (over = {}) => ({
  variant: 'studio',
  tx_id: 'AMCPAY-20261221-STUD23',
  tx_type: 'STUDIO',
  email: 'klien@gmail.com',
  order_code: 'AM-21122026-KNS-7Q2X',
  item: 'Konsultasi Web & Bot (45 Menit)',
  customer_name: 'Klien',
  amount: 149077,
  base_amount: 149000,
  unique_code: 77,
  channel: 'QRIS_DANA',
  paid_at: PAID_AT,
  ...over,
});

function harness({ env = {}, results = [{ ok: true, provider: 'cloudflare' }] } = {}) {
  const db = createD1();
  const sent = [];
  let i = 0;
  const deps = {
    now: () => T0,
    getOutboundConfig: async () => ({ provider: 'auto' }),
    sendEmail: async (args) => {
      sent.push(args);
      return results[Math.min(i++, results.length - 1)];
    },
  };
  const fullEnv = { DB: db, AMC_RECEIPT_KEY: KEY, EMAIL: { send: async () => ({}) }, ...env };
  const call = (body, headers = {}) =>
    handleReceiptRequest(
      new Request(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-AMC-Internal-Key': KEY, ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
      fullEnv,
      deps
    );
  return { db, sent, call };
}

const rows = async (db) =>
  (await db.prepare("SELECT * FROM transactional_email_log WHERE kind='receipt'").all()).results;

test('render AMC: Sky-Blue, logo PNG, invoice, nominal, QRIS, WIB, riwayat & Telegram (HTML + text)', () => {
  const { subject, html, text } = buildReceiptEmail(amcPayload());
  assert.match(subject, /AMCPAY-20261221-ABCD23/);
  for (const s of [
    '#38BDF8',
    'https://pay.almuthi.id/assets/icon-192.png',
    'AMCPAY-20261221-ABCD23',
    'Gemini AI Pro · 3 Bulan',
    'Rp35.123',
    'QRIS (GoPay Merchant)',
    '21 Des 2026, 13.05 WIB',
    'https://order.almuthi.id',
    'https://t.me/AMC_Bluebot',
    'Pembayaran Lunas',
  ])
    assert.ok(html.includes(s), 'html berisi ' + s);
  for (const s of ['AMCPAY-20261221-ABCD23', 'Rp35.123', 'QRIS (GoPay Merchant)', '13.05 WIB', 'https://order.almuthi.id', 'https://t.me/AMC_Bluebot'])
    assert.ok(text.includes(s), 'text berisi ' + s);
  assert.doesNotMatch(text, /<|&amp;/);
  assert.doesNotMatch(html, /#D4AF37|#0B0D12/i);
});

test('render AMC deposit menampilkan saldo masuk', () => {
  const { html, text } = buildReceiptEmail(amcPayload({ tx_type: 'DEPOSIT', item: 'Isi saldo AMC', credit_amount: 100045, amount: 100045, base_amount: 100000, unique_code: 45 }));
  assert.ok(html.includes('Saldo Masuk'));
  assert.ok(text.includes('Saldo Masuk') && text.includes('Rp100.045'));
});

test('render Studio: Noir + Gold tanpa biru AMC, kode AM-, LUNAS, link /jasa (HTML + text)', () => {
  const { subject, html, text } = buildReceiptEmail(studioPayload());
  assert.match(subject, /AM-21122026-KNS-7Q2X/);
  for (const s of ['#0B0D12', '#D4AF37', 'AM-21122026-KNS-7Q2X', 'Konsultasi Web &amp; Bot (45 Menit)', 'Rp149.077', 'LUNAS', 'https://adrianmuthi.my.id/jasa', 'DANA Bisnis'])
    assert.ok(html.includes(s), 'html berisi ' + s);
  for (const forbidden of [/#0EA5E9/i, /#0284C7/i, /#38BDF8/i, /#0369A1/i, /#F0F9FF/i, /#E0F2FE/i, /amc\.web\.id\/assets/, /AMC_Bluebot/])
    assert.doesNotMatch(html, forbidden);
  for (const s of ['AM-21122026-KNS-7Q2X', 'Konsultasi Web & Bot (45 Menit)', 'Rp149.077', 'LUNAS', 'https://adrianmuthi.my.id/jasa'])
    assert.ok(text.includes(s), 'text berisi ' + s);
});

test('template meng-escape input berbahaya', () => {
  const { html } = buildReceiptEmail(amcPayload({ item: '<img src=x onerror=alert(1)>', customer_name: '"><script>x</script>' }));
  assert.doesNotMatch(html, /<script>|<img src=x/);
  assert.ok(html.includes('&lt;img src=x'));
});

test('formatRupiah & formatWib', () => {
  assert.equal(formatRupiah(1500000), 'Rp1.500.000');
  assert.equal(formatWib(Date.UTC(2026, 11, 31, 17, 30) / 1000), '1 Jan 2027, 00.30 WIB');
  assert.equal(formatWib(0), '-');
});

test('validasi isolasi kanal: studio wajib STUDIO+QRIS_DANA, amc tidak boleh QRIS_DANA', () => {
  assert.equal(validateReceiptPayload(studioPayload()).ok, true);
  assert.equal(validateReceiptPayload(studioPayload({ channel: 'QRIS_GOPAY' })).ok, false);
  assert.equal(validateReceiptPayload(studioPayload({ tx_type: 'ORDER' })).ok, false);
  assert.equal(validateReceiptPayload(amcPayload({ channel: 'QRIS_DANA' })).ok, false);
  assert.equal(validateReceiptPayload(amcPayload({ tx_type: 'STUDIO' })).ok, false);
  assert.equal(validateReceiptPayload(amcPayload({ email: 'bukan-email' })).ok, false);
  assert.equal(validateReceiptPayload(amcPayload({ tx_id: 'X' })).ok, false);
  assert.equal(validateReceiptPayload(amcPayload({ amount: -1 })).ok, false);
});

test('sameSecret waktu-konstan', async () => {
  assert.equal(await sameSecret('abc', 'abc'), true);
  assert.equal(await sameSecret('abc', 'abd'), false);
});

test('secret belum dipasang -> 503 tanpa crash dan tanpa kirim', async () => {
  const { call, sent } = harness({ env: { AMC_RECEIPT_KEY: '' } });
  const res = await call(amcPayload());
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, 'RECEIPT_KEY_MISSING');
  assert.equal(sent.length, 0);
});

test('kunci salah -> 401; request browser (Origin) -> 403; GET -> 405', async () => {
  const { call, sent } = harness();
  assert.equal((await call(amcPayload(), { 'X-AMC-Internal-Key': 'salah' })).status, 401);
  assert.equal((await call(amcPayload(), { Origin: 'https://order.amc.web.id' })).status, 403);
  const { db } = harness();
  const get = await handleReceiptRequest(new Request(ENDPOINT, { method: 'GET' }), { DB: db, AMC_RECEIPT_KEY: KEY });
  assert.equal(get.status, 405);
  assert.equal(sent.length, 0);
});

test('payload rusak -> 400', async () => {
  const { call } = harness();
  assert.equal((await call('{bukan json')).status, 400);
  assert.equal((await call(amcPayload({ variant: 'promo' }))).status, 400);
});

test('idempotensi receipt:<tx_id>: 1 transaksi hanya 1 struk, walau dipanggil paralel', async () => {
  const { call, sent, db } = harness();
  const responses = await Promise.all([call(amcPayload()), call(amcPayload()), call(amcPayload())]);
  const bodies = await Promise.all(responses.map((r) => r.json()));
  assert.equal(sent.length, 1);
  assert.equal(bodies.filter((b) => b.sent).length, 1);
  assert.equal(bodies.filter((b) => b.alreadySent).length, 2);
  const again = await (await call(amcPayload())).json();
  assert.equal(again.alreadySent, true);
  const log = await rows(db);
  assert.equal(log.length, 1);
  assert.equal(log[0].uid, 'AMCPAY-20261221-ABCD23');
  assert.equal(log[0].status, 'sent');
  // Pengirim & isi.
  const p = sent[0].requestPayload;
  assert.equal(p.fromAddress, 'info@amc.web.id');
  assert.equal(p.fromName, 'Al Muthi Creative');
  assert.deepEqual(p.to, ['pelanggan@gmail.com']);
  assert.equal(p.provider, 'cloudflare');
  assert.ok(p.htmlBody.includes('AMCPAY-20261221-ABCD23') && p.textBody.includes('Rp35.123'));
});

test('studio memakai nama pengirim studio dan template Noir + Gold', async () => {
  const { call, sent } = harness();
  const res = await call(studioPayload());
  assert.equal(res.status, 200);
  assert.equal(sent[0].requestPayload.fromName, 'Adrian Muthi Studio');
  assert.ok(sent[0].requestPayload.htmlBody.includes('#D4AF37'));
});

test('Cloudflare gagal -> fallback provider outbound, tetap 1 struk', async () => {
  const { call, sent, db } = harness({
    results: [
      { ok: false, code: 'E_RECIPIENT_PLAN_RESTRICTED', error: 'plan', provider: 'cloudflare' },
      { ok: true, provider: 'resend' },
    ],
  });
  const body = await (await call(amcPayload())).json();
  assert.equal(body.sent, true);
  assert.equal(body.provider, 'resend');
  assert.deepEqual(sent.map((s) => s.requestPayload.provider), ['cloudflare', '']);
  assert.equal((await rows(db))[0].provider, 'resend');
});

test('tanpa binding EMAIL langsung memakai provider outbound', async () => {
  const { call, sent } = harness({ env: { EMAIL: undefined }, results: [{ ok: true, provider: 'resend' }] });
  assert.equal((await call(amcPayload())).status, 200);
  assert.deepEqual(sent.map((s) => s.requestPayload.provider), ['']);
});

test('gagal kirim -> 502 retryable, retry berikutnya boleh dan akhirnya terkirim 1x', async () => {
  const { call, sent, db } = harness({
    results: [
      { ok: false, code: 'X', error: 'down' },
      { ok: false, code: 'X', error: 'down' },
      { ok: true, provider: 'cloudflare' },
    ],
  });
  const first = await call(amcPayload());
  assert.equal(first.status, 502);
  assert.equal((await first.json()).retryable, true);
  assert.equal((await rows(db))[0].status, 'failed');
  const second = await (await call(amcPayload())).json();
  assert.equal(second.sent, true);
  assert.equal((await rows(db))[0].status, 'sent');
  assert.equal(sent.length, 3);
});

test('pengirim melempar exception -> dicatat gagal, tidak crash', async () => {
  const { db } = harness();
  const res = await handleReceiptRequest(
    new Request(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-AMC-Internal-Key': KEY },
      body: JSON.stringify(amcPayload()),
    }),
    { DB: db, AMC_RECEIPT_KEY: KEY },
    { now: () => T0, getOutboundConfig: async () => { throw new Error('db'); }, sendEmail: async () => { throw new Error('boom'); } }
  );
  assert.equal(res.status, 502);
  assert.equal((await rows(db))[0].status, 'failed');
});
