import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildResetEmail, handleResetRequest, safeResetLink } from '../src/reset.js';
import { buildReceiptEmail } from '../src/receipt-template.js';
import { createD1 } from './helpers/d1-sqlite.mjs';

const KEY = 'k'.repeat(48);
const LINK = 'https://amcreative-283ad.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=RAHASIA123&apiKey=x';
const T0 = Date.UTC(2026, 11, 24, 3, 0, 0);

function harness({ env = {}, result = { ok: true, provider: 'resend' } } = {}) {
  const db = createD1();
  const sent = [];
  const call = (over = {}, headers = {}) =>
    handleResetRequest(
      new Request('https://mail.amc.web.id/api/transactional/reset', {
        method: 'POST',
        headers: { 'X-AMC-Internal-Key': KEY, ...headers },
        body: JSON.stringify({ id: crypto.randomUUID(), email: 'budi@gmail.com', link: LINK, ...over }),
      }),
      { DB: db, AMC_RECEIPT_KEY: KEY, ...env },
      { now: () => T0, getOutboundConfig: async () => ({ provider: 'auto' }), sendEmail: async (a) => (sent.push(a), result) }
    );
  return { db, sent, call };
}

test('email reset HTML dari info@amc.web.id dengan animasi dan tautan', async () => {
  const { db, sent, call } = harness();
  assert.equal((await call()).status, 200);
  const mail = sent[0].requestPayload;
  assert.equal(mail.fromAddress, 'info@amc.web.id');
  assert.deepEqual(mail.to, ['budi@gmail.com']);
  assert.ok(mail.htmlBody.includes('amc-wave.gif') && mail.htmlBody.includes('oobCode=RAHASIA123&amp;'));
  assert.ok(mail.textBody.includes('oobCode=RAHASIA123'));
  const log = await db.prepare('SELECT * FROM transactional_email_log').first();
  assert.equal(log.status, 'sent');
  assert.ok(!JSON.stringify(log).includes('RAHASIA123'), 'tautan tidak disimpan');
});

test('hanya tautan reset Firebase milik AMC yang diterima', async () => {
  for (const bad of [
    'https://evil.example/__/auth/action?mode=resetPassword&oobCode=a',
    'https://amcreative-283ad.firebaseapp.com.evil.example/__/auth/action?mode=resetPassword&oobCode=a',
    'http://amcreative-283ad.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=a',
    'https://amcreative-283ad.firebaseapp.com/__/auth/action?mode=signIn&oobCode=a',
    'javascript:alert(1)', '', null,
  ]) assert.equal(safeResetLink(bad), '');
  const { sent, call } = harness();
  assert.equal((await call({ link: 'https://evil.example/' })).status, 400);
  assert.equal(sent.length, 0);
});

test('menolak browser, kunci salah, dan kiriman di atas batas harian', async () => {
  const { sent, call } = harness({ env: { RESET_DAILY_CAP: '1' } });
  assert.equal((await call({}, { Origin: 'https://order.amc.web.id' })).status, 403);
  assert.equal((await call({}, { 'X-AMC-Internal-Key': 'salah' })).status, 401);
  assert.equal((await call()).status, 200);
  assert.equal((await call()).status, 429);
  assert.equal(sent.length, 1);
});

test('struk AMC memakai animasi, kwitansi Studio tidak', () => {
  const base = { tx_id: 'AMCPAY-20261224-ABCDEF', email: 'a@b.co', amount: 35000, paid_at: 1798000000, item: 'Netflix' };
  assert.ok(buildReceiptEmail({ ...base, variant: 'amc', tx_type: 'ORDER', channel: 'QRIS_GOPAY' }).html.includes('amc-wave.gif'));
  assert.ok(!buildReceiptEmail({ ...base, variant: 'studio', tx_type: 'STUDIO', channel: 'QRIS_DANA' }).html.includes('amc-wave.gif'));
  assert.ok(buildResetEmail(LINK).subject);
});
