import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getOutboundSettings } from '../src/db.js';
import { sendOutboundEmail } from '../src/email-sender.js';
import { FirebaseAuthError, resetJwksCache, verifyFirebaseIdToken } from '../src/firebase-auth.js';
import {
  MAX_SEND_ATTEMPTS,
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_MS,
  claimSendSlot,
  ensureTransactionalTables,
  handleWelcomeRequest,
  parseFromHeader,
  purgeTransactionalRateLimits,
  sanitizeDisplayName,
  sanitizeReferralCode,
  sanitizeUsername,
} from '../src/transactional.js';
import { createD1 } from './helpers/d1-sqlite.mjs';
import { basePayload, createKeyPair, makeJwksFetch, signToken } from './helpers/jwt.mjs';

const ENDPOINT = 'https://mail.amc.web.id/api/transactional/welcome';
const ORIGIN = 'https://order.amc.web.id';
const T0 = Date.UTC(2026, 11, 21, 4, 0, 0);

let ipCounter = 0;
function freshIp() {
  ipCounter += 1;
  return `203.0.113.${ipCounter % 250}.${ipCounter}`;
}

function makeRequest({ method = 'POST', origin = ORIGIN, token = 'tok', body, ip, url = ENDPOINT } = {}) {
  const headers = { 'CF-Connecting-IP': ip || freshIp() };
  if (origin) headers.Origin = origin;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return new Request(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
}

function identity(overrides = {}) {
  return {
    uid: 'uid_A',
    email: 'pelanggan@gmail.com',
    name: '',
    signInProvider: 'password',
    emailVerified: false,
    authTime: Math.floor(T0 / 1000) - 10,
    ...overrides,
  };
}

function harness({ verified = identity(), sendResults = [{ ok: true, provider: 'brevo', messageId: 'm1' }], now = () => T0, env = {} } = {}) {
  const db = createD1();
  const sent = [];
  let i = 0;
  const deps = {
    now,
    verifyToken: async (token) => {
      if (token === 'bad') throw new FirebaseAuthError('TOKEN_BAD_SIGNATURE', 'x');
      return typeof verified === 'function' ? verified(token) : verified;
    },
    getOutboundConfig: async () => ({ provider: 'auto', defaultFromName: 'Al Muthi Creative' }),
    sendEmail: async (args) => {
      sent.push(args);
      const r = sendResults[Math.min(i, sendResults.length - 1)];
      i += 1;
      return r;
    },
  };
  const fullEnv = { DB: db, ...env };
  const call = (reqOpts) => handleWelcomeRequest(makeRequest(reqOpts), fullEnv, deps);
  return { db, sent, call, env: fullEnv, deps };
}

async function logRows(db) {
  return (await db.prepare('SELECT * FROM transactional_email_log ORDER BY created_at').all()).results;
}

/* ---------------- Migrasi ---------------- */

test('migrasi 0008 valid, additive, dan selaras dengan ensureTransactionalTables', async () => {
  const sql = readFileSync(new URL('../migrations/0008_transactional_email_log.sql', import.meta.url), 'utf8');
  assert.ok(!/\b(DROP|ALTER|DELETE|UPDATE)\b/i.test(sql.replace(/--.*$/gm, '')), 'migrasi hanya CREATE');
  const db = createD1();
  db.raw.exec(sql);
  db.raw.exec(sql); // idempoten
  await ensureTransactionalTables(db); // tidak bentrok dengan tabel hasil migrasi
  const cols = db.raw.prepare('PRAGMA table_info(transactional_email_log)').all().map((c) => c.name);
  for (const c of ['id', 'kind', 'uid', 'email', 'provider', 'status', 'error_message', 'created_at', 'sent_at']) {
    assert.ok(cols.includes(c), `kolom ${c} ada`);
  }
  const idx = db.raw.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='transactional_email_log'").all().map((r) => r.name);
  assert.ok(idx.includes('idx_transactional_email_log_created_at'));
  assert.ok(idx.includes('idx_transactional_email_log_email_kind'));
  db.raw.exec("INSERT INTO transactional_email_log (id, kind, uid, email, status, created_at) VALUES ('1','welcome','u','e@x.id','sent',1)");
  assert.throws(() => db.raw.exec("INSERT INTO transactional_email_log (id, kind, uid, email, status, created_at) VALUES ('2','welcome','u','e@x.id','sent',1)"), /UNIQUE/);
  assert.throws(() => db.raw.exec("INSERT INTO transactional_email_log (id, kind, uid, email, status, created_at) VALUES ('3','welcome','u2','e@x.id','queued',1)"), /CHECK/);
});

/* ---------------- Idempotensi ---------------- */

test('kirim pertama sukses, panggilan berikutnya alreadySent (1x seumur hidup per uid)', async () => {
  const h = harness();
  const r1 = await h.call({ body: { username: 'pelanggan01' } });
  assert.equal(r1.status, 200);
  assert.deepEqual(await r1.json(), { ok: true, sent: true, provider: 'brevo' });

  const r2 = await h.call({});
  assert.equal(r2.status, 200);
  assert.deepEqual(await r2.json(), { ok: true, alreadySent: true });
  assert.equal(h.sent.length, 1, 'provider hanya dipanggil sekali');

  const [row] = await logRows(h.db);
  assert.equal(row.status, 'sent');
  assert.equal(row.provider, 'brevo');
  assert.equal(row.kind, 'welcome');
  assert.equal(row.uid, 'uid_A');
  assert.equal(row.sent_at, T0);
});

test('permintaan paralel untuk uid yang sama hanya mengirim 1 email', async () => {
  const h = harness();
  const results = await Promise.all([h.call({}), h.call({}), h.call({})]);
  const bodies = await Promise.all(results.map((r) => r.json()));
  assert.equal(h.sent.length, 1);
  assert.equal(bodies.filter((b) => b.sent).length, 1);
  assert.equal(bodies.filter((b) => b.alreadySent).length, 2);
});

test('status sending yang masih baru -> alreadySent; yang basi boleh diambil ulang', async () => {
  const db = createD1();
  await ensureTransactionalTables(db);
  const a = await claimSendSlot(db, { kind: 'welcome', uid: 'u1', email: 'e@x.id', nowMs: T0 });
  assert.equal(a.claimed, true);
  const b = await claimSendSlot(db, { kind: 'welcome', uid: 'u1', email: 'e@x.id', nowMs: T0 + 60_000 });
  assert.deepEqual(b, { claimed: false, reason: 'already' });
  const c = await claimSendSlot(db, { kind: 'welcome', uid: 'u1', email: 'e@x.id', nowMs: T0 + 11 * 60_000 });
  assert.equal(c.claimed, true);
  assert.equal(c.attempts, 2);
});

test('gagal -> retry terbatas sampai MAX_SEND_ATTEMPTS, lalu ditolak', async () => {
  const fail = { ok: false, provider: 'brevo', status: 401, code: 'unauthorized', error: 'API Key Brevo tidak valid (rahasia-internal)' };
  const h = harness({ sendResults: [fail] });
  for (let attempt = 1; attempt <= MAX_SEND_ATTEMPTS; attempt += 1) {
    const r = await h.call({});
    assert.equal(r.status, 502);
    const body = await r.json();
    assert.equal(body.code, 'SEND_FAILED');
    assert.equal(body.retryable, attempt < MAX_SEND_ATTEMPTS);
    assert.ok(!JSON.stringify(body).includes('rahasia-internal'), 'detail error provider tidak bocor ke client');
  }
  const r4 = await h.call({});
  assert.equal(r4.status, 409);
  assert.equal((await r4.json()).code, 'RETRY_LIMIT_REACHED');
  assert.equal(h.sent.length, MAX_SEND_ATTEMPTS);
  const [row] = await logRows(h.db);
  assert.equal(row.status, 'failed');
  assert.equal(row.attempts, MAX_SEND_ATTEMPTS);
  assert.match(row.error_message, /^unauthorized: /);
});

test('gagal sekali lalu retry sukses', async () => {
  const h = harness({ sendResults: [{ ok: false, code: 'X', error: 'down' }, { ok: true, provider: 'cloudflare' }] });
  assert.equal((await h.call({})).status, 502);
  const r = await h.call({});
  assert.deepEqual(await r.json(), { ok: true, sent: true, provider: 'cloudflare' });
  const [row] = await logRows(h.db);
  assert.equal(row.status, 'sent');
  assert.equal(row.attempts, 2);
  assert.equal(row.error_message, null);
});

test('provider belum dikonfigurasi -> 503 bersih + log failed', async () => {
  const h = harness({ sendResults: [{ ok: false, provider: 'none', code: 'NO_PROVIDER_CONFIGURED', error: 'Belum ada layanan...' }] });
  const r = await h.call({});
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { ok: false, error: 'Layanan pengiriman email belum dikonfigurasi.', code: 'NO_PROVIDER_CONFIGURED' });
  const [row] = await logRows(h.db);
  assert.equal(row.status, 'failed');
  assert.equal(row.provider, null);
});

