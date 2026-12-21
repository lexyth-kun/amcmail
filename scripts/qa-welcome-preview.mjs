// QA visual Welcome Email: render ke .qa/ lalu cek layout dengan Playwright + Chrome.
// Pakai: node scripts/qa-welcome-preview.mjs
// playwright-core dicari dari node_modules lokal, atau path di env PLAYWRIGHT_CORE_PATH.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildWelcomeEmail } from '../src/welcome-template.js';

const require = createRequire(import.meta.url);
function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_CORE_PATH, 'playwright-core', 'playwright'].filter(Boolean);
  for (const c of candidates) {
    try {
      return require(c);
    } catch {}
  }
  throw new Error('playwright-core tidak ditemukan. Set PLAYWRIGHT_CORE_PATH ke folder node_modules/playwright-core.');
}

const CHROME_PATHS = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].filter(Boolean);

const outDir = resolve('.qa');
mkdirSync(outDir, { recursive: true });

const variants = {
  email: buildWelcomeEmail({
    displayName: 'Rizky Pratama',
    username: 'rizkyp',
    email: 'rizky.pratama@gmail.com',
    method: 'password',
    referralCode: 'AMC10RZ',
  }),
  google: buildWelcomeEmail({
    displayName: 'Sari Wulandari Kusumaningrum',
    email: 'sari.wulandari.kusumaningrum.official@gmail.com',
    method: 'google',
  }),
};

writeFileSync(resolve(outDir, 'welcome-preview.html'), variants.email.html);
writeFileSync(resolve(outDir, 'welcome-preview-google.html'), variants.google.html);
writeFileSync(resolve(outDir, 'welcome-preview.txt'), `${variants.email.text}\n\n======== GOOGLE ========\n\n${variants.google.text}\n`);

const { chromium } = loadPlaywright();
const executablePath = CHROME_PATHS.find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath, headless: true });

const viewports = {
  desktop: { width: 680, height: 1100 },
  mobile: { width: 375, height: 812 },
};

// Cek di dalam halaman: overflow horizontal, gambar rusak, dan kontras WCAG teks.
function pageAudit() {
  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const [r, g, b, a = 1] = m[1].split(',').map((x) => parseFloat(x));
    return { r, g, b, a };
  };
  const lum = ({ r, g, b }) => {
    const ch = [r, g, b].map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const bgOf = (el) => {
    for (let n = el; n; n = n.parentElement) {
      const c = parse(getComputedStyle(n).backgroundColor);
      if (c && c.a > 0.5) return c;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  };
  const doc = document.documentElement;
  const overflowX = Math.max(doc.scrollWidth, document.body.scrollWidth) - window.innerWidth;
  const offenders = [...document.querySelectorAll('body *')]
    .filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.right > window.innerWidth + 0.5 || r.left < -0.5);
    })
    .filter((el) => getComputedStyle(el).display !== 'none' && el.offsetParent !== null)
    .map((el) => `${el.tagName}.${el.className}`);
  const brokenImages = [...document.images].filter((img) => !img.complete || img.naturalWidth === 0).length;
  // Logo header: harus termuat, tampil 44px, dan resolusi sumber >= 2x supaya tajam di layar retina.
  const logoEl = document.querySelector('img[alt="Al Muthi Creative (AMC)"]');
  const logo = logoEl
    ? { natural: logoEl.naturalWidth, rendered: Math.round(logoEl.getBoundingClientRect().width), sharp: logoEl.naturalWidth >= logoEl.getBoundingClientRect().width * 2 }
    : null;

  const contrast = [];
  for (const el of document.querySelectorAll('body *')) {
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!hasText || el.offsetParent === null) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.opacity === '0' || parseFloat(cs.fontSize) <= 1) continue;
    const fg = parse(cs.color);
    const bg = bgOf(el);
    const L1 = lum(fg);
    const L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(cs.fontSize);
    const bold = parseInt(cs.fontWeight, 10) >= 700;
    const large = size >= 24 || (bold && size >= 18.66);
    contrast.push({ text: el.textContent.trim().slice(0, 40), ratio: Math.round(ratio * 100) / 100, need: large ? 3 : 4.5 });
  }
  const checked = contrast;
  const failures = checked.filter((c) => c.ratio < c.need);
  const minRatio = Math.min(...checked.map((c) => c.ratio));
  return { overflowX, offenders: offenders.slice(0, 10), brokenImages, logo, textNodes: checked.length, minRatio, failures };
}

const report = [];
let allOk = true;
for (const [variant, file] of [['email', 'welcome-preview.html'], ['google', 'welcome-preview-google.html']]) {
  for (const [vpName, vp] of Object.entries(viewports)) {
    for (const scheme of ['light', 'dark']) {
      if (scheme === 'dark' && variant === 'google') continue;
      const page = await browser.newPage({ viewport: vp, colorScheme: scheme, deviceScaleFactor: 2 });
      const consoleErrors = [];
      page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
      page.on('pageerror', (e) => consoleErrors.push(String(e)));
      await page.goto(pathToFileURL(resolve(outDir, file)).href, { waitUntil: 'load' });
      const audit = await page.evaluate(pageAudit);
      const suffix = variant === 'email' ? '' : `-${variant}`;
      const darkSuffix = scheme === 'dark' ? '-dark' : '';
      const shot = resolve(outDir, `welcome-${vpName}${suffix}${darkSuffix}.png`);
      await page.screenshot({ path: shot, fullPage: true });
      const ok = audit.overflowX <= 0 && audit.offenders.length === 0 && audit.brokenImages === 0 && audit.logo?.sharp === true && audit.logo.rendered === 44 && audit.failures.length === 0 && consoleErrors.length === 0;
      allOk &&= ok;
      report.push({ variant, viewport: `${vp.width}x${vp.height}`, scheme, ok, ...audit, consoleErrors, screenshot: shot });
      await page.close();
    }
  }
}
await browser.close();

writeFileSync(resolve(outDir, 'welcome-qa-report.json'), JSON.stringify(report, null, 2));
for (const r of report) {
  console.log(
    `${r.ok ? 'PASS' : 'FAIL'} ${r.variant.padEnd(6)} ${r.viewport.padEnd(8)} ${r.scheme.padEnd(5)} overflowX=${r.overflowX} offenders=${r.offenders.length} brokenImg=${r.brokenImages} logo=${r.logo ? `${r.logo.rendered}px<-${r.logo.natural}px` : 'MISSING'} consoleErr=${r.consoleErrors.length} textNodes=${r.textNodes} minContrast=${r.minRatio} contrastFail=${r.failures.length}`
  );
  if (!r.ok) console.log('   ', JSON.stringify({ offenders: r.offenders, failures: r.failures, consoleErrors: r.consoleErrors }));
}
process.exit(allOk ? 0 : 1);
