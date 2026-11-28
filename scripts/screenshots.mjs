/**
 * Qo'llanmalar uchun ekran suratlarini oladi (docs/qollanma/img/...).
 *
 * Talab: uchala namoyish xizmati YANGI (bo'sh) ma'lumot bilan ishlab turgan bo'lishi kerak:
 *   pnpm demo:hub   pnpm demo:server   pnpm demo:pos
 * Ishga tushirish:  node scripts/screenshots.mjs [bosqich]
 *   bosqich: main (standart) | offline (tugun to'xtatilgach, kassaning oflayn holati) | fiscal (4311-portdagi "ulanmagan" kassa)
 * Brauzer: tizimdagi Microsoft Edge (playwright-core, alohida brauzer yuklab olinmaydi).
 * Faqat lokal manzillar bilan ishlaydi; kirish ma'lumotlari namoyish seed fayllaridan o'qiladi.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'docs', 'qollanma', 'img');
const NODE = 'http://127.0.0.1:3000';
const HUB = 'http://127.0.0.1:3100';
const POS = 'http://127.0.0.1:4310';
const phase = process.argv[2] ?? 'main';

const seed = readFileSync(join(ROOT, 'apps/server/src/seed.ts'), 'utf8');
const hubSeed = readFileSync(join(ROOT, 'apps/hub/src/seed.ts'), 'utf8');
const cred = (text, key) => {
  const m = text.match(new RegExp(`${key}: \\{ login: '([^']+)', password: '([^']+)' \\}`));
  return { login: m[1], password: m[2] };
};
const OWNER = cred(seed, 'owner');
const CASHIER = cred(seed, 'cashier');
const STOREKEEPER = cred(seed, 'storekeeper');
const OPERATOR = cred(hubSeed, 'operator');
const SUPPORT = cred(hubSeed, 'support');

const j = async (base, method, path, body, auth) => {
  const r = await fetch(`${base}/api${path}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(auth ? { authorization: auth } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(data)}`);
  return data;
};
const dayIso = (offset) => new Date(Date.now() + 5 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const failures = [];
let counter = 0;

async function newPage() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 920 }, deviceScaleFactor: 1.5, locale: 'uz-UZ' });
  return context.newPage();
}
/** Bitta qadam: xato bo'lsa yozib qo'yadi va davom etadi. */
async function step(name, fn) {
  try {
    await fn();
  } catch (err) {
    failures.push(`${name}: ${String(err.message).split('\n')[0]}`);
    console.log('  XATO', name, String(err.message).split('\n')[0]);
  }
}
async function shot(page, app, name) {
  mkdirSync(join(OUT, app), { recursive: true });
  await sleep(350);
  await page.screenshot({ path: join(OUT, app, `${name}.jpg`), type: 'jpeg', quality: 82 });
  counter += 1;
  console.log('  surat', `${app}/${name}`);
}
const field = (page, label) => page.locator('.field', { has: page.locator('.label', { hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }) }).locator('input, select, textarea').first();
const btn = (page, name, exact = true) => page.getByRole('button', { name, exact }).first();
const go = async (page, base, hash) => {
  await page.goto(`${base}/#/${hash}`);
  await sleep(700);
};
/** Kassaning yuqori menyusi (Cheklar / Kassa / Smena) dan band tanlaydi; `item` berilmasa menyu ochiq qoladi. */
const menu = async (page, name, item) => {
  await page.locator('.menu-btn', { hasText: name }).click();
  await sleep(250);
  if (item) {
    await page.getByRole('menuitem', { name: item }).click();
    await sleep(600);
  }
};
const closeModal = async (page) => {
  await page.keyboard.press('Escape');
  await sleep(250);
};
async function login(page, base, c) {
  await page.goto(base);
  await page.waitForSelector('input');
  await page.locator('input').nth(0).fill(c.login);
  await page.locator('input[type=password]').fill(c.password);
}

/* ===================================================================== tayyorgarlik (API) */
// Faqat asosiy bosqichda kerak: boshqa bosqichlarda tugun ataylab to'xtatilgan bo'lishi mumkin.
const main = phase === 'main';
const ownerAuth = main ? `Bearer ${(await j(NODE, 'POST', '/auth/login', OWNER)).token}` : '';
const opAuth = main ? `Bearer ${(await j(HUB, 'POST', '/auth/login', OPERATOR)).token}` : '';
const tenants = main ? (await j(HUB, 'GET', '/tenants', null, opAuth)).items : [];
const tenantId = (name) => tenants.find((t) => t.name.startsWith(name)).id;
const docs = async (kind) => (await j(NODE, 'GET', `/documents?kind=${kind}`, null, ownerAuth)).items;

