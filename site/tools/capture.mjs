/**
 * Tanishtiruv sayti uchun M Med (boshqaruv paneli) ekran suratlarini oladi → site/img/.
 *
 * Talab: `pnpm demo:server` ishlab turgan bo'lsin (http://127.0.0.1:3000). Faqat O'QIYDI — hech narsa saqlamaydi.
 * Ishga tushirish (repo ildizidan):  node site/tools/capture.mjs
 * Brauzer: tizimdagi Microsoft Edge (playwright-core). Kirish ma'lumoti namoyish seed faylidan o'qiladi.
 * Panel ichidagi "POS Med" brendi suratda "M Med" ga almashtiriladi (Aziz qarori 2026-12-03: panel nomi — M Med;
 * kodning o'zida hali "POS Med"). POS Med (kassa) surati — site/img/pos-savat.png — loyiha fayllaridan olingan.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const OUT = join(HERE, '..', 'img');
const NODE = 'http://127.0.0.1:3000';
const seed = readFileSync(join(ROOT, 'apps/server/src/seed.ts'), 'utf8');
const m = seed.match(/owner: \{ login: '([^']+)', password: '([^']+)' \}/);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5, locale: 'uz-UZ' });
const page = await context.newPage();

const rebrand = () =>
  page.evaluate(() => {
    for (const el of document.querySelectorAll('.brand, h1')) if (el.textContent.trim() === 'POS Med') el.textContent = 'M Med';
  });

await page.goto(NODE);
await page.waitForSelector('input');
await page.locator('input').nth(0).fill(m[1]);
await page.locator('input[type=password]').fill(m[2]);
await page.keyboard.press('Enter');
await page.waitForSelector('.nav');

const shots = [
  ['bosh', 'mmed-bosh'],
  ['kirim', 'mmed-kirim'],
  ['qoldiq', 'mmed-qoldiq'],
  ['tovarlar', 'mmed-tovarlar'],
];
for (const [hash, name] of shots) {
  await page.goto(`${NODE}/#/${hash}`);
  await sleep(1500);
  await rebrand();
  await page.screenshot({ path: join(OUT, `${name}.jpg`), type: 'jpeg', quality: 86 });
  console.log('surat', name);
}
await browser.close();
