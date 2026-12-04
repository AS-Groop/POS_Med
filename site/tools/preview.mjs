/**
 * Saytni tekshirish uchun suratga oladi (kompyuter va telefon kengligi) → berilgan papkaga.
 * Ishga tushirish (repo ildizidan):  node site/tools/preview.mjs <chiqish papkasi>
 */
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const HERE = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] ?? join(HERE, '..', '.preview');
mkdirSync(out, { recursive: true });
const url = pathToFileURL(join(HERE, '..', 'index.html')).href;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
for (const [name, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
  const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 })).newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url);
  await page.addStyleTag({ content: '.js .reveal{opacity:1!important;transform:none!important}*{animation:none!important}' });
  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  for (let y = 0, i = 0; y < total; y += height * 2, i++) {
    await page.screenshot({ path: join(out, `${name}-${String(i).padStart(2, '0')}.png`), clip: { x: 0, y, width, height: Math.min(height * 2, total - y) }, fullPage: true });
  }
  console.log(name, 'balandlik', total, 'gorizontal toshish', overflow, 'xatolar', errors);
}
await browser.close();
