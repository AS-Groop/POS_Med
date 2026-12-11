/**
 * Telefon va planshet tekshiruvi: kassa va boshqaruv panelining har bir sahifasi va oynasini besh xil ekranda ochib,
 *  - sahifa yoki oyna gorizontal toshib ketmaganini,
 *  - hech narsa ekran chetidan yoki `overflow: hidden` ota-elementdan kesilib qolmaganini,
 *  - sensorli nishonlar (tugma, maydon) juda kichik emasligini tekshiradi va suratga oladi.
 *
 * Faqat ajratilgan sinov muhitida (ishlab turgan namoyishga tegmaydi) — tartibi docs/RUNBOOK.md «Telefon va planshet tekshiruvi»:
 *   markaz + tugun  scripts/sandbox-orders.mts (3029)   ·   kassa  POS_PORT=4319, vaqtinchalik POS_DATA_DIR, POS_PRINTER=none, --fiscal=test
 *   node scripts/mobil-tekshiruv.mjs <suratlar papkasi> [web|pos] [ekran nomi]
 * Kassada haqiqiy (sinov) chek uriladi — shuning uchun namoyish bazasiga qarshi ishlatmang.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.argv[2];
if (!OUT) throw new Error('Suratlar papkasini bering: node scripts/mobil-tekshiruv.mjs <papka> [web|pos] [ekran]');
const only = process.argv[3];
const onlyScreen = process.argv[4];
const NODE = process.env.NODE_URL ?? 'http://127.0.0.1:3029';
const POS = process.env.POS_URL ?? 'http://127.0.0.1:4319';
const seed = readFileSync(join(ROOT, 'apps/server/src/seed.ts'), 'utf8');
const cred = (key) => {
  const m = seed.match(new RegExp(`${key}: \\{ login: '([^']+)', password: '([^']+)' \\}`));
  return { login: m[1], password: m[2] };
};

const SCREENS = {
  'telefon-360': { width: 360, height: 740 },
  'telefon-390': { width: 390, height: 844 },
  'telefon-yotiq': { width: 844, height: 390 },
  'planshet-tik': { width: 768, height: 1024 },
  'planshet-yotiq': { width: 1024, height: 768 },
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
let shots = 0;

/** Sahifadagi ko'rinish xatolari (brauzer ichida bajariladi). */
function inspect() {
  const out = [];
  const vw = window.innerWidth;
  const name = (el) => `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).join('.')}` : ''} «${(el.textContent ?? el.value ?? '').trim().slice(0, 40)}»`;
  if (document.documentElement.scrollWidth > vw + 1) out.push(`sahifa toshgan: ${document.documentElement.scrollWidth} > ${vw}`);
  for (const w of document.querySelectorAll('.table-wrap')) if (w.scrollWidth > w.clientWidth + 1) out.push(`jadval sig'magan, yon tomonga suriladi: ${w.scrollWidth} > ${w.clientWidth} ${name(w)}`);
  const root = document.querySelector('.modal-backdrop:last-of-type .modal') ?? document.querySelector('#root');
  for (const el of root.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || el.closest('svg') || el.closest('.nav:not(.open)')) continue;
    const st = getComputedStyle(el);
    if (st.visibility === 'hidden') continue;
    // Eng yaqin gorizontal chegara: aylanadigan ota bo'lsa — muammo emas, kesadigan ota yoki ekran bo'lsa — muammo.
    let limit = vw;
    let scrollable = false;
    let who = 'ekran';
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX;
      if (o === 'auto' || o === 'scroll') { scrollable = p.scrollWidth > p.clientWidth + 1 && !p.classList.contains('modal-body') && !p.classList.contains('main'); if (scrollable) break; }
      if (o !== 'visible') { const right = p.getBoundingClientRect().right; if (right < limit) { limit = right; who = name(p).slice(0, 40); } }
    }
    if (!scrollable && (r.right > limit + 1.5 || r.left < -1.5)) out.push(`chetdan chiqqan (${Math.round(r.right)} > ${Math.round(limit)}, ${who}): ${name(el)}`);
    if (el.matches('button, .btn, input:not([type=checkbox]):not([type=radio]):not([type=file]), select') && r.height < 34 && !scrollable) out.push(`kichik nishon ${Math.round(r.width)}×${Math.round(r.height)}: ${name(el)}`);
    if (el.matches('button, .btn, .badge, h1, h2') && st.overflow === 'visible' && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0) out.push(`matn tugmadan toshgan: ${name(el)}`);
  }
  return [...new Set(out)].slice(0, 4);
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });

async function open(screen) {
  const context = await browser.newContext({ viewport: SCREENS[screen], deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'uz-UZ' });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => problems.push(`${screen}: JS xatosi: ${e.message}`));
  page.on('dialog', (d) => d.dismiss());
  return page;
}
async function check(page, app, screen, label) {
  await sleep(350);
  const found = await page.evaluate(inspect);
  for (const f of found) problems.push(`${app} / ${screen} / ${label}: ${f}`);
  const dir = join(OUT, app, screen);
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${label}.png`) });
  shots += 1;
}
async function step(app, screen, label, fn) {
  try {
    await fn();
  } catch (e) {
    problems.push(`${app} / ${screen} / ${label}: BAJARILMADI — ${String(e.message).split('\n').slice(0, 2).join(' ')}`);
  }
}
const btn = (page, name, scope = '') => (scope ? page.locator(scope) : page).getByRole('button', { name }).first();
const close = async (page) => {
  for (let i = 0; i < 3 && (await page.locator('.modal').count()) > 0; i += 1) {
    await page.locator('.modal-close').last().click();
    await sleep(150);
  }
};

/* ================================================================ boshqaruv paneli */
async function web(screen) {
  const app = 'web';
  const page = await open(screen);
  const s = (label, fn) => step(app, screen, label, async () => { await fn(); await check(page, app, screen, label); });
  const go = async (hash) => {
    await close(page);
    await page.goto(`${NODE}/#/${hash}`);
    await sleep(500);
  };
  const c = cred('owner');
  await page.goto(NODE);
  await s('01-kirish', () => page.waitForSelector('.login input'));
  await page.locator('input').nth(0).fill(c.login);
  await page.locator('input[type=password]').fill(c.password);
  await btn(page, 'Kirish').click();
  await page.waitForSelector('.main h1');
  await s('02-menyu', async () => { await page.locator('.burger').click(); await page.waitForSelector('.nav.open'); await sleep(250); });
  if (screen === 'telefon-360' || screen === 'telefon-390') await s('03-pastki-qator', async () => { await page.keyboard.press('Escape'); await sleep(300); await page.locator('.tabbar a', { hasText: 'Cheklar' }).click(); await sleep(500); await page.locator('.tabbar button').click(); await page.waitForSelector('.nav.open'); await sleep(250); });
  await s('03-menyudan-otish', async () => { await page.locator('.nav a', { hasText: 'Tovarlar' }).click(); await sleep(400); if (await page.locator('.nav.open').count()) throw new Error('menyu yopilmadi'); });
  await s('04-bosh', () => go('bosh'));
  for (let i = 1; i <= 8; i += 1) {
    await s(`04-bosh-${i}`, async () => {
      const end = await page.evaluate(() => { const m = document.querySelector('.main'); const before = m.scrollTop; m.scrollTop += m.clientHeight - 60; return m.scrollTop === before; });
      if (end) return;
    });
  }
  const docs = [['kirim', 'kirim'], ['kochirish', 'kochirish'], ['chiqarish', 'chiqarish'], ['qaytarish', 'qaytarish'], ['inventarizatsiya', 'inventar']];
  for (const [path, label] of docs) {
    await s(`05-${label}-royxat`, () => go(path));
    await s(`05-${label}-hujjat`, async () => { await page.locator('tr.clickable').first().click(); await page.waitForSelector('.table.lines'); await sleep(300); });
    await s(`05-${label}-qatorlar`, () => page.locator('.table.lines').evaluate((e) => e.scrollIntoView()));
    if (path !== 'inventarizatsiya') await s(`05-${label}-yangi`, () => go(`${path}/yangi`));
  }
  await s('06-inventar-boshlash', async () => { await go('inventarizatsiya'); await btn(page, 'Inventarizatsiyani boshlash').click(); });
  await s('07-kirim-tovar-qidiruv', async () => { await go('kirim/yangi'); await page.getByPlaceholder('Tovar qo\'shish').fill('par'); await page.locator('.main tr.clickable').first().waitFor(); });
  await s('07-kirim-yangi-qator', async () => { await page.locator('.main tr.clickable').first().click(); await page.locator('.table.lines input').first().waitFor(); await page.locator('.table.lines').evaluate((e) => e.scrollIntoView()); });
  await s('07-kirim-kodlar', async () => { await go('kirim'); await page.locator('tr.clickable', { hasText: 'Qoralama' }).first().click(); await page.locator('.table.lines td button', { hasText: /\d+ \/ \d+/ }).first().click(); });
  await s('07-kirim-malumotnoma', async () => { await go('kirim/yangi'); await btn(page, 'Ma\'lumotnomadan qo\'shish').click(); await page.locator('.modal input').first().fill('paratsetamol'); await page.locator('.modal tbody tr').first().waitFor(); });
  await s('07-malumotnoma-kartochka', async () => { await btn(page, 'Tanlash', '.modal').click(); await page.getByText('Savdo nomi').waitFor(); });
  await s('08-ehf', () => go('ehf'));
  await s('08-ehf-kirish', async () => { await btn(page, 'Didox\'ga kirish').click(); });
  await s('08-ehf-parol', async () => { await btn(page, 'Didox paroli').click(); });
  await s('08-ehf-json', async () => { await go('ehf'); await btn(page, 'JSON faylni yuklash').click(); });
  await s('08-ehf-hujjat', async () => { await go('ehf'); await page.locator('tr.clickable').first().click(); await page.waitForSelector('.modal table'); });
  await s('08-ehf-hujjat-past', () => page.locator('.modal table').last().evaluate((e) => e.scrollIntoView()));
  await s('09-buyurtma', async () => { await go('buyurtma'); await page.locator('.main tr.clickable').first().waitFor(); await sleep(1200); });
  await s('09-buyurtma-royxat', () => page.locator('.main table').last().evaluate((e) => e.scrollIntoView()));
  await s('09-buyurtma-takliflar', async () => { await page.locator('.main tr.clickable', { hasText: 'distribyutor' }).first().click(); await page.locator('.table.offers').first().waitFor(); await page.locator('.table.offers').first().evaluate((e) => e.scrollIntoView()); });
  await s('09-buyurtma-savat', async () => { await page.locator('.table.offers button').first().click(); await btn(page, 'Eng arzonlarini savatga').click(); await page.locator('h2', { hasText: 'Savat' }).evaluate((e) => e.scrollIntoView()); });
  await s('09-buyurtma-prays', async () => { await btn(page, 'Barcha prays-listlar').click(); await sleep(900); });
  await s('09-buyurtma-qoralama', async () => { await btn(page, 'Qoralama').click(); await sleep(900); });
  await s('09-buyurtma-oyna', async () => { await page.locator('.main tr.clickable').first().click(); await page.waitForSelector('.modal table'); });
  await s('09-buyurtma-qabul-oyna', async () => { await close(page); await page.locator('.main tr.clickable', { hasText: /Qabul|Yo'lda|Olindi/ }).first().click({ timeout: 1500 }).catch(() => undefined); await sleep(500); });
  await s('10-qoldiq', () => go('qoldiq'));
  await s('10-qoldiq-partiya', async () => { await page.locator('tr.clickable').first().click(); await page.waitForSelector('.modal'); });
  await s('10-qoldiq-partiya-past', () => page.locator('.modal .card').last().evaluate((e) => e.scrollIntoView()));
  await s('11-cheklar', async () => { await go('sotuvlar'); await page.locator('input[type=date]').first().fill(new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10)); await page.locator('tr.clickable').first().waitFor(); });
  await s('11-chek', async () => { await page.locator('tr.clickable').first().click(); await page.waitForSelector('.modal table'); });
  await s('12-hisobot-savdo', () => go('hisobotlar'));
  for (const [t, l] of [['Yalpi foyda', 'foyda'], ['Minimal qoldiqdan past', 'minimal'], ['Predmet-miqdoriy hisob', 'nazorat']]) await s(`12-hisobot-${l}`, async () => { await btn(page, t).click(); await sleep(400); });
  await s('13-tovarlar', () => go('tovarlar'));
  await s('13-tovarlar-qidiruv', async () => { await page.locator('.filters input').fill('ibuprofen'); await page.getByText('Dorilar ma\'lumotnomasidan').waitFor(); await page.getByText('Dorilar ma\'lumotnomasidan').evaluate((e) => e.scrollIntoView()); });
  await s('13-tovar-kartochka', async () => { await go('tovarlar'); await page.locator('tr.clickable').first().click(); });
  await s('13-tovar-kartochka-past', () => page.locator('.modal textarea').evaluate((e) => e.scrollIntoView()));
  await s('14-kontragentlar', () => go('kontragentlar'));
  await s('14-kontragent', () => page.locator('tr.clickable').first().click());
  await s('15-ogohlantirishlar', () => go('ogohlantirishlar'));
  await s('16-audit', () => go('audit'));
  await s('17-foydalanuvchilar', () => go('sozlamalar'));
  await s('17-foydalanuvchi', () => page.locator('tr.clickable').first().click());
  await s('17-kassalar', async () => { await go('sozlamalar'); await btn(page, 'Kassalar').click(); await sleep(300); });
  await s('17-yangi-kassa', () => btn(page, 'Yangi kassa').click());
  await s('17-filiallar', async () => { await close(page); await btn(page, 'Filiallar va joylar').click(); });
  await s('17-yangi-filial', () => btn(page, 'Yangi filial').click());
  await s('17-yangi-joy', async () => { await close(page); await btn(page, 'Yangi joy').click(); });
  await s('17-qoidalar', async () => { await close(page); await btn(page, 'Qoidalar').click(); });
  await s('17-qoidalar-past', () => btn(page, 'Saqlash').evaluate((e) => e.scrollIntoView()));
  await s('17-asl', async () => { await btn(page, 'Asl Belgisi').click(); await sleep(400); });
  await s('17-asl-kod', async () => { await page.locator('input[placeholder^=Skanerlang]').fill('010478000000000921ABC123456789\u001d17271231\u001d10SER1'); await btn(page, /^Tekshirish$/).click(); await sleep(700); await page.locator('h2', { hasText: 'Kodni sinash' }).evaluate((e) => e.scrollIntoView()); });
  await s('17-asl-qoidalar', () => page.locator('h2', { hasText: 'Tekshiruv qoidalari' }).evaluate((e) => e.scrollIntoView()));
  await s('17-obuna', async () => { await btn(page, 'Obuna va ulanish').click(); await sleep(400); });
  await s('17-obuna-past', () => page.locator('h2', { hasText: 'yuklab olish' }).evaluate((e) => e.scrollIntoView()));
  await page.context().close();
}

/* ================================================================ kassa */
async function pos(screen) {
  const app = 'pos';
  const page = await open(screen);
  const s = (label, fn) => step(app, screen, label, async () => { await fn(); await check(page, app, screen, label); });
  // Telefonda kassa tartibi boshqa (apps/pos/src/ui/phone.tsx): bitta menyu, savat alohida ekran.
  const phone = screen.startsWith('telefon');
  const search = page.locator(phone ? '.phone-search input' : '.scanbox input');
  const items = page.locator(phone ? '.phone-item' : '.catalog .result:not(.head):not(.reference)');
  const toCart = async () => { if (phone) await page.locator('.phone-cart-btn').click(); };
  const PHONE_NAMES = { 'Cheklar jurnali': 'Cheklar', 'Chek raqami': 'Qaytarish', 'Kechiktirilgan cheklar': 'Kechiktirilgan', 'Smena hisoboti': 'X-hisobot' };
  const menu = async (name, item) => {
    await close(page);
    if (phone) {
      const back = page.getByRole('button', { name: 'Dorilarga qaytish' });
      if (await back.isVisible()) await back.click();
      await page.getByRole('button', { name: 'Menyu', exact: true }).click();
    } else await page.locator('.menu-btn', { hasText: name }).first().click();
    await sleep(250);
    if (item) { await page.getByRole('menuitem', { name: (phone && PHONE_NAMES[item]) || item }).click(); await page.waitForSelector(phone ? '.modal:not(:has(.phone-menu))' : '.modal'); await sleep(350); }
  };
  await page.goto(POS);
  await page.waitForSelector('.center-screen h1, .pos');
  if (await page.getByText('Kassani faollashtirish').count()) {
    await s('01-faollashtirish', async () => undefined);
    const token = (await (await fetch(`${NODE}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cred('owner')) })).json()).token;
    const auth = { authorization: `Bearer ${token}` };
    const reg = (await (await fetch(`${NODE}/registers`, { headers: auth })).json()).items.find((r) => !r.activatedAt && r.active);
    const { code } = await (await fetch(`${NODE}/registers/${reg.id}/activation-code`, { method: 'POST', headers: auth })).json();
    await page.locator('input').nth(0).fill(NODE);
    await page.locator('input').nth(1).fill(code);
    await btn(page, 'Faollashtirish').click();
    await page.getByText('Kassaga kirish').waitFor({ timeout: 20000 });
  }
  if (await page.getByText('Kassaga kirish').count()) {
    await s('02-kirish', async () => undefined);
    const c = cred('cashier');
    await page.locator('input').nth(0).fill(c.login);
    await page.locator('input[type=password]').fill(c.password);
    await btn(page, 'Kirish').click();
    await page.waitForSelector('.pos');
  }
  if (await page.locator('.center-screen h1', { hasText: 'Smenani ochish' }).count()) {
    await s('03-smena-ochish', async () => undefined);
    await page.locator('.center-screen input[type=checkbox]').check();
    await btn(page, 'Smenani ochish').click();
  }
  await page.waitForSelector('.sale, .phone-scroll');
  await s('04-asosiy', () => items.nth(5).waitFor());
  if (phone) {
    await s('05-menyu', () => menu());
    await s('05-menyu-past', () => page.locator('.phone-menu button').last().evaluate((e) => e.scrollIntoView()));
  } else {
    for (const m of ['Cheklar', 'Kassa', 'Smena']) await s(`05-menyu-${m}`, () => menu(m));
    await s('05-menyu-holat', async () => { await page.keyboard.press('Escape'); await page.locator('.compact-only .menu-btn').click(); });
  }
  await page.keyboard.press('Escape');
  await s('06-qidiruv', async () => { await search.fill('par'); await sleep(1200); });
  await s('06-qidiruv-topilmadi', async () => { await search.fill('zzzzqq'); await sleep(900); });
  await search.fill('');
  await sleep(300);
  // Kod (markirovka) va retsept talab qilmaydigan, qoldig'i bor tovarlar; keyin markirovkali bittasi — to'siq ko'rinishi uchun.
  const plain = items.and(page.locator(':not(.out)')).filter({ hasNotText: /Markirovka|Rx/ }).filter({ has: page.locator(phone ? '.meta span' : '.col-qty', { hasText: /^\D*([3-9]|\d{2,}) qadoq/ }) });
  await s('07-savat', async () => { await plain.nth(0).click(); await sleep(400); await plain.nth(1).click(); await sleep(400); });
  if (phone) {
    await s('07-royxatda-miqdor', async () => { const one = page.locator('.phone-item.in').first(); await one.getByRole('button', { name: /ko'paytirish/ }).click(); await sleep(300); if ((await one.locator('.stepper b').textContent()) !== '2') throw new Error('ro\'yxatdagi + ishlamadi'); await one.getByRole('button', { name: /kamaytirish/ }).click(); await sleep(300); });
    await s('07-savat-ekrani', toCart);
  }
  await s('07-savat-miqdor', async () => { await page.locator(phone ? '.phone-lines .stepper button' : '.cart .step').nth(1).click(); await sleep(300); if ((await page.locator(phone ? '.phone-lines input[aria-label=Qadoq]' : '.cart input[aria-label=Qadoq]').first().inputValue()) !== '2') throw new Error('+ ishlamadi'); });
  const toggle = page.locator('.side-toggle');
  if (await toggle.isVisible()) { await s('07-jami-ochiq', () => toggle.click()); await toggle.click(); }
  await s('08-tolov', () => btn(page, /^To'lov/).click());
  if (phone) await s('08-tolov-qaytim', async () => { await page.locator('.cash-quick .btn').nth(1).click(); await page.locator('.phone-change').waitFor(); });
  await s('08-tolov-karta', () => btn(page, 'Karta').click());
  await s('08-tolov-aralash', async () => { await btn(page, 'Aralash').click(); await page.locator('.modal input[type=checkbox]').check(); await page.locator('.modal input').last().evaluate((e) => e.scrollIntoView()); });
  await s('09-chek', async () => { await page.locator('.modal input[type=checkbox]').uncheck(); await btn(page, 'Naqd').click(); if (phone) await page.locator('.cash-quick .btn').nth(1).click(); await btn(page, 'Chekni urish').click(); await page.waitForSelector(phone ? '.phone-done' : 'pre.receipt'); });
  if (phone) await s('09-chek-matni', async () => { await btn(page, "Chekni ko'rish").click(); await page.waitForSelector('pre.receipt'); });
  await s('10-tosiq', async () => {
    await close(page);
    await search.fill('');
    await items.and(page.locator(':not(.out)')).filter({ hasText: 'Markirovka' }).filter({ hasText: 'Rx' }).first().click();
    await sleep(500);
    await toCart();
  });
  await s('10-retsept', () => page.locator(phone ? '.phone-rx' : '.cart a').first().click());
  await s('11-kechiktirilgan', async () => { if (phone) { await close(page); await btn(page, 'Kechiktirish').click(); } else { await menu('Cheklar'); await page.getByRole('menuitem', { name: 'Joriy chekni kechiktirish' }).click(); } await sleep(500); await menu('Cheklar', 'Kechiktirilgan cheklar'); });
  await s('12-jurnal', () => menu('Cheklar', 'Cheklar jurnali'));
  await s('12-jurnal-chek', async () => { await (phone ? page.locator('.phone-sales > button', { hasNotText: 'Qaytarish' }) : page.locator('.modal tr.clickable', { hasText: 'Sotuv' })).first().click(); await page.waitForSelector('.modal pre.receipt'); });
  await s('12-jurnal-chek-past', () => page.locator('.modal pre.receipt').evaluate((e) => e.scrollIntoView()));
  await s('13-qaytarish', async () => { const n = (await page.locator('.modal h2').textContent()).match(/\d+/)[0]; await menu('Cheklar', 'Chek raqami'); await page.locator('.modal input').first().fill(n); await btn(page, 'Topish').click(); await page.waitForSelector(phone ? '.modal .phone-line' : '.modal table'); });
  await s('13-qaytarish-past', async () => { await page.locator('.modal select').first().selectOption('card'); await page.locator('.modal .alert').last().evaluate((e) => e.scrollIntoView()); });
  await s('14-pul-kiritish', () => menu('Kassa', 'Naqd pul kiritish'));
  if (screen === 'telefon-360') await step(app, screen, '14-pul', async () => { await page.locator('.modal input').first().fill('50000'); await page.locator('.chip').first().click(); await btn(page, 'Saqlash').click(); await sleep(500); });
  await s('14-pul-chiqarish', () => menu('Kassa', 'Naqd pul chiqarish'));
  await s('14-kassa-tarixi', () => menu('Kassa', 'Kassa amallari tarixi'));
  await s('15-skaner', () => menu('Kassa', 'Skaner sinovi'));
  await s('15-skaner-natija', async () => { await page.keyboard.type('4780000000010', { delay: 5 }); await page.keyboard.press('Enter'); await sleep(700); });
  await s('16-x-hisobot', () => menu('Smena', 'Smena hisoboti'));
  await s('16-x-hisobot-past', () => page.locator('.modal tr').last().evaluate((e) => e.scrollIntoView()));
  await s('17-smenalar', () => menu('Smena', 'Smenalar tarixi'));
  await s('18-smena-yopish', async () => { await menu('Smena', 'Smenani yopish'); await page.locator('.chip').click(); });
  await step(app, screen, 'skaner-fokussiz', async () => {
    // Bluetooth skaner: kursor maydonda bo'lmasa ham kod ushlanadi.
    await close(page);
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.type('4780000000010', { delay: 5 });
    await page.keyboard.press('Enter');
    await page.locator('.toast').first().waitFor({ timeout: 3000 }).catch(async () => { if (!(await page.locator('.cart, .phone-line').count())) throw new Error('skaner kodi ushlanmadi'); });
  });
  await page.context().close();
}

for (const screen of Object.keys(SCREENS)) {
  if (onlyScreen && screen !== onlyScreen) continue;
  if (only !== 'pos') await web(screen);
  if (only !== 'web') await pos(screen);
}
await browser.close();
console.log(`Suratlar: ${shots} ta → ${OUT}`);
if (problems.length) {
  console.log(`Muammolar (${problems.length}):\n${problems.join('\n')}`);
  process.exitCode = 1;
} else console.log('Muammo topilmadi.');