test('email yang sama dengan uid berbeda tidak dikirimi ulang', async () => {
  let current = identity({ uid: 'uid_A' });
  const h = harness({ verified: () => current });
  assert.equal((await (await h.call({})).json()).sent, true);
  current = identity({ uid: 'uid_B' });
  assert.deepEqual(await (await h.call({})).json(), { ok: true, alreadySent: true });
  assert.equal(h.sent.length, 1);
});

/* ---------------- Anti spam relay ---------------- */

test('alamat tujuan & pengirim tidak bisa dikendalikan dari body request', async () => {
  const h = harness({ verified: identity({ email: 'pemilik.token@gmail.com', name: 'Dewi Lestari' }) });
  await h.call({
    body: {
      email: 'korban@contoh.com',
      to: ['korban@contoh.com'],
      from: 'ceo@bank.com',
      displayName: 'Hadiah klik www.phish.com',
      username: 'dewi',
      referralCode: 'amc77',
    },
  });
  assert.equal(h.sent.length, 1);
  const p = h.sent[0].requestPayload;
  assert.deepEqual(p.to, ['pemilik.token@gmail.com']);
  assert.equal(p.fromAddress, 'info@amc.web.id');
  assert.equal(p.fromName, 'Al Muthi Creative');
  assert.equal(p.replyTo, 'info@amc.web.id');
  assert.equal(p.subject, 'Selamat Datang di Al Muthi Creative (AMC) — Akun Anda Siap Digunakan');
  assert.ok(p.htmlBody.includes('Halo, Dewi Lestari!'), 'nama dari token diprioritaskan');
  assert.ok(!p.htmlBody.includes('korban@contoh.com'));
  assert.ok(!p.htmlBody.includes('phish'));
  assert.ok(p.htmlBody.includes('AMC77'));
  assert.ok(p.htmlBody.includes('Email &amp; Password'));
});