/* ===================================================================== OPERATOR PANELI */
async function operatorShots() {
  console.log('Operator paneli');
  const page = await newPage();
  const A = 'operator';
  await step('o-login', async () => {
    await login(page, HUB, OPERATOR);
    await shot(page, A, '01-kirish');
    await btn(page, 'Kirish').click();
    await page.waitForSelector('.nav');
    await sleep(800);
    await shot(page, A, '02-umumiy-holat');
  });
  await step('o-tenants', async () => {
    await go(page, HUB, 'dorixonalar');
    await shot(page, A, '03-dorixonalar');
    await field(page, 'Obuna holati').selectOption('restricted');
    await sleep(300);
    await shot(page, A, '04-dorixonalar-filtr');
    await field(page, 'Obuna holati').selectOption('');
    await btn(page, 'Yangi dorixona').click();
    await field(page, 'Tashkilot nomi').fill('Yangi Dorixona MChJ');
    await field(page, 'STIR').fill('309900110');
    await field(page, 'Mas\'ul shaxs').fill('Valiyev Ali');
    await field(page, 'Telefon').fill('+998 90 123 45 67');
    await field(page, 'Manzil').fill('Toshkent sh., Mirobod tumani');
    await shot(page, A, '05-yangi-dorixona');
    await closeModal(page);
  });
  await step('o-detail', async () => {
    await go(page, HUB, `dorixonalar/${tenantId('Namuna Dorixona')}`);
    await sleep(600);
    await shot(page, A, '06-dorixona-tafsiloti');
    await btn(page, 'To\'lov qayd qilish').click();
    await field(page, 'Necha oy uchun').fill('3');
    await field(page, 'Hujjat raqami').fill('P-2026-118');
    await shot(page, A, '07-tolov');
    await closeModal(page);
    await btn(page, 'Obunani to\'xtatish').click();
    await field(page, 'Sabab').fill('Shartnoma shartlari buzilgan');
    await shot(page, A, '08-obunani-toxtatish');
    await closeModal(page);
    await btn(page, 'Tahrirlash').click();
    await shot(page, A, '09-tahrirlash');
    await closeModal(page);
    await btn(page, 'Ma\'lumot nusxasi').click();
    await sleep(500);
    await field(page, 'Jadval').selectOption('products');
    await field(page, 'Ko\'rish sababi').fill('Mijoz murojaati №118: tovar kartochkasi tekshiruvi');
    await btn(page, 'Ko\'rish').click();
    await sleep(1000);
    await shot(page, A, '10-malumot-nusxasi');
    await closeModal(page);
  });
  await step('o-states', async () => {
    await go(page, HUB, `dorixonalar/${tenantId('Yangi Hayot')}`);
    await shot(page, A, '11-ulanmagan-dorixona');
    page.once('dialog', (d) => d.accept());
    await btn(page, 'Ulash kodi').click();
    await sleep(600);
    await shot(page, A, '12-ulash-kodi');
    await closeModal(page);
    await go(page, HUB, `dorixonalar/${tenantId('Tabib Apteka')}`);
    await shot(page, A, '13-cheklangan-dorixona');
    await go(page, HUB, `dorixonalar/${tenantId('Baraka Dorixona')}`);
    await shot(page, A, '14-qolda-toxtatilgan');
    await go(page, HUB, `dorixonalar/${tenantId('Zarafshon')}`);
    await shot(page, A, '15-ikki-tugunli-tarmoq');
    await go(page, HUB, `dorixonalar/${tenantId('Shifo Plus')}`);
    await shot(page, A, '16-tolovlar-tarixi');
  });
  await step('o-plans', async () => {
    await go(page, HUB, 'tariflar');
    await shot(page, A, '17-tariflar');
    await page.locator('tr.clickable', { hasText: 'Standart' }).first().click();
    await shot(page, A, '18-tarif-tahrirlash');
    await closeModal(page);
  });
  await step('o-operators', async () => {
    await go(page, HUB, 'operatorlar');
    await shot(page, A, '19-operatorlar');
    await btn(page, 'Yangi operator').click();
    await field(page, 'F.I.Sh.').fill('Karimova Dilfuza');
    await field(page, 'Login').fill('dilfuza');
    await shot(page, A, '20-yangi-operator');
    await closeModal(page);
    await go(page, HUB, 'jurnal');
    await shot(page, A, '21-harakatlar-jurnali');
  });
  await step('o-support', async () => {
    await btn(page, 'Chiqish').click();
    await login(page, HUB, SUPPORT);
    await btn(page, 'Kirish').click();
    await page.waitForSelector('.nav');
    await go(page, HUB, `dorixonalar/${tenantId('Darmon Farm')}`);
    await shot(page, A, '22-qollab-quvvatlash-roli');
  });
  await page.context().close();
}

