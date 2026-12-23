import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { buildOtpEmail, handleOtpRequest } from '../src/otp.js';
import { createD1 } from './helpers/d1-sqlite.mjs';

const KEY = 'k'.repeat(48);
const T0 = Date.UTC(2026, 11, 23, 8, 0, 0);
const payload = (over = {}) => ({ id: crypto.randomUUID(), email: 'budi@gmail.com', code: '048213', ...over });

function harness({ env = {}, result = { ok: true, provider: 'resend' } } = {}) {
  const db = createD1();
  const sent = [];
  const call = (body, headers = {}) =>
    handleOtpRequest(
      new Request('https://mail.amc.web.id/api/transactional/otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-AMC-Internal-Key': KEY, ...headers },
        body: JSON.stringify(body),
      }),
      { DB: db, AMC_RECEIPT_KEY: KEY, ...env },
      { now: () => T0, getOutboundConfig: async () => ({ provider: 'auto' }), sendEmail: async (a) => (sent.push(a), result) }
    );
  return { db, sent, call };
}

test('email OTP memuat kode, masa berlaku, dan GIF yang benar-benar ada', () => {
  const { subject, html, text } = buildOtpEmail('048213');
  for (const s of [subject, html, text]) assert.ok(s.includes('048213'));
  assert.ok(html.includes('10 menit') && text.includes('10 menit'));
  const src = html.match(/src="https:\/\/mail\.amc\.web\.id(\/assets\/[^"]+)"/);
  assert.ok(existsSync(new URL('../public' + src[1], import.meta.url)));
});

test('mengirim dari info@amc.web.id dan tidak menyimpan kode', async () => {
  const { db, sent, call } = harness();
  assert.equal((await call(payload())).status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].requestPayload.fromAddress, 'info@amc.web.id');
  assert.deepEqual(sent[0].requestPayload.to, ['budi@gmail.com']);
  const rows = (await db.prepare('SELECT * FROM transactional_email_log').all()).results;
  assert.equal(rows[0].status, 'sent');
  assert.ok(!JSON.stringify(rows).includes('048213'));
});

test('menolak browser, kunci salah, dan payload aneh', async () => {
  const { sent, call } = harness();
  assert.equal((await call(payload(), { Origin: 'https://order.amc.web.id' })).status, 403);
  assert.equal((await call(payload(), { 'X-AMC-Internal-Key': 'x' })).status, 401);
  for (const bad of [{ code: '<b>1' }, { code: '12345' }, { email: 'bukan-email' }, { id: 'x' }])
    assert.equal((await call(payload(bad))).status, 400);
  assert.equal(sent.length, 0);
});

test('batas harian dan kegagalan provider', async () => {
  const capped = harness({ env: { OTP_DAILY_CAP: '2' } });
  assert.deepEqual([(await capped.call(payload())).status, (await capped.call(payload())).status, (await capped.call(payload())).status], [200, 200, 429]);
  assert.equal((await harness({ result: { ok: false, code: 'X', error: 'gagal' } }).call(payload())).status, 502);
});