test('nama dari body berpola URL dibuang, fallback ke username', async () => {
  const h = harness();
  await h.call({ body: { displayName: 'Promo http://evil.id', username: 'ani_s' } });
  assert.ok(h.sent[0].requestPayload.htmlBody.includes('Halo, ani_s!'));
});

test('login Google tampil sebagai "Akun Google"', async () => {
  const h = harness({ verified: identity({ signInProvider: 'google.com', name: 'Budi Santoso' }) });
  await h.call({});
  assert.ok(h.sent[0].requestPayload.htmlBody.includes('Akun Google'));
});

test('WELCOME_FROM_EMAIL env dipakai bila diset', async () => {
  const h = harness({ env: { WELCOME_FROM_EMAIL: 'AMC Official <halo@amc.web.id>' } });
  await h.call({});
  assert.equal(h.sent[0].requestPayload.fromAddress, 'halo@amc.web.id');
  assert.equal(h.sent[0].requestPayload.fromName, 'AMC Official');
  assert.equal(h.sent[0].requestPayload.replyTo, 'info@amc.web.id');
});

/* ---------------- Auth ---------------- */

test('tanpa token -> 401; token invalid -> 401; tidak ada email terkirim', async () => {
  const h = harness();
  const r1 = await h.call({ token: '' });
  assert.equal(r1.status, 401);
  assert.equal((await r1.json()).code, 'TOKEN_MISSING');
  const r2 = await h.call({ token: 'bad' });
  assert.equal(r2.status, 401);
  assert.equal((await r2.json()).code, 'TOKEN_BAD_SIGNATURE');
  assert.equal(h.sent.length, 0);
  assert.equal((await logRows(h.db)).length, 0);
});

