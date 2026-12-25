import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { createUserMailbox, ensureSubscriptionSchema, FREE_TIER_DOMAINS } from '../src/db.js';
import { createD1 } from './helpers/d1-sqlite.mjs';

const FREE = ['bluebot.biz.id', 'zizi.web.id', 'simanis.biz.id', 'amcreative.web.id', 'zaelzo.biz.id'];

async function setup() {
  const db = createD1();
  const migration = (name) => db.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
  await migration('0001_init.sql');
  await ensureSubscriptionSchema(db);
  // Kondisi live sebelum perubahan: kedua domain masih berstatus gratis.
  await db.exec(`INSERT OR IGNORE INTO domains (domain, status, created_at, updated_at) VALUES ('almuthi.web.id', 'active', 0, 0);
    UPDATE domains SET tier = 'free' WHERE domain IN ('amc.web.id', 'almuthi.web.id');`);
  await migration('0009_free_domains.sql');
  const now = Date.now();
  const addUser = async (id, plan) => {
    await db
      .prepare(
        `INSERT INTO public_users (id, username, password_hash, created_at, updated_at, last_login_at, plan, plan_expires_at)
         VALUES (?, ?, 'x', ?, ?, ?, ?, ?)`
      )
      .bind(id, id, now, now, now, plan, plan === 'free' ? null : now + 86400000)
      .run();
    return db.prepare('SELECT * FROM public_users WHERE id = ?').bind(id).first();
  };
  return { db, free: await addUser('gratis', 'free'), premium: await addUser('berbayar', 'premium') };
}

test('daftar domain gratis tepat lima dan tanpa amc.web.id', () => {
  assert.deepEqual([...FREE_TIER_DOMAINS].sort(), [...FREE].sort());
});

test('akun Gratis bisa membuat email di kelima domain gratis', async () => {
  const { db, free } = await setup();
  for (const domain of FREE) {
    const res = await createUserMailbox(db, free, { username: 'budi', domain });
    assert.equal(res.ok, true, `${domain}: ${res.error}`);
  }
});

test('akun Gratis ditolak di amc.web.id dan almuthi.web.id, termasuk lewat alamat lengkap', async () => {
  const { db, free } = await setup();
  for (const input of [
    { username: 'budi', domain: 'amc.web.id' },
    { username: 'budi@amc.web.id', domain: 'zizi.web.id' },
    { username: 'budi', domain: 'AMC.web.id' },
    { username: 'budi', domain: 'almuthi.web.id' },
  ]) {
    const res = await createUserMailbox(db, free, input);
    assert.equal(res.status, 403, JSON.stringify(input));
    assert.equal(res.code, 'DOMAIN_REQUIRES_PREMIUM');
  }
  const row = await db.prepare("SELECT COUNT(*) AS n FROM mailboxes WHERE local_part = 'budi'").first();
  assert.equal(row.n, 0);
});

test('Premium tetap bisa membuat email di amc.web.id', async () => {
  const { db, premium } = await setup();
  assert.equal((await createUserMailbox(db, premium, { username: 'tim', domain: 'amc.web.id' })).ok, true);
});

test('inbox amc.web.id yang sudah ada tetap bisa dibuka tanpa login', async () => {
  const { db } = await setup();
  const now = Date.now();
  await db
    .prepare(
      "INSERT INTO mailboxes (address, local_part, domain, status, created_at, updated_at) VALUES ('lama@amc.web.id', 'lama', 'amc.web.id', 'active', ?, ?)"
    )
    .bind(now, now)
    .run();
  const res = await worker.fetch(new Request('https://mail.amc.web.id/api/inbox?address=lama@amc.web.id'), { DB: db }, { waitUntil() {} });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).address, 'lama@amc.web.id');
});
