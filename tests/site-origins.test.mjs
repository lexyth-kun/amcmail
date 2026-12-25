import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { LINKS, selfOrigin } from '../public/js/site.js';
import worker from '../src/worker.js';
import { createD1 } from './helpers/d1-sqlite.mjs';

const KEY = 'k'.repeat(48);
const read = (path) => readFileSync(new URL(`../public/${path}`, import.meta.url), 'utf8');
const call = (host, path, init) =>
  worker.fetch(new Request(`https://${host}/api/transactional/${path}`, init), { DB: createD1(), AMC_RECEIPT_KEY: KEY }, { waitUntil() {} });

const FAKE_STORES = [
  'https://order.almuthi.id.jahat.test',
  'https://mail.almuthi.id.jahat.test',
  'https://jahatalmuthi.id',
  'https://jahat.almuthi.id',
  'http://order.almuthi.id',
  'https://order.almuthi.id:8443',
  'null',
];

test('welcome: toko lama dan baru diterima di kedua alamat mail, asal palsu ditolak', async () => {
  for (const host of ['mail.amc.web.id', 'mail.almuthi.id']) {
    for (const origin of ['https://order.amc.web.id', 'https://amc.web.id', 'https://order.almuthi.id', 'https://almuthi.id']) {
      const preflight = await call(host, 'welcome', { method: 'OPTIONS', headers: { Origin: origin } });
      assert.equal(preflight.status, 204, `${origin} -> ${host}`);
      assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
      const post = await call(host, 'welcome', { method: 'POST', headers: { Origin: origin } });
      assert.equal(post.status, 401, 'lolos cek asal, berhenti karena tanpa token');
      assert.equal(post.headers.get('Access-Control-Allow-Origin'), origin);
    }
    for (const origin of FAKE_STORES) {
      for (const method of ['OPTIONS', 'POST']) {
        const res = await call(host, 'welcome', { method, headers: { Origin: origin } });
        assert.equal(res.status, 403, `${method} ${origin}`);
        assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
      }
    }
  }
});

test('receipt, otp, reset: jalan di kedua alamat mail untuk server, tetap tertutup untuk semua browser', async () => {
  for (const host of ['mail.amc.web.id', 'mail.almuthi.id']) {
    for (const path of ['receipt', 'otp', 'reset']) {
      const headers = { 'X-AMC-Internal-Key': KEY };
      const server = await call(host, path, { method: 'POST', headers, body: '{}' });
      assert.equal(server.status, 400, `${host}/${path} melewati kunci, berhenti karena isi kosong`);
      for (const origin of ['https://order.amc.web.id', 'https://order.almuthi.id', 'https://mail.almuthi.id.jahat.test']) {
        const browser = await call(host, path, { method: 'POST', headers: { ...headers, Origin: origin }, body: '{}' });
        assert.equal(browser.status, 403, `${origin} -> ${path}`);
      }
    }
  }
});

test('tautan halaman memakai alamat yang sedang dibuka, selain itu alamat utama', () => {
  assert.equal(selfOrigin('https://mail.amc.web.id'), 'https://mail.amc.web.id');
  assert.equal(selfOrigin('https://mail.almuthi.id'), 'https://mail.almuthi.id');
  for (const other of ['https://mail.almuthi.id.jahat.test', 'http://mail.almuthi.id', 'https://almuthi.id', 'null', '', undefined])
    assert.equal(selfOrigin(other), LINKS.mail);
  assert.doesNotMatch(read('js/app.js').replaceAll('selfOrigin(window.location.origin)', ''), /location\.origin/);
});

test('tautan tetap di HTML sama dengan alamat utama', () => {
  for (const file of ['index.html', 'checkout.html']) {
    const links = read(file).match(/https:\/\/(?:mail|order)\.(?:amc\.web\.id|almuthi\.id)/g);
    assert.ok(links.length >= 2);
    for (const link of links) assert.ok([LINKS.mail, LINKS.order].includes(link), `${file}: ${link}`);
  }
});

test('cookie efek musiman dibagi di domain sendiri, tidak di domain palsu', () => {
  const cookieOn = (hostname) => {
    const window = { addEventListener() {}, dispatchEvent() {} };
    const document = { documentElement: { dataset: {} }, cookie: '', addEventListener() {}, querySelectorAll: () => [] };
    vm.runInNewContext(read('amc-fx.js'), {
      window,
      document,
      location: { hostname, search: '', protocol: 'https:' },
      navigator: {},
      localStorage: { getItem: () => null, setItem() {} },
      matchMedia: () => ({ matches: false }),
      URLSearchParams,
      CustomEvent: class {},
    });
    window.AMCSeasonal.setEnabled(false);
    return document.cookie;
  };
  assert.match(cookieOn('mail.amc.web.id'), /; Domain=\.amc\.web\.id;/);
  assert.match(cookieOn('mail.almuthi.id'), /; Domain=\.almuthi\.id;/);
  for (const fake of ['mail.almuthi.id.jahat.test', 'jahatalmuthi.id']) {
    assert.match(cookieOn(fake), /^amc_seasonal_fx=off/);
    assert.doesNotMatch(cookieOn(fake), /Domain=/);
  }
});