test('sesi lama (auth_time > 1 jam) dilewati tanpa kirim', async () => {
  const h = harness({ verified: identity({ authTime: Math.floor(T0 / 1000) - 7200 }) });
  const r = await h.call({});
  assert.deepEqual(await r.json(), { ok: true, sent: false, skipped: 'SESSION_NOT_FRESH' });
  assert.equal(h.sent.length, 0);
});

/* ---------------- CORS ---------------- */

test('CORS: preflight origin resmi 204, origin asing 403', async () => {
  const h = harness();
  for (const origin of ['https://order.amc.web.id', 'https://amc.web.id']) {
    const r = await h.call({ method: 'OPTIONS', origin, token: '' });
    assert.equal(r.status, 204);
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), origin);
    assert.match(r.headers.get('Access-Control-Allow-Methods'), /POST/);
    assert.match(r.headers.get('Access-Control-Allow-Headers'), /Authorization/);
    assert.equal(r.headers.get('Vary'), 'Origin');
  }
  const bad = await h.call({ method: 'OPTIONS', origin: 'https://evil.example', token: '' });
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get('Access-Control-Allow-Origin'), null);
  const badPost = await h.call({ origin: 'https://order.amc.web.id.evil.example' });
  assert.equal(badPost.status, 403);
  assert.equal(h.sent.length, 0);
});

test('CORS: localhost hanya diizinkan saat Worker berjalan lokal', async () => {
  const h = harness();
  const prod = await h.call({ method: 'OPTIONS', origin: 'http://localhost:5173', token: '' });
  assert.equal(prod.status, 403);
  const local = await h.call({ method: 'OPTIONS', origin: 'http://localhost:5173', token: '', url: 'http://127.0.0.1:8787/api/transactional/welcome' });
  assert.equal(local.status, 204);
  assert.equal(local.headers.get('Access-Control-Allow-Origin'), 'http://localhost:5173');
});

test('POST sukses menyertakan header CORS origin resmi', async () => {
  const h = harness();
  const r = await h.call({});
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), ORIGIN);
});

test('metode selain POST/OPTIONS -> 405', async () => {
  const h = harness();
  const r = await h.call({ method: 'GET', token: '' });
  assert.equal(r.status, 405);
});

/* ---------------- Rate limit ---------------- */

test(`rate limit per IP: maks ${RATE_LIMIT_MAX} request / 10 menit`, async () => {
  let now = T0;
  const h = harness({ now: () => now });
  const ip = '198.51.100.7';
  for (let i = 0; i < RATE_LIMIT_MAX; i += 1) {
    const r = await h.call({ ip, token: '' });
    assert.equal(r.status, 401, `request ${i + 1} lolos rate limit`);
  }
  const blocked = await h.call({ ip, token: '' });
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).code, 'RATE_LIMITED');
  assert.ok(Number(blocked.headers.get('Retry-After')) > 0);
  const otherIp = await h.call({ ip: '198.51.100.8', token: '' });
  assert.equal(otherIp.status, 401, 'IP lain tidak terdampak');
  now = T0 + RATE_LIMIT_WINDOW_MS + 1;
  const afterWindow = await h.call({ ip, token: '' });
  assert.equal(afterWindow.status, 401, 'window baru, boleh lagi');
  const rawIps = (await h.db.prepare('SELECT bucket FROM transactional_rate_limit').all()).results.map((r) => r.bucket);
  assert.ok(rawIps.every((b) => !b.includes('198.51.100')), 'IP mentah tidak disimpan');
  now = T0 + 2 * 24 * 60 * 60 * 1000;
  assert.equal(await purgeTransactionalRateLimits(h.db, now), 2);
});

