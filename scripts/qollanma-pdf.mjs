/**
 * Qo'llanmalarni (docs/qollanma/*.md) PDF ga aylantiradi: docs/qollanma/pdf/*.pdf.
 * Ishga tushirish:  node scripts/qollanma-pdf.mjs
 * Brauzer: tizimdagi Microsoft Edge (playwright-core). Internet kerak emas: suratlar lokal fayllardan olinadi.
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { marked } from 'marked';
import { chromium } from 'playwright-core';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'qollanma');
const OUT = join(DIR, 'pdf');
const MANUALS = [
  { file: '1-kassa.md', pdf: 'POS_Med-1-Kassa-qollanmasi.pdf', audience: 'Provizor-kassir uchun' },
  { file: '2-boshqaruv-paneli.md', pdf: 'POS_Med-2-Boshqaruv-paneli-qollanmasi.pdf', audience: 'Dorixona egasi, mudir, omborchi va buxgalter uchun' },
  { file: '3-operator-paneli.md', pdf: 'POS_Med-3-Operator-paneli-qollanmasi.pdf', audience: 'Xizmat ko\'rsatuvchi uchun' },
];

/** GitHub bilan bir xil sarlavha langari: mundarijadagi ichki havolalar PDF da ham ishlaydi. */
const slug = (text) => text.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s/g, '-');
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const CSS = `
  @page { size: A4; margin: 16mm 14mm 16mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', system-ui, Arial, sans-serif; font-size: 10.5pt; line-height: 1.5; color: #17212b; margin: 0; }
  .cover { height: 250mm; display: flex; flex-direction: column; justify-content: center; page-break-after: always; }
  .cover .brand { font-size: 15pt; font-weight: 700; color: #0b7a6b; letter-spacing: 0.04em; }
  .cover h1 { font-size: 30pt; line-height: 1.15; margin: 10mm 0 5mm; border: 0; }
  .cover .who { font-size: 13pt; color: #5d6b79; }
  .cover .meta { margin-top: 30mm; font-size: 10pt; color: #5d6b79; }
  h1 { font-size: 20pt; margin: 0 0 4mm; }
  h2 { font-size: 15pt; margin: 9mm 0 3mm; padding-bottom: 1.5mm; border-bottom: 1.5pt solid #0b7a6b; page-break-after: avoid; }
  h3 { font-size: 12pt; margin: 6mm 0 2mm; page-break-after: avoid; }
  p { margin: 0 0 2.5mm; orphans: 3; widows: 3; }
  ul, ol { margin: 0 0 2.5mm; padding-left: 6mm; }
  li { margin-bottom: 1mm; }
  a { color: #0b7a6b; text-decoration: none; }
  code { font-family: Consolas, 'Courier New', monospace; font-size: 9pt; background: #eef1f4; padding: 0 1mm; border-radius: 1mm; }
  pre { background: #f3f5f7; border: 0.5pt solid #dde3e8; border-radius: 1.5mm; padding: 3mm; font-size: 8.5pt; white-space: pre-wrap; page-break-inside: avoid; }
  pre code { background: none; padding: 0; }
  blockquote { margin: 3mm 0; padding: 2.5mm 4mm; background: #fff8e1; border-left: 2.5pt solid #e0b33a; page-break-inside: avoid; }
  blockquote p:last-child { margin-bottom: 0; }
  table { width: 100%; border-collapse: collapse; margin: 2mm 0 4mm; font-size: 9.5pt; }
  th, td { border: 0.5pt solid #c3ccd4; padding: 1.5mm 2mm; text-align: left; vertical-align: top; }
  th { background: #eef1f4; }
  tr { page-break-inside: avoid; }
  figure { margin: 3mm 0 5mm; page-break-inside: avoid; text-align: center; }
  figure img { max-width: 100%; max-height: 118mm; border: 0.5pt solid #c3ccd4; border-radius: 1.5mm; }
  figcaption { font-size: 8.5pt; color: #5d6b79; margin-top: 1mm; }
  hr { display: none; }
`;

function toHtml(markdown, manual) {
  let figure = 0;
  const renderer = new marked.Renderer();
  renderer.heading = function ({ tokens, depth }) {
    const inner = this.parser.parseInline(tokens);
    return `<h${depth} id="${slug(inner)}">${inner}</h${depth}>\n`;
  };
  renderer.image = ({ href, text }) => {
    figure += 1;
    return `<figure><img src="${href}" alt="${escape(text)}"><figcaption>${figure}-rasm. ${escape(text)}</figcaption></figure>`;
  };
  // Surat alohida xatboshida keladi: <p> ichidagi <figure> ni tashqariga chiqaramiz.
  const body = marked.parse(markdown, { renderer, gfm: true }).replace(/<p>(<figure>.*?<\/figure>)<\/p>/gs, '$1');
  const title = markdown.match(/^# (.+)$/m)?.[1] ?? manual.file;
  const date = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10).split('-').reverse().join('.');
  const cover = `<section class="cover"><div class="brand">POS Med</div><h1>${escape(title.replace(/^\d+-qo'llanma\.\s*/, ''))}</h1>
    <div class="who">${escape(title.match(/^\d+-qo'llanma/)?.[0] ?? '')} · ${escape(manual.audience)}</div>
    <div class="meta">Foydalanuvchi qo'llanmasi · ${date}<br>Suratlar namoyish ma'lumotlarida olingan.</div></section>`;
  // Muqovada sarlavha bor: matndagi birinchi <h1> takrorlanmasin.
  return { title, html: `<!doctype html><html lang="uz"><head><meta charset="utf-8"><title>${escape(title)}</title><style>${CSS}</style></head><body>${cover}${body.replace(/<h1[^>]*>.*?<\/h1>/s, '')}</body></html>` };
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
for (const manual of MANUALS) {
  const { title, html } = toHtml(readFileSync(join(DIR, manual.file), 'utf8'), manual);
  // HTML qo'llanma papkasiga yoziladi: nisbiy surat yo'llari (img/...) shu yerdan topiladi.
  const tmp = join(DIR, `.pdf-${manual.file}.html`);
  writeFileSync(tmp, html);
  const page = await browser.newPage();
  await page.goto(pathToFileURL(tmp).href, { waitUntil: 'load' });
  const broken = await page.evaluate(() => [...document.images].filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.getAttribute('src')));
  if (broken.length) throw new Error(`${manual.file}: suratlar yuklanmadi: ${broken.join(', ')}`);
  await page.pdf({
    path: join(OUT, manual.pdf), format: 'A4', printBackground: true, displayHeaderFooter: true,
    headerTemplate: '<div></div>',
    footerTemplate: `<div style="width:100%;font-size:7.5pt;color:#5d6b79;padding:0 14mm;display:flex;justify-content:space-between;font-family:Segoe UI,Arial,sans-serif"><span>POS Med · ${escape(title)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
    margin: { top: '16mm', bottom: '16mm', left: '14mm', right: '14mm' },
  });
  const images = await page.evaluate(() => document.images.length);
  await page.close();
  console.log(`${manual.pdf}: ${images} surat, ${(statSync(join(OUT, manual.pdf)).size / 1048576).toFixed(1)} MB`);
}
await browser.close();