/* ===================================================================== BOSHQARUV PANELI */
/** Panelga kiradi va tugunni markaziy serverga ulaydi (ulanmagan va ulangan holat suratlari bilan). */
async function panelEnroll() {
  console.log('Boshqaruv paneli: kirish va markazga ulanish');
  const page = await newPage();
  const A = 'panel';
  await step('p-login', async () => {
    await login(page, NODE, OWNER);
    await shot(page, A, '01-kirish');
    await btn(page, 'Kirish').click();
    await page.waitForSelector('.nav');
    await sleep(900);
  });
  // --- Markazga ulanish (ulanmagan holat → ulash → ulangan holat)
  await step('p-node', async () => {
    await go(page, NODE, 'sozlamalar');
    await btn(page, 'Obuna va ulanish').click();
    await sleep(500);
    const status = await j(NODE, 'GET', '/node/status', null, ownerAuth);
    if (!status.enrolled) {
      const nodeId = (await j(HUB, 'GET', `/tenants/${tenantId('Namuna Dorixona')}`, null, opAuth)).nodes[0].id;
      const { code } = await j(HUB, 'POST', `/nodes/${nodeId}/enroll-code`, null, opAuth);
      await field(page, 'Markaziy server manzili').fill(HUB);
      await field(page, 'Ulash kodi').fill(code);
      await shot(page, A, '60-markazga-ulanmagan');
      await btn(page, 'Ulash').click();
      await sleep(2500);
      await page.waitForSelector('.nav');
      await j(NODE, 'POST', '/node/sync', null, ownerAuth);
      await go(page, NODE, 'sozlamalar');
      await btn(page, 'Obuna va ulanish').click();
      await sleep(600);
    }
    await shot(page, A, '61-obuna-va-ulanish');
  });
  return page;
}