test('rem global per jam menahan uid baru tapi tidak memblokir retry uid lama', async () => {
  let n = 0;
  const h = harness({ verified: () => identity({ uid: `uid_${++n}`, email: `u${n}@gmail.com` }), env: { WELCOME_HOURLY_CAP: '2' } });
  assert.equal((await h.call({})).status, 200);
  assert.equal((await h.call({})).status, 200);
  const r = await h.call({});
  assert.equal(r.status, 429);
  assert.equal((await r.json()).code, 'GLOBAL_LIMIT');
});

/* ---------------- Sanitasi ---------------- */

test('sanitizer input kosmetik', () => {
  assert.equal(sanitizeDisplayName('  Siti   Nur\'aini  '), "Siti Nur'aini");
  assert.equal(sanitizeDisplayName('Cek bit.ly'), '');
  assert.equal(sanitizeDisplayName('<b>Andi</b>'), 'bAndib');
  assert.equal(sanitizeUsername('@Rizky.P'), 'rizky.p');
  assert.equal(sanitizeUsername('evil.com'), '');
  assert.equal(sanitizeReferralCode('amc-77'), 'AMC-77');
  assert.equal(sanitizeReferralCode('<x>'), '');
  assert.deepEqual(parseFromHeader('Al Muthi Creative <info@amc.web.id>'), { name: 'Al Muthi Creative', address: 'info@amc.web.id' });
  assert.deepEqual(parseFromHeader('info@amc.web.id'), { name: '', address: 'info@amc.web.id' });
  assert.equal(parseFromHeader('bukan email'), null);
});

/* ---------------- Integrasi end-to-end (token RS256 asli + email-sender.js asli) ---------------- */

test('E2E: token RS256 terverifikasi -> sendOutboundEmail -> binding Cloudflare EMAIL', async () => {
  resetJwksCache();
  const key = await createKeyPair('kid-e2e');
  const fetchImpl = makeJwksFetch([key.jwk]);
  const nowSec = Math.floor(T0 / 1000);
  const token = await signToken(
    key,
    basePayload(nowSec, { sub: 'uid_e2e', email: 'Sari.Wulandari@Gmail.com', name: 'Sari Wulandari', firebase: { sign_in_provider: 'google.com' } })
  );

  const db = createD1();
  db.raw.exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT, updated_at INTEGER)");
  const delivered = [];
  const env = { DB: db, EMAIL: { send: async (msg) => { delivered.push(msg); return { messageId: 'cf-msg-1' }; } } };
  const deps = {
    now: () => T0,
    verifyToken: (t) => verifyFirebaseIdToken(t, { fetchImpl, now: T0 }),
    getOutboundConfig: getOutboundSettings,
    sendEmail: sendOutboundEmail,
  };

  const res = await handleWelcomeRequest(makeRequest({ token, body: { referralCode: 'AMCREF1' } }), env, deps);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, sent: true, provider: 'cloudflare' });
  assert.equal(delivered.length, 1);
  const msg = delivered[0];
  assert.deepEqual(msg.from, { email: 'info@amc.web.id', name: 'Al Muthi Creative' });
  assert.equal(msg.to, 'sari.wulandari@gmail.com');
  assert.equal(msg.replyTo, 'info@amc.web.id');
  assert.ok(msg.html.includes('Halo, Sari Wulandari!'));
  assert.ok(msg.html.includes('Akun Google'));
  assert.ok(msg.html.includes('AMCREF1'));
  assert.ok(msg.text.includes('Kode Referral   : AMCREF1'));

  const again = await handleWelcomeRequest(makeRequest({ token }), env, deps);
  assert.deepEqual(await again.json(), { ok: true, alreadySent: true });
  assert.equal(delivered.length, 1);
});