async function panelShots(page) {
  console.log('Boshqaruv paneli');
  const A = 'panel';
  await step('p-dashboard', async () => {
    await go(page, NODE, 'bosh');
    await sleep(500);
    await shot(page, A, '02-bosh-sahifa');
  });
  // --- Kirim
  const receipts = await docs('receipt');
  const byNo = (list, no) => list.find((d) => d.supplierDocNo === no);
  await step('p-receipts', async () => {
    await go(page, NODE, 'kirim');
    await shot(page, A, '03-kirim-royxati');
    await go(page, NODE, `kirim/${byNo(receipts, 'HF-2044').id}`);
    await shot(page, A, '04-kirim-otkazilgan');
    await page.locator('table.lines tbody tr').first().locator('button', { hasText: '/' }).click();
    await shot(page, A, '05-markirovka-kodlari');
    await closeModal(page);
    await go(page, NODE, `kirim/${byNo(receipts, 'HF-3090').id}`);
    await shot(page, A, '06-kirim-qoralama');
    await btn(page, 'O\'tkazish').click();
    await sleep(900);
    await shot(page, A, '07-kirim-xatolari');
    await sleep(4000);
  });
  await step('p-receipt-new', async () => {
    await go(page, NODE, 'kirim/yangi');
    await field(page, 'Yetkazib beruvchi').selectOption({ index: 1 });
    await field(page, 'Yetkazib beruvchi hujjati №').fill('HF-5001');
    const picker = page.getByPlaceholder('Tovar qo\'shish', { exact: false });
    await picker.fill('amoks');
    await sleep(700);
    await shot(page, A, '08-kirim-tovar-qidirish');
    await page.locator('tr.clickable', { hasText: 'Amoksiklav' }).first().dispatchEvent('mousedown');
    await sleep(300);
    const row = page.locator('table.lines tbody tr').first();
    await row.locator('input').nth(0).fill('N2601');
    await row.locator('input[type=date]').fill(dayIso(540));
    await row.locator('input[aria-label="Qadoq"]').fill('10');
    const money = row.locator('input.num:not([type=number])');
    await money.nth(0).fill('62000');
    await money.nth(1).fill('71300');
    await money.nth(2).fill('90000');
    await sleep(400);
    await shot(page, A, '09-kirim-narx-chegarasi');
    await row.getByRole('button', { name: 'Hisobla' }).click();
    await sleep(300);
    await shot(page, A, '10-kirim-narx-hisoblangan');
  });
  // --- EHF
  await step('p-edo', async () => {
    await go(page, NODE, 'ehf');
    await shot(page, A, '11-ehf-royxati');
    await page.locator('tr.clickable', { hasText: 'HF-3102' }).first().click();
    await sleep(800);
    await shot(page, A, '12-ehf-hujjati');
    await btn(page, 'Bog\'lash').click();
    await page.getByPlaceholder('Tovarni qidiring').fill('no-shpa');
    await sleep(800);
    await shot(page, A, '13-ehf-tovarga-boglash');
    await closeModal(page);
    await btn(page, 'JSON faylni yuklash').click();
    await shot(page, A, '14-ehf-json-yuklash');
    await closeModal(page);
    await btn(page, 'Ulanish sozlamalari').click();
    await shot(page, A, '15-ehf-didox-ulanishi');
    await closeModal(page);
  });
  // --- Qoldiq va narxlar
  await step('p-stock', async () => {
    await go(page, NODE, 'qoldiq');
    await shot(page, A, '16-qoldiq');
    await field(page, 'Yaroqlilik muddati').selectOption('30');
    await sleep(600);
    await shot(page, A, '17-qoldiq-muddati-yaqin');
    await page.locator('tr.clickable').first().click();
    await sleep(700);
    await shot(page, A, '18-partiya-narx-va-harakatlar');
    await closeModal(page);
    await field(page, 'Yaroqlilik muddati').selectOption('');
    await field(page, 'Qidiruv').fill('ATsTs');
    await sleep(700);
    await page.locator('tr.clickable').first().click();
    await sleep(700);
    await shot(page, A, '19-bloklangan-seriya');
    await closeModal(page);
  });
  // --- Ko'chirish, hisobdan chiqarish, qaytarish
  await step('p-transfer', async () => {
    const list = await docs('transfer');
    await go(page, NODE, 'kochirish');
    await shot(page, A, '20-kochirish-royxati');
    await go(page, NODE, `kochirish/${list.find((d) => d.status === 'draft').id}`);
    await shot(page, A, '21-kochirish-qoralama');
    await go(page, NODE, 'kochirish/yangi');
    const picker = page.getByPlaceholder('Partiya qo\'shish', { exact: false });
    await picker.fill('ibup');
    await sleep(800);
    await shot(page, A, '22-kochirish-partiya-tanlash');
  });
  await step('p-writeoff', async () => {
    const list = await docs('write_off');
    await go(page, NODE, 'chiqarish');
    await shot(page, A, '23-hisobdan-chiqarish-royxati');
    await go(page, NODE, `chiqarish/${list.find((d) => d.status === 'posted').id}`);
    await shot(page, A, '24-hisobdan-chiqarish-hujjati');
    const ret = await docs('supplier_return');
    await go(page, NODE, 'qaytarish');
    await shot(page, A, '25-qaytarish-royxati');
    await go(page, NODE, `qaytarish/${ret[0].id}`);
    await shot(page, A, '26-qaytarish-hujjati');
  });
  await step('p-inventory', async () => {
    const list = await docs('inventory');
    await go(page, NODE, 'inventarizatsiya');
    await shot(page, A, '27-inventarizatsiya-royxati');
    await btn(page, 'Inventarizatsiyani boshlash').click();
    await shot(page, A, '28-inventarizatsiyani-boshlash');
    await closeModal(page);
    await go(page, NODE, `inventarizatsiya/${list.find((d) => d.status === 'posted').id}`);
    await shot(page, A, '29-inventarizatsiya-natijasi');
    await go(page, NODE, `inventarizatsiya/${list.find((d) => d.status === 'draft').id}`);
    await shot(page, A, '30-inventarizatsiya-sanoq');
  });
  // --- Savdo
  await step('p-sales', async () => {
    await go(page, NODE, 'sotuvlar');
    await field(page, 'Sanadan').fill(dayIso(-13));
    await sleep(900);
    await shot(page, A, '31-cheklar');
    await page.locator('tr.clickable', { hasText: 'Qaytarish' }).first().click();
    await sleep(700);
    await shot(page, A, '32-qaytarish-cheki');
    await closeModal(page);
    await page.locator('tr.clickable', { hasText: 'Sotuv' }).nth(2).click();
    await sleep(700);
    await shot(page, A, '33-chek-tafsiloti');
    await closeModal(page);
  });
  await step('p-reports', async () => {
    await go(page, NODE, 'hisobotlar');
    await field(page, 'Sanadan').fill(dayIso(-13));
    await sleep(900);
    await shot(page, A, '34-hisobot-savdo');
    await btn(page, 'Yalpi foyda').click();
    await sleep(900);
    await shot(page, A, '35-hisobot-yalpi-foyda');
    await btn(page, 'Minimal qoldiqdan past').click();
    await sleep(900);
    await shot(page, A, '36-hisobot-minimal-qoldiq');
    await btn(page, 'Predmet-miqdoriy hisob').click();
    await sleep(900);
    await shot(page, A, '37-hisobot-pmh');
  });
  // --- Ma'lumotnomalar
  await step('p-catalog', async () => {
    await go(page, NODE, 'tovarlar');
    await shot(page, A, '38-tovarlar');
    await field(page, 'Qidiruv').fill('insulin');
    await sleep(700);
    await page.locator('tr.clickable').first().click();
    await shot(page, A, '39-tovar-kartochkasi');
    await closeModal(page);
    await btn(page, 'Yangi tovar').click();
    await shot(page, A, '40-yangi-tovar');
    await closeModal(page);
    await go(page, NODE, 'kontragentlar');
    await shot(page, A, '41-kontragentlar');
    await page.locator('tr.clickable').nth(2).click();
    await shot(page, A, '42-kontragent');
    await closeModal(page);
  });
  // --- Nazorat
  await step('p-control', async () => {
    await go(page, NODE, 'ogohlantirishlar');
    await shot(page, A, '43-ogohlantirishlar');
    await go(page, NODE, 'audit');
    await shot(page, A, '44-harakatlar-jurnali');
  });
  // --- Sozlamalar
  await step('p-settings', async () => {
    await go(page, NODE, 'sozlamalar');
    await shot(page, A, '45-foydalanuvchilar');
    await btn(page, 'Yangi foydalanuvchi').click();
    await field(page, 'F.I.Sh.').fill('Sodiqova Madina');
    await field(page, 'Login').fill('madina');
    await shot(page, A, '46-yangi-foydalanuvchi');
    await closeModal(page);
    await btn(page, 'Kassalar').click();
    await sleep(500);
    await shot(page, A, '47-kassalar');
    await btn(page, 'Yangi kassa').click();
    await shot(page, A, '48-yangi-kassa');
    await closeModal(page);
    await btn(page, 'Filiallar va joylar').click();
    await shot(page, A, '49-filiallar-va-joylar');
    await btn(page, 'Yangi joy').click();
    await shot(page, A, '50-yangi-joy');
    await closeModal(page);
    await btn(page, 'Qoidalar').click();
    await shot(page, A, '51-qoidalar');
  });
  // --- Boshqa rol ko'rinishi
  await step('p-roles', async () => {
    await btn(page, 'Chiqish').click();
    await login(page, NODE, STOREKEEPER);
    await btn(page, 'Kirish').click();
    await page.waitForSelector('.nav');
    await sleep(800);
    await shot(page, A, '52-omborchi-korinishi');
    await btn(page, 'Chiqish').click();
    await login(page, NODE, OWNER);
    await btn(page, 'Kirish').click();
    await page.waitForSelector('.nav');
  });
  return page;
}

/* ===================================================================== KASSA */
async function posShots(panelPage) {
  console.log('Kassa');
  const A = 'kassa';
  // Faollashtirish kodi boshqaruv panelidan olinadi (surati bilan).
  let activation = '';
  await step('k-code', async () => {
    await go(panelPage, NODE, 'sozlamalar');
    await btn(panelPage, 'Kassalar').click();
    await sleep(500);
    await panelPage.locator('tr', { hasText: 'Kassa 1' }).getByRole('button', { name: 'Faollashtirish kodi' }).click();
    await sleep(700);
    activation = (await panelPage.locator('.modal-body div').first().innerText()).trim();
    await shot(panelPage, 'panel', '53-kassa-faollashtirish-kodi');
    await closeModal(panelPage);
  });
  // Kirimdan hali sotilmagan kodlar (har bir qatorning oxirgi kodi): Amoksitsillin (Rx), Ibuprofen, Paratsetamol.
  const receipts = await docs('receipt');
  const lines = (await j(NODE, 'GET', `/documents/${receipts.find((d) => d.supplierDocNo === 'HF-2044').id}`, null, ownerAuth)).lines;
  const lastCode = (name) => lines.find((l) => l.productName.startsWith(name)).codes.at(-1).replace(/\u001d/g, '<GS>');
  const scan = async (page, text) => {
    await page.locator('.scanbox input').fill(text);
    await page.keyboard.press('Enter');
    await sleep(700);
  };
  const search = async (page, text) => {
    await page.locator('.scanbox input').fill(text);
    await sleep(700);
  };

  const page = await newPage();
  await step('k-activate', async () => {
    await page.goto(POS);
    await page.waitForSelector('input');
    await field(page, 'Server manzili').fill(NODE);
    await field(page, 'Faollashtirish kodi').fill(activation);
    await shot(page, A, '01-faollashtirish');
    await btn(page, 'Faollashtirish').click();
    await page.waitForSelector('input[type=password]', { timeout: 20000 });
    await page.locator('input').nth(0).fill(CASHIER.login);
    await page.locator('input[type=password]').fill(CASHIER.password);
    await shot(page, A, '02-kirish');
    await btn(page, 'Kirish').click();
    await page.getByRole('heading', { name: 'Smenani ochish' }).waitFor();
    await page.locator('input.num').fill('300000');
    await shot(page, A, '03-smenani-ochish');
    await btn(page, 'Smenani ochish').click();
    await page.waitForSelector('.scanbox');
    await sleep(800);
    await shot(page, A, '04-ish-joyi');
  });
  await step('k-search', async () => {
    await search(page, 'parats');
    await shot(page, A, '05-qidiruv');
    await search(page, 'ибупро');
    await shot(page, A, '06-qidiruv-kirillcha');
    await page.keyboard.press('Escape');
  });
  await step('k-cart', async () => {
    await scan(page, lastCode('Ibuprofen'));
    await scan(page, lastCode('Amoksitsillin'));
    await search(page, 'panadol');
    await page.keyboard.press('Enter');
    await sleep(700);
    await shot(page, A, '07-savat-tekshiruvlar');
    await page.getByText('Retsept ma\'lumotini kiritish').click();
    await field(page, 'Retsept raqami').fill('R-458812');
    await field(page, 'Shifokor').fill('Dr. Karimov');
    await shot(page, A, '08-retsept');
    await btn(page, 'Saqlash').click();
    await sleep(600);
    // Kodsiz qo'shilgan Panadol olib tashlanadi; Ibuprofen qadoqni bo'lib sotiladi (5 tabletka).
    await page.locator('table tbody tr', { hasText: 'Panadol' }).getByRole('button', { name: 'O\'chirish' }).click();
    await sleep(600);
    const ibu = page.locator('table tbody tr', { hasText: 'Ibuprofen' });
    await ibu.locator('input[aria-label="tabletka"]').fill('5');
    await sleep(500);
    await ibu.locator('input[aria-label="Qadoq"]').fill('0');
    await sleep(700);
    await search(page, 'niqob');
    await page.keyboard.press('Enter');
    await sleep(700);
    await shot(page, A, '09-savat-tayyor');
  });
  await step('k-hold', async () => {
    await btn(page, 'Kechiktirish').click();
    await sleep(800);
    await search(page, 'askorbin');
    await page.keyboard.press('Enter');
    await sleep(600);
    await btn(page, 'Kechiktirilganlar').click();
    await sleep(500);
    await shot(page, A, '10-kechiktirilgan-cheklar');
    await closeModal(page);
    // Joriy xaridorga naqd sotiladi.
    await page.keyboard.press('F9');
    await sleep(500);
    await page.locator('.modal input.num').fill('50000');
    await shot(page, A, '11-tolov-naqd');
    await btn(page, 'Chekni urish').click();
    await sleep(1200);
    await shot(page, A, '12-chek-oddiy');
    await closeModal(page);
    await btn(page, 'Kechiktirilganlar').click();
    await sleep(400);
    await btn(page, 'Davom ettirish').click();
    await sleep(900);
  });
  await step('k-pay', async () => {
    await page.keyboard.press('F9');
    await sleep(500);
    await btn(page, 'Karta').click();
    await field(page, 'Tranzaksiya raqami').fill('412233445566');
    await shot(page, A, '13-tolov-karta');
    await btn(page, 'Aralash').click();
    await field(page, 'Naqd bo\'lmagan summa').fill('30000');
    await sleep(300);
    await shot(page, A, '14-tolov-aralash');
    await btn(page, 'Chekni urish').click();
    await sleep(1200);
    await shot(page, A, '15-chek-retsept-va-markirovka');
    await closeModal(page);
  });
  await step('k-blocked', async () => {
    // Sotilgan kodni qayta skanerlash va bloklangan / muddati o'tgan partiya.
    await scan(page, lastCode('Amoksitsillin'));
    await sleep(400);
    await shot(page, A, '16-sotilgan-kod');
    await btn(page, 'Savatni tozalash').click();
    await sleep(500);
    await sleep(7500); // oldingi xabar yo'qolishini kutamiz
    await search(page, 'ATsTs');
    await page.keyboard.press('Enter');
    await sleep(900);
    await shot(page, A, '17-bloklangan-seriya');
    await btn(page, 'Savatni tozalash').click();
    await sleep(400);
  });
  await step('k-refund', async () => {
    await btn(page, 'Qaytarish').click();
    await field(page, 'Sotuv cheki raqami').fill('2');
    await btn(page, 'Topish').click();
    await sleep(700);
    await page.locator('.modal table tbody tr').first().getByRole('button', { name: 'Hammasi' }).click();
    await shot(page, A, '18-qaytarish');
    await btn(page, 'Qaytarish chekini urish').click();
    await sleep(1200);
    await shot(page, A, '19-qaytarish-cheki');
    await closeModal(page);
  });
  await step('k-journal', async () => {
    await menu(page, 'Cheklar');
    await shot(page, A, '28-menyu-cheklar');
    await page.getByRole('menuitem', { name: 'Cheklar jurnali' }).click();
    await sleep(700);
    await shot(page, A, '29-cheklar-jurnali');
    await page.locator('.modal table tbody tr.clickable').first().click();
    await sleep(600);
    await shot(page, A, '30-chek-tafsiloti');
    await closeModal(page);
  });
  await step('k-shift', async () => {
    await menu(page, 'Smena');
    await shot(page, A, '31-menyu-smena');
    await page.getByRole('menuitem', { name: 'Smena hisoboti (X-hisobot)' }).click();
    await sleep(600);
    await shot(page, A, '20-smena-hisoboti');
    await closeModal(page);
    await menu(page, 'Kassa');
    await shot(page, A, '32-menyu-kassa');
    await page.getByRole('menuitem', { name: 'Naqd pul chiqarish (inkassatsiya)' }).click();
    await sleep(600);
    await page.locator('.modal input.num').fill('200000');
    await btn(page, 'Inkassatsiya').click();
    await shot(page, A, '21-naqd-pul-chiqarish');
    await btn(page, 'Saqlash').click();
    await sleep(800);
    await menu(page, 'Kassa', 'Kassa amallari tarixi');
    await shot(page, A, '33-kassa-amallari');
    await closeModal(page);
    await menu(page, 'Smena', 'Smenalar tarixi');
    await shot(page, A, '34-smenalar-tarixi');
    await closeModal(page);
    await menu(page, 'Smena', 'Smenani yopish…');
    await shot(page, A, '22-smenani-yopish');
    await closeModal(page);
  });
  return page;
}

/* ===================================================================== OBUNA HOLATLARI */
async function licenseShots(panelPage, posPage) {
  console.log('Obuna holatlari');
  const id = tenantId('Namuna Dorixona');
  const setPaid = async (offset) => {
    await j(HUB, 'PATCH', `/tenants/${id}`, { paidUntil: dayIso(offset) }, opAuth);
    await j(NODE, 'POST', '/node/sync', null, ownerAuth);
    await posPage.evaluate(() => fetch('/api/sync', { method: 'POST', credentials: 'same-origin' }));
    await sleep(600);
  };
  await step('l-warning', async () => {
    await setPaid(3);
    await panelPage.reload();
    await panelPage.waitForSelector('.nav');
    await go(panelPage, NODE, 'bosh');
    await shot(panelPage, 'panel', '62-obuna-ogohlantirish');
  });
  await step('l-restricted', async () => {
    await setPaid(-8);
    await panelPage.reload();
    await panelPage.waitForSelector('.nav');
    await go(panelPage, NODE, 'kirim/yangi');
    await btn(panelPage, 'Saqlash').click();
    await sleep(800);
    await shot(panelPage, 'panel', '63-obuna-cheklangan');
    await posPage.reload();
    await posPage.waitForSelector('.topbar');
    await sleep(800);
    await shot(posPage, 'kassa', '23-obuna-ogohlantirishi');
  });
  await step('l-suspended', async () => {
    await setPaid(-30);
    await panelPage.reload();
    await panelPage.waitForSelector('.nav');
    await go(panelPage, NODE, 'sozlamalar');
    await btn(panelPage, 'Obuna va ulanish').click();
    await sleep(600);
    await shot(panelPage, 'panel', '64-obuna-toxtatilgan');
    await posPage.reload();
    await posPage.waitForSelector('.topbar');
    await sleep(800);
    await shot(posPage, 'kassa', '24-obuna-toxtatilgan');
    await go(HUB_PAGE, HUB, `dorixonalar/${id}`);
    await shot(HUB_PAGE, 'operator', '23-muddati-otgan-dorixona');
  });
  await step('l-restore', async () => {
    await setPaid(14);
  });
}

let HUB_PAGE;
if (phase === 'main') {
  const panelPage = await panelEnroll();
  await sleep(1500);
  await operatorShots();
  await panelShots(panelPage);
  const posPage = await posShots(panelPage);
  HUB_PAGE = await newPage();
  await step('o-relogin', async () => {
    await login(HUB_PAGE, HUB, OPERATOR);
    await btn(HUB_PAGE, 'Kirish').click();
    await HUB_PAGE.waitForSelector('.nav');
  });
  await licenseShots(panelPage, posPage);
  // Smenani yopish (oxirida): yopilgan smena xulosasi.
  await step('k-close', async () => {
    await posPage.reload();
    await posPage.waitForSelector('.topbar');
    await sleep(600);
    await menu(posPage, 'Smena', 'Smenani yopish…');
    await posPage.locator('.modal input.num').fill('199000');
    await posPage.locator('.modal-foot').getByRole('button', { name: 'Smenani yopish' }).click();
    await sleep(900);
    await shot(posPage, 'kassa', '25-smena-yopildi');
  });
} else if (phase === 'offline') {
  // Tugun to'xtatilgan: kassa oflayn ishlaydi va cheklarni navbatda saqlaydi.
  const page = await newPage();
  await step('k-offline', async () => {
    await page.goto(POS);
    await page.waitForSelector('.topbar, input');
    await sleep(600);
    if (await page.locator('input[type=password]').count()) {
      await page.locator('input').nth(0).fill(CASHIER.login);
      await page.locator('input[type=password]').fill(CASHIER.password);
      await btn(page, 'Kirish').click();
      await sleep(900);
    }
    if (await page.getByRole('heading', { name: 'Smenani ochish' }).count()) {
      await btn(page, 'Smenani ochish').click();
      await page.waitForSelector('.scanbox');
    }
    await page.evaluate(() => fetch('/api/sync', { method: 'POST', credentials: 'same-origin' }));
    await page.locator('.scanbox input').fill('niqob');
    await sleep(700);
    await page.keyboard.press('Enter');
    await sleep(600);
    await page.keyboard.press('F9');
    await sleep(400);
    await btn(page, 'Chekni urish').click();
    await sleep(1000);
    await closeModal(page);
    await page.reload();
    await page.waitForSelector('.topbar');
    await sleep(800);
    await shot(page, 'kassa', '26-oflayn-rejim');
  });
} else if (phase === 'fiscal') {
  const page = await newPage();
  await step('k-fiscal', async () => {
    await page.goto('http://127.0.0.1:4311');
    await page.waitForSelector('input');
    await page.locator('input').nth(0).fill(CASHIER.login);
    await page.locator('input[type=password]').fill(CASHIER.password);
    await btn(page, 'Kirish').click();
    await sleep(1000);
    if (await page.getByRole('heading', { name: 'Smenani ochish' }).count()) {
      await btn(page, 'Smenani ochish').click();
      await sleep(800);
    }
    await page.locator('.scanbox input').fill('niqob');
    await sleep(700);
    await page.keyboard.press('Enter');
    await sleep(700);
    await shot(page, 'kassa', '27-fiskal-modul-ulanmagan');
  });
}

await browser.close();
console.log(`\nJami suratlar: ${counter}. Xatolar: ${failures.length}`);
for (const f of failures) console.log(' -', f);
process.exit(failures.length ? 1 : 0);
