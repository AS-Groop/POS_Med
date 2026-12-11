/**
 * NAMOYISH ma'lumotlari. Faqat `pnpm demo:server` uchun: haqiqiy bazaga hech qachon yuklanmaydi.
 * Tovar nomlari tanish xalqaro nomlarga asoslangan, lekin ishlab chiqaruvchilar, narxlar, MXIK kodlari,
 * shtrix-kodlar va markirovka kodlari O'YLAB TOPILGAN — rasmiy ma'lumotnomalarga mos kelmaydi.
 *
 * Maqsad — dasturning barcha holatlarini ko'rsatish: muddati o'tgan va yaqin partiyalar, bloklangan seriya,
 * turli joylar, barcha hujjat turlari va holatlari, ikki haftalik savdo tarixi (qaytarishlar, aralash to'lovlar,
 * oflayn cheklar), ogohlantirishlar, EHF hujjatlari, barcha rollar.
 *
 * Hammasi ilovaning o'z API si orqali yaratiladi (tekshiruvlar ham ishlaydi). Kirish ma'lumotlari faqat namoyish uchun.
 */
import { randomUUID } from 'node:crypto';
import { type Payment, type PosEvent, type PosSale, computeReceipt, refundAmount, vatIncluded } from '@pos-med/domain';
import { hashPassword } from '@pos-med/domain/node';
import type { App } from './http.ts';
import { randomToken } from './security.ts';

export const DEMO = {
  owner: { login: 'egasi', password: 'Namoyish-2026' },
  manager: { login: 'mudir', password: 'Mudir-2026' },
  cashier: { login: 'kassir', password: 'kassir-2026' },
  cashier2: { login: 'kassir2', password: 'kassir-2026' },
  storekeeper: { login: 'omborchi', password: 'ombor-2026' },
  accountant: { login: 'buxgalter', password: 'buxgalter-2026' },
  viewer: { login: 'kuzatuvchi', password: 'kuzatuv-2026' },
} as const;

const GS = '\u001d';
const DAY = 86_400_000;

function gtin14(base13: string): string {
  const digits = base13.split('').map(Number).reverse();
  const total = digits.reduce((a, d, i) => a + d * (i % 2 === 0 ? 3 : 1), 0);
  return base13 + String((10 - (total % 10)) % 10);
}

/** Qayta takrorlanadigan "tasodifiy" sonlar: namoyish har safar bir xil chiqadi. */
function prng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Toshkent vaqti bo'yicha sana (bugundan `offset` kun). */
const dayIso = (offset: number): string => new Date(Date.now() + 5 * 3_600_000 + offset * DAY).toISOString().slice(0, 10);
const at = (date: string, time: string): string => `${date}T${time}+05:00`;

interface P {
  name: string; inn: string; form: string; dose: string; maker: string; unit: string; pack: number;
  div?: boolean; rx?: boolean; marked?: boolean; base: number; controlled?: 'narcotic' | 'psychotropic' | 'potent';
  storage?: 'cool' | 'fridge'; vat0?: boolean; min?: number; referent?: number;
}
const p = (name: string, inn: string, form: string, dose: string, maker: string, unit: string, pack: number, base: number, o: Partial<P> = {}): P =>
  ({ name, inn, form, dose, maker, unit, pack, base, marked: true, ...o });

// base — baza narx (1 qadoq, QQSsiz, so'mda). Kirim va sotuv narxi shundan hisoblanadi.
const PRODUCTS: P[] = [
  // --- Antibiotiklar va boshqa retsept dorilari
  p('Amoksiklav 625 mg №14', 'Amoksitsillin + klavulan kislotasi', 'tabletka', '625 mg', 'Namuna Farm', 'tabletka', 14, 62000, { rx: true, min: 28 }),
  p('Amoksitsillin 500 mg №20', 'Amoksitsillin', 'kapsula', '500 mg', 'Sinov Pharm', 'kapsula', 20, 14000, { rx: true, div: true }),
  p('Azitromitsin 500 mg №3', 'Azitromitsin', 'kapsula', '500 mg', 'Namuna Farm', 'kapsula', 3, 21000, { rx: true, referent: 32000 }),
  p('Sumamed 500 mg №3', 'Azitromitsin', 'tabletka', '500 mg', 'Misol Healthcare', 'tabletka', 3, 58000, { rx: true }),
  p('Seftriakson 1 g №1', 'Seftriakson', 'in\'eksiya uchun kukun', '1 g', 'Namuna Farm', 'flakon', 1, 9500, { rx: true, min: 20 }),
  p('Siprofloksatsin 500 mg №10', 'Siprofloksatsin', 'tabletka', '500 mg', 'Sinov Pharm', 'tabletka', 10, 12500, { rx: true, div: true }),
  p('Levofloksatsin 500 mg №5', 'Levofloksatsin', 'tabletka', '500 mg', 'Namuna Farm', 'tabletka', 5, 33000, { rx: true }),
  p('Metronidazol 250 mg №20', 'Metronidazol', 'tabletka', '250 mg', 'Sinov Pharm', 'tabletka', 20, 6500, { rx: true, div: true }),
  p('Flukonazol 150 mg №1', 'Flukonazol', 'kapsula', '150 mg', 'Namuna Farm', 'kapsula', 1, 8000, { rx: true }),
  // --- Yurak-qon tomir, qand kasalligi
  p('Enalapril 10 mg №20', 'Enalapril', 'tabletka', '10 mg', 'Sinov Pharm', 'tabletka', 20, 7500, { rx: true, div: true, min: 40 }),
  p('Amlodipin 5 mg №30', 'Amlodipin', 'tabletka', '5 mg', 'Namuna Farm', 'tabletka', 30, 11000, { rx: true, div: true }),
  p('Bisoprolol 5 mg №30', 'Bisoprolol', 'tabletka', '5 mg', 'Misol Healthcare', 'tabletka', 30, 24000, { rx: true, div: true }),
  p('Lozartan 50 mg №30', 'Lozartan', 'tabletka', '50 mg', 'Namuna Farm', 'tabletka', 30, 27000, { rx: true }),
  p('Atorvastatin 20 mg №30', 'Atorvastatin', 'tabletka', '20 mg', 'Misol Healthcare', 'tabletka', 30, 41000, { rx: true }),
  p('Kardiomagnil 75 mg №30', 'Atsetilsalitsil kislotasi + magniy gidroksid', 'tabletka', '75 mg', 'Misol Healthcare', 'tabletka', 30, 23000, {}),
  p('Metformin 850 mg №30', 'Metformin', 'tabletka', '850 mg', 'Sinov Pharm', 'tabletka', 30, 19000, { rx: true, div: true }),
  p('Insulin glargin 100 TB/ml 3 ml №5', 'Insulin glargin', 'in\'eksiya uchun eritma', '100 TB/ml', 'Namuna Biotech', 'shprits-ruchka', 5, 310000, { rx: true, div: true, storage: 'fridge', min: 10 }),
  p('Insulin aspart 100 TB/ml 3 ml №5', 'Insulin aspart', 'in\'eksiya uchun eritma', '100 TB/ml', 'Namuna Biotech', 'shprits-ruchka', 5, 285000, { rx: true, div: true, storage: 'fridge' }),
  // --- Nazoratdagi dorilar (predmet-miqdoriy hisob)
  p('Tramadol 50 mg №20', 'Tramadol', 'kapsula', '50 mg', 'Namuna Farm', 'kapsula', 20, 34000, { rx: true, controlled: 'potent' }),
  p('Morfin 10 mg/ml 1 ml №10', 'Morfin', 'in\'eksiya uchun eritma', '10 mg/ml', 'Namuna Farm', 'ampula', 10, 96000, { rx: true, controlled: 'narcotic' }),
  p('Diazepam 5 mg №20', 'Diazepam', 'tabletka', '5 mg', 'Sinov Pharm', 'tabletka', 20, 15500, { rx: true, controlled: 'psychotropic' }),
  p('Fenobarbital 100 mg №10', 'Fenobarbital', 'tabletka', '100 mg', 'Sinov Pharm', 'tabletka', 10, 7200, { rx: true, controlled: 'psychotropic' }),
  p('Klonidin 0,15 mg №50', 'Klonidin', 'tabletka', '0,15 mg', 'Namuna Farm', 'tabletka', 50, 18500, { rx: true, controlled: 'potent' }),
  // --- Retseptsiz: og'riq, shamollash, oshqozon
  p('Paratsetamol 500 mg №10', 'Paratsetamol', 'tabletka', '500 mg', 'Sinov Pharm', 'tabletka', 10, 2500, { div: true, min: 200 }),
  p('Panadol 500 mg №12', 'Paratsetamol', 'tabletka', '500 mg', 'Misol Healthcare', 'tabletka', 12, 11000, { div: true }),
  p('Ibuprofen 400 mg №20', 'Ibuprofen', 'tabletka', '400 mg', 'Sinov Pharm', 'tabletka', 20, 9000, { div: true, min: 100 }),
  p('Nurofen 200 mg №24', 'Ibuprofen', 'tabletka', '200 mg', 'Misol Healthcare', 'tabletka', 24, 26000, { div: true }),
  p('Sitramon №10', 'Atsetilsalitsil kislotasi + paratsetamol + kofein', 'tabletka', '', 'Sinov Pharm', 'tabletka', 10, 2800, { div: true }),
  p('Analgin 500 mg №10', 'Metamizol natriy', 'tabletka', '500 mg', 'Sinov Pharm', 'tabletka', 10, 2200, { div: true }),
  p('No-shpa 40 mg №24', 'Drotaverin', 'tabletka', '40 mg', 'Misol Healthcare', 'tabletka', 24, 21000, { div: true }),
  p('Drotaverin 40 mg №20', 'Drotaverin', 'tabletka', '40 mg', 'Sinov Pharm', 'tabletka', 20, 6000, { div: true }),
  p('Omeprazol 20 mg №30', 'Omeprazol', 'kapsula', '20 mg', 'Namuna Farm', 'kapsula', 30, 13500, { div: true }),
  p('Mezim forte №20', 'Pankreatin', 'tabletka', '', 'Misol Healthcare', 'tabletka', 20, 17500, { div: true }),
  p('Smekta 3 g №10', 'Dioktaedrik smektit', 'kukun', '3 g', 'Misol Healthcare', 'paket', 10, 24000, { div: true }),
  p('Loperamid 2 mg №10', 'Loperamid', 'kapsula', '2 mg', 'Sinov Pharm', 'kapsula', 10, 3500, {}),
  p('Faollashtirilgan ko\'mir 250 mg №10', 'Faollashtirilgan ko\'mir', 'tabletka', '250 mg', 'Sinov Pharm', 'tabletka', 10, 1500, { min: 50 }),
  p('Loratadin 10 mg №10', 'Loratadin', 'tabletka', '10 mg', 'Sinov Pharm', 'tabletka', 10, 4200, {}),
  p('Setirizin 10 mg №20', 'Setirizin', 'tabletka', '10 mg', 'Namuna Farm', 'tabletka', 20, 9800, { div: true }),
  p('Ambroksol 30 mg №20', 'Ambroksol', 'tabletka', '30 mg', 'Sinov Pharm', 'tabletka', 20, 6800, { div: true }),
  p('ATsTs 200 mg №20', 'Atsetilsistein', 'shipuchka tabletka', '200 mg', 'Misol Healthcare', 'tabletka', 20, 29000, {}),
  p('Ksilometazolin 0,1% 10 ml', 'Ksilometazolin', 'burun tomchisi', '0,1%', 'Namuna Farm', 'flakon', 1, 7000, { min: 15 }),
  p('Oksolin malhami 0,25% 10 g', 'Oksolin', 'malham', '0,25%', 'Sinov Pharm', 'tuba', 1, 4800, {}),
  p('Bifidumbakterin №10', 'Bifidobakteriyalar', 'liofilizat', '5 doza', 'Namuna Biotech', 'flakon', 10, 16000, { storage: 'fridge', div: true }),
  // --- Vitaminlar va QQSsiz tovarlar
  p('Askorbin kislotasi 500 mg №20', 'Askorbin kislotasi', 'tabletka', '500 mg', 'Misol Healthcare', 'tabletka', 20, 12000, { marked: false }),
  p('Vitamin D3 2000 TB №60', 'Kolekalsiferol', 'kapsula', '2000 TB', 'Misol Healthcare', 'kapsula', 60, 54000, { marked: false }),
  p('Magniy B6 №50', 'Magniy laktat + piridoksin', 'tabletka', '', 'Namuna Farm', 'tabletka', 50, 38000, { marked: false }),
  p('Bolalar uchun sharbat 100 ml (paratsetamol)', 'Paratsetamol', 'sharbat', '120 mg/5 ml', 'Sinov Pharm', 'flakon', 1, 13000, { storage: 'cool' }),
  // --- Tibbiy buyumlar (markirovkasiz)
  p('Tibbiy niqob №50', '', 'tibbiy buyum', '', 'Namuna Med', 'dona', 50, 20000, { marked: false, div: true, min: 100 }),
  p('Shprits 5 ml №10', '', 'tibbiy buyum', '5 ml', 'Namuna Med', 'dona', 10, 6000, { marked: false, div: true }),
  p('Bint steril 7x14 sm', '', 'tibbiy buyum', '', 'Namuna Med', 'dona', 1, 3500, { marked: false, vat0: true }),
  p('Termometr elektron', '', 'tibbiy buyum', '', 'Namuna Med', 'dona', 1, 42000, { marked: false }),
  p('Glyukometr test-tasmalari №50', '', 'tibbiy buyum', '', 'Namuna Med', 'dona', 50, 145000, { marked: false }),
];

/** Narxlar tiyinda: kirim = baza × 1,15 (QQS bilan); sotuv — Rx uchun chegaradan past, qolganiga 30% ustama. */
/**
 * Namoyish tovarlarining distribyutor prays-listi uchun ma'lumoti (markaz namoyishi — apps/hub/src/seed.ts ishlatadi):
 * nomi, ishlab chiqaruvchi, shtrix-kod va MXIK aynan shu tugundagi kartochkalar bilan bir xil, narx — kirim narxi (tiyin).
 */
export function demoPriceCatalog(): { name: string; maker: string; gtin: string; mxik: string; purchase: number }[] {
  return PRODUCTS.map((x, i) => ({
    name: x.name, maker: x.maker, gtin: gtin14(`047800010${String(i + 1).padStart(4, '0')}`), mxik: `0300400${String(i + 1).padStart(4, '0')}000000`, purchase: prices(x).purchase,
  }));
}

function prices(x: P) {
  const base = x.base * 100;
  const purchase = Math.round((x.base * 1.15) / 100) * 100 * 100;
  const retail = x.rx ? Math.floor((x.base * 1.33) / 100) * 100 * 100 : Math.ceil((x.base * 1.15 * 1.3) / 100) * 100 * 100;
  return { base, purchase, retail };
}

interface BatchState {
  id: string; productIdx: number; series: string; expiry: string; price: number;
  /** Savdo zalidagi sotilmagan to'liq qadoq kodlari va ochilgan qadoq. */
  codes: string[]; opened: { code: string; left: number } | null; saleUnits: number; blocked?: boolean;
}

export async function seedDemo(app: App): Promise<{ seeded: boolean }> {
  const existing = (await app.db.query<{ n: number }>('select count(*)::int as n from organizations')).rows[0]!.n;
  if (existing > 0) return { seeded: false };

  let token = '';
  const call = async <T = any>(method: string, url: string, body?: unknown, auth?: string): Promise<T> => {
    const res = await app.http.inject({ method: method as 'GET', url, payload: body as object, headers: auth ? { authorization: auth } : token ? { authorization: `Bearer ${token}` } : {} });
    if (res.statusCode >= 300) throw new Error(`Namoyish ma'lumotini yuklashda xato: ${method} ${url} → ${res.body}`);
    return JSON.parse(res.body) as T;
  };
  const rnd = prng(20261127);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)]!;
  const today = dayIso(0);

  /* ------------------------------------------------------------ tashkilot, xodimlar, kassalar */
  const setup = await call('POST', '/setup', {
    orgName: 'Namuna Dorixona MChJ', tin: '300000001', vatPayer: true, branchName: 'Markaziy filial', branchAddress: 'Toshkent sh., Namuna ko\'chasi 1',
    ownerLogin: DEMO.owner.login, ownerName: 'Karimov Anvar (egasi)', ownerPassword: DEMO.owner.password,
  });
  const branchId: string = setup.branchId;
  token = (await call('POST', '/auth/login', DEMO.owner)).token;
  await call('POST', '/locations', { branchId, name: 'Sovutgich', kind: 'fridge' });
  const { locations } = await call<{ locations: { id: string; kind: string }[] }>('GET', '/branches');
  const loc = Object.fromEntries(locations.map((l) => [l.kind, l.id])) as Record<'sale' | 'storage' | 'quarantine' | 'fridge', string>;

  // Namoyish parollari eslab qolish oson bo'lishi uchun loginga o'xshash — API bunday parolni rad etadi (X5). Shuning uchun xodim
  // tasodifiy parol bilan yaratiladi, namoyish parolining xeshi esa faqat shu yerda, to'g'ridan-to'g'ri bazaga yoziladi.
  const { db } = app;
  const user = async (creds: { login: string; password: string }, fullName: string, role: string, branch = true) => {
    const id = (await call('POST', '/users', { login: creds.login, password: randomToken(), fullName, role, branchId: branch ? branchId : null })).id as string;
    await db.query('update users set password_hash = $2 where id = $1', [id, hashPassword(creds.password)]);
    return id;
  };
  await user(DEMO.manager, 'Yusupova Malika (mudir)', 'manager', false);
  const cashier1 = await user(DEMO.cashier, 'Toshmatova Dilnoza', 'pharmacist');
  const cashier2 = await user(DEMO.cashier2, 'Rahimov Jasur', 'pharmacist');
  await user(DEMO.storekeeper, 'Ergashev Bobur (omborchi)', 'storekeeper');
  await user(DEMO.accountant, 'Nazarova Gulnora (buxgalter)', 'accountant', false);
  await user(DEMO.viewer, 'Kuzatuvchi (faqat ko\'rish)', 'viewer', false);
  const former = await user({ login: 'sobiq', password: 'sobiq-kassir-1' }, 'Aliyev Sardor (ishdan ketgan)', 'pharmacist');
  await call('PATCH', `/users/${former}`, { active: false });

  await call('POST', '/registers', { branchId, name: 'Kassa 1', saleLocationId: loc.sale, quarantineLocationId: loc.quarantine });
  const register2 = (await call('POST', '/registers', { branchId, name: 'Kassa 2', saleLocationId: loc.sale, quarantineLocationId: loc.quarantine })).id as string;

  const partner = async (name: string, tin: string, extra: object = {}) => (await call('POST', '/partners', { name, tin, ...extra })).id as string;
  const partners = [
    await partner('Namuna Farm Savdo MChJ', '300000002', { address: 'Toshkent sh., Sergeli tumani', phone: '+998 71 000 00 02', vatCode: '326000000002' }),
    await partner('Sinov Pharm Distribyutsiya MChJ', '300000003', { address: 'Toshkent vil., Zangiota tumani', phone: '+998 71 000 00 03' }),
    await partner('Misol Healthcare Trade MChJ', '300000004', { address: 'Samarqand sh.', phone: '+998 66 000 00 04', bankAccount: '20208000000000000004', bankMfo: '00444' }),
    await partner('Namuna Med Ta\'minot MChJ', '300000005', { address: 'Toshkent sh., Yunusobod tumani' }),
  ];
  const oldPartner = await partner('Eski Ta\'minotchi XK (ishlamaydi)', '300000006');
  await call('PUT', `/partners/${oldPartner}`, { name: 'Eski Ta\'minotchi XK (ishlamaydi)', tin: '300000006', active: false });

  /* ------------------------------------------------------------ tovarlar */
  const gtins: string[] = [];
  const productIds: string[] = [];
  for (const [i, x] of PRODUCTS.entries()) {
    const gtin = gtin14(`047800010${String(i + 1).padStart(4, '0')}`);
    gtins.push(gtin);
    const pr = prices(x);
    const created = await call('POST', '/products', {
      tradeName: x.name, inn: x.inn || null, form: x.form, dosage: x.dose || null, manufacturer: x.maker, country: 'O\'zbekiston (namuna)',
      mxikCode: `0300400${String(i + 1).padStart(4, '0')}000000`, packageCode: String(1500000 + i), unitName: x.unit, packSize: x.pack,
      divisible: Boolean(x.div) && x.pack > 1, vatRateBp: x.vat0 ? 0 : 1200, rx: Boolean(x.rx), marked: Boolean(x.marked), controlled: x.controlled ?? 'none',
      storage: x.storage ?? 'room', minStockUnits: x.min ?? 0, referentPrice: x.referent ? x.referent * 100 : x.rx && i % 4 === 0 ? Math.round((pr.retail * 1.15) / 10000) * 10000 : null, barcodes: [gtin],
    });
    productIds.push(created.id);
  }
  // Sotuvdan olingan tovar (faol emas) — ro'yxatda alohida belgi bilan ko'rinadi.
  const retired = await call('POST', '/products', { tradeName: 'Validol 60 mg №10 (sotuvdan olingan)', inn: 'Mentol + izovalerian kislotasi', packSize: 10, mxikCode: '03004009990000000', packageCode: '1599999', marked: false });
  await call('PUT', `/products/${retired.id}`, { tradeName: 'Validol 60 mg №10 (sotuvdan olingan)', inn: 'Mentol + izovalerian kislotasi', packSize: 10, mxikCode: '03004009990000000', packageCode: '1599999', marked: false, active: false });

  /* ------------------------------------------------------------ kirimlar */
  let serial = 0;
  const codesOf = new Map<string, string[]>(); // "tovarIndeksi|seriya" → kodlar
  const makeCodes = (idx: number, series: string, expiry: string, packs: number): string[] => {
    if (!PRODUCTS[idx]!.marked) return [];
    const yymmdd = expiry.slice(2).replace(/-/g, '');
    const list = Array.from({ length: packs }, () => `01${gtins[idx]}17${yymmdd}21D${String((serial += 1)).padStart(9, '0')}${GS}91EE06${GS}92bmFtb3lpc2g=`);
    codesOf.set(`${idx}|${series}`, list);
    return list;
  };
  const receiptLine = (idx: number, series: string, expiry: string, packs: number, priceFactor = 1) => {
    const x = PRODUCTS[idx]!;
    const pr = prices(x);
    return {
      productId: productIds[idx]!, series, expiryDate: expiry, units: packs * x.pack, basePrice: Math.round(pr.base * priceFactor), purchasePrice: Math.round((pr.purchase * priceFactor) / 100) * 100,
      retailPrice: x.rx ? Math.floor((pr.base * priceFactor * 1.33) / 10000) * 10000 : Math.round((pr.retail * priceFactor) / 10000) * 10000, certificateNo: `SS-${1000 + idx}`,
      codes: makeCodes(idx, series, expiry, packs),
    };
  };
  const receipt = async (daysAgo: number, location: string, partnerId: string, docNo: string, lines: object[], post = true) => {
    const date = dayIso(-daysAgo);
    const doc = await call('POST', '/documents', { kind: 'receipt', branchId, docDate: date, locationId: location, partnerId, supplierDocNo: docNo, supplierDocDate: date, lines });
    if (post) await call('POST', `/documents/${doc.id}/post`);
    return doc.id as string;
  };

  // 1) Asosiy kirim 75 kun oldin zaxira omborga: barcha tovarlar, uzoq muddatli partiyalar.
  const mainSeries = (idx: number) => `A${String(idx + 1).padStart(2, '0')}25`;
  const mainPacks = (idx: number) => (PRODUCTS[idx]!.base > 90000 ? 8 : PRODUCTS[idx]!.base > 30000 ? 16 : 30);
  const half = Math.ceil(PRODUCTS.length / 2);
  await receipt(75, loc.storage, partners[0]!, 'HF-1001', PRODUCTS.slice(0, half).map((_x, i) => receiptLine(i, mainSeries(i), dayIso(380 + (i * 37) % 500), mainPacks(i))));
  await receipt(74, loc.storage, partners[1]!, 'HF-2001', PRODUCTS.slice(half).map((_x, k) => receiptLine(half + k, mainSeries(half + k), dayIso(400 + (k * 53) % 450), mainPacks(half + k))));

  // 2) 60 kun oldin savdo zaliga: muddati qisqa partiyalar (bugunga kelib o'tgan, 30/60/90 kun ichida tugaydigan).
  const short: [number, number][] = [[23, -12], [27, -3], [28, 4], [25, 11], [30, 24], [36, 43], [33, 58], [38, 71], [31, 86], [0, 19], [9, 37]];
  await receipt(60, loc.sale, partners[2]!, 'HF-3001', short.map(([idx, days]) => receiptLine(idx, `Q${String(idx + 1).padStart(2, '0')}24`, dayIso(days), 14)));

  // 3) 30 kun oldin savdo zaliga: ikkinchi partiyalar (yangi narx bilan).
  const second = [1, 5, 7, 10, 15, 23, 25, 29, 31, 37, 38, 43, 47, 48];
  await receipt(30, loc.sale, partners[1]!, 'HF-2044', second.map((idx) => receiptLine(idx, `B${String(idx + 1).padStart(2, '0')}25`, dayIso(600 + idx * 5), 10, 1.04)));

  // 4) 3 kun oldin zaxira omborga: yangi kelgan tovar.
  await receipt(3, loc.storage, partners[0]!, 'HF-1077', [0, 2, 4, 13, 16, 19, 34].map((idx) => receiptLine(idx, `C${String(idx + 1).padStart(2, '0')}26`, dayIso(700 + idx * 3), 12, 1.06)));

  /* ------------------------------------------------------------ zaxiradan savdo zaliga ko'chirish */
  type StockRow = { batchId: string; productId: string; series: string; expiryDate: string; units: number; retailPrice: number; locationId: string; blocked: boolean };
  const stockAt = async (locationId: string) => (await call<{ items: StockRow[] }>('GET', `/stock?locationId=${locationId}&limit=2000`)).items;
  const idxOf = new Map(productIds.map((id, i) => [id, i]));

  const storage = await stockAt(loc.storage);
  const moved = new Map<string, string[]>(); // batchId → savdo zaliga o'tgan kodlar
  const transferLines = storage
    .filter((s) => s.series.startsWith('A'))
    .map((s) => {
      const idx = idxOf.get(s.productId)!;
      const x = PRODUCTS[idx]!;
      const packs = Math.floor((s.units / x.pack) * 0.6);
      const codes = (codesOf.get(`${idx}|${s.series}`) ?? []).slice(0, packs);
      moved.set(s.batchId, codes);
      return { productId: s.productId, batchId: s.batchId, units: packs * x.pack, codes };
    });
  const transfer = await call('POST', '/documents', { kind: 'transfer', branchId, docDate: dayIso(-73), locationId: loc.storage, toLocationId: loc.sale, note: 'Savdo zalini to\'ldirish', lines: transferLines });
  await call('POST', `/documents/${transfer.id}/post`);

  // Sovuq zanjir tovarlarining zaxirasi sovutgichga.
  const fridgeLines = (await stockAt(loc.storage)).filter((s) => PRODUCTS[idxOf.get(s.productId)!]!.storage === 'fridge' && s.series.startsWith('A')).map((s) => {
    const idx = idxOf.get(s.productId)!;
    const used = moved.get(s.batchId)?.length ?? 0;
    const codes = (codesOf.get(`${idx}|${s.series}`) ?? []).slice(used);
    return { productId: s.productId, batchId: s.batchId, units: s.units, codes };
  });
  const toFridge = await call('POST', '/documents', { kind: 'transfer', branchId, docDate: dayIso(-73), locationId: loc.storage, toLocationId: loc.fridge, note: 'Sovuq zanjir: sovutgichga', lines: fridgeLines });
  await call('POST', `/documents/${toFridge.id}/post`);

  /* ------------------------------------------------------------ narx o'zgarishlari va seriyani bloklash */
  const sale0 = await stockAt(loc.sale);
  const find = (idx: number, prefix: string) => sale0.find((s) => s.productId === productIds[idx] && s.series.startsWith(prefix));
  for (const [idx, prefix, factor, reason] of [[25, 'Q', 0.9, 'Muddati yaqin: narx tushirildi'], [43, 'A', 1.05, 'Yetkazib beruvchi narxi oshdi'], [47, 'A', 0.95, 'Aksiya']] as const) {
    const b = find(idx, prefix);
    if (b) await call('PATCH', `/batches/${b.batchId}/price`, { retailPrice: Math.round((b.retailPrice * factor) / 10000) * 10000, reason });
  }
  // Chaqirib olingan seriya: regulyator xati bo'yicha bloklangan.
  await call('POST', '/recalls', { productId: productIds[39], series: mainSeries(39), blocked: true, reason: 'Regulyator xati №15: sifat nazoratidan o\'tmagan seriya' });

  /* ------------------------------------------------------------ savdo tarixi (Kassa 2 orqali, 14 kun) */
  const { code: activation } = await call('POST', `/registers/${register2}/activation-code`);
  const regAuth = `Register ${(await call('POST', '/pos/activate', { code: activation, appVersion: '0.1.0' }, 'none')).token}`;

  const batches: BatchState[] = (await stockAt(loc.sale)).map((s) => {
    const idx = idxOf.get(s.productId)!;
    const codes = s.series.startsWith('A') ? [...(moved.get(s.batchId) ?? [])] : [...(codesOf.get(`${idx}|${s.series}`) ?? [])];
    return { id: s.batchId, productIdx: idx, series: s.series, expiry: s.expiryDate, price: s.retailPrice, codes, opened: null, saleUnits: s.units, blocked: s.blocked };
  });
  const sellable = (date: string) => batches.filter((b) => !b.blocked && b.expiry >= date && b.saleUnits > 0);
  const fefo = (idx: number, date: string) => sellable(date).filter((b) => b.productIdx === idx).sort((a, b) => a.expiry.localeCompare(b.expiry))[0];

  const events: PosEvent[] = [];
  const done: { sale: PosSale; day: number }[] = [];
  let number = 0;
  const popular = [23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 35, 36, 37, 38, 40, 43, 47, 48];

  for (let day = 13; day >= 0; day -= 1) {
    const date = dayIso(-day);
    const shiftId = randomUUID();
    const cashierId = day % 3 === 0 ? cashier2 : cashier1;
    const opening = 300_000_00;
    events.push({ kind: 'shift_opened', id: randomUUID(), shiftId, cashierId, at: at(date, '08:55:00'), openingCash: opening });
    let cash = opening;
    const count = day === 0 ? 5 : 7 + Math.floor(rnd() * 8);

    for (let n = 0; n < count; n += 1) {
      const minutes = 9 * 60 + Math.floor(((n + rnd() * 0.8) / count) * (day === 0 ? 180 : 660));
      const time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:${String(Math.floor(rnd() * 60)).padStart(2, '0')}`;
      const lineCount = 1 + Math.floor(rnd() * 3);
      const lines: PosSale['lines'] = [];
      const inputs: Parameters<typeof computeReceipt>[0][number][] = [];
      const used = new Set<number>();
      for (let l = 0; l < lineCount; l += 1) {
        const idx = rnd() < 0.7 ? pick(popular) : Math.floor(rnd() * PRODUCTS.length);
        if (used.has(idx)) continue;
        const b = fefo(idx, date);
        const x = PRODUCTS[idx]!;
        if (!b) continue;
        const divisible = Boolean(x.div) && x.pack > 1;
        let units = divisible && rnd() < 0.3 ? 1 + Math.floor(rnd() * Math.min(x.pack - 1, 10)) : x.pack * (rnd() < 0.85 ? 1 : 2);
        const codes: string[] = [];
        if (x.marked) {
          if (units < x.pack) {
            // Qisman sotuv: ochilgan qadoqdan, yetmasa yangi qadoq ochiladi.
            if (b.opened && b.opened.left >= units) {
              codes.push(b.opened.code);
              b.opened.left -= units;
              if (b.opened.left === 0) b.opened = null;
            } else if (!b.opened && b.codes.length > 0) {
              const c = b.codes.shift()!;
              codes.push(c);
              b.opened = { code: c, left: x.pack - units };
            } else continue;
          } else {
            const packs = units / x.pack;
            if (b.codes.length < packs) continue;
            for (let k = 0; k < packs; k += 1) codes.push(b.codes.shift()!);
          }
        }
        units = Math.min(units, b.saleUnits);
        if (units <= 0) continue;
        b.saleUnits -= units;
        used.add(idx);
        inputs.push({ productId: productIds[idx]!, batchId: b.id, units, packSize: x.pack, packPrice: b.price, vatRateBp: x.vat0 ? 0 : 1200, markingCodes: codes });
        lines.push({
          id: randomUUID(), productId: productIds[idx]!, batchId: b.id, units, packSize: x.pack, packPrice: b.price, vatRateBp: x.vat0 ? 0 : 1200, gross: 0, discount: 0, total: 0, vat: 0, markingCodes: codes,
          // 943-son qaror (PF-191): retsept dorisi faqat elektron retsept bilan. rnd() chaqiruvlari soni saqlangan (namoyish ma'lumoti o'zgarmasin).
          prescription: x.rx ? { kind: (rnd(), 'electronic' as const), number: `ERX-${100000 + Math.floor(rnd() * 899999)}`, verified: false } : null, originalLineId: null,
        });
      }
      if (lines.length === 0) continue;
      // Ba'zi cheklarda kassir chegirma bergan (5%).
      const discount = rnd() < 0.12 ? Math.floor((computeReceipt(inputs).subtotal * 0.05) / 100_00) * 100_00 : 0;
      const totals = computeReceipt(inputs, discount);
      lines.forEach((l, i) => Object.assign(l, totals.lines[i]));
      const r = rnd();
      let payments: Payment[];
      let change = 0;
      if (r < 0.45) {
        const given = Math.ceil(totals.total / 10_000_00) * 10_000_00;
        payments = [{ method: 'cash', amount: given }];
        change = given - totals.total;
      } else if (r < 0.75) payments = [{ method: 'card', amount: totals.total, cardType: 'personal', rrn: String(100000000000 + Math.floor(rnd() * 899999999999)) }];
      else if (r < 0.8) payments = [{ method: 'card', amount: totals.total, cardType: 'corporate', rrn: String(100000000000 + Math.floor(rnd() * 899999999999)) }];
      else if (r < 0.92) payments = [{ method: 'qr', amount: totals.total, rrn: String(100000000000 + Math.floor(rnd() * 899999999999)) }];
      else {
        const part = Math.floor(totals.total / 2 / 100_00) * 100_00 || totals.total;
        payments = part === totals.total ? [{ method: 'cash', amount: part }] : [{ method: 'card', amount: part, cardType: 'personal' }, { method: 'cash', amount: totals.total - part }];
      }
      cash += payments.filter((x) => x.method === 'cash').reduce((a, x) => a + x.amount, 0) - change;
      number += 1;
      const id = randomUUID();
      const sale: PosSale = {
        id, type: 'sale', shiftId, cashierId, number, createdAt: at(date, time), lines, payments, subtotal: totals.subtotal, discountTotal: totals.discountTotal, total: totals.total, vatTotal: totals.vatTotal,
        change, originalSaleId: null, fiscal: { mode: 'test', status: 'not_fiscal', notice: 'SINOV REJIMI — FISKAL CHEK EMAS' }, offline: day === 6 && n > 3,
      };
      events.push({ kind: 'sale', id, sale });
      done.push({ sale, day });
    }

    // Har ikki kunda bitta qaytarish: shu kunning birinchi mos cheki bo'yicha (to'liq qadoqli, naqd qaytariladi).
    if (day % 2 === 1) {
      const source = done.find((d) => d.day === day && d.sale.lines[0]!.units % d.sale.lines[0]!.packSize === 0);
      if (source) {
        const src = source.sale.lines[0]!;
        const total = refundAmount(src.total, src.units, src.units, 0, 0);
        number += 1;
        const id = randomUUID();
        events.push({ kind: 'sale', id, sale: {
          id, type: 'refund', shiftId, cashierId, number, createdAt: at(date, '19:20:00'), payments: [{ method: 'cash', amount: total }], subtotal: total, discountTotal: 0, total,
          vatTotal: vatIncluded(total, src.vatRateBp), change: 0, originalSaleId: source.sale.id, fiscal: { mode: 'test', status: 'not_fiscal', notice: 'SINOV REJIMI — FISKAL CHEK EMAS' }, offline: false,
          lines: [{ ...src, id: randomUUID(), gross: total, discount: 0, total, vat: vatIncluded(total, src.vatRateBp), prescription: null, originalLineId: src.id }],
        } });
        cash -= total;
      }
    }
    if (day === 9) {
      events.push({ kind: 'cash_operation', id: randomUUID(), shiftId, cashierId, at: at(date, '15:00:00'), direction: 'out', amount: 500_000_00, reason: 'Inkassatsiya' });
      cash -= 500_000_00;
    }
    if (day === 4) {
      events.push({ kind: 'cash_operation', id: randomUUID(), shiftId, cashierId, at: at(date, '10:30:00'), direction: 'in', amount: 200_000_00, reason: 'Mayda pul uchun' });
      cash += 200_000_00;
    }
    // Oflayn ishlagan kuni boshqa kassada sotilgan kod qayta sotilgan: server qabul qiladi va ogohlantiradi.
    if (day === 6) {
      const source = done.flatMap((d) => d.sale.lines).find((l) => l.markingCodes.length === 1 && l.units === l.packSize);
      if (source) {
        const input = { productId: source.productId, batchId: source.batchId, units: source.units, packSize: source.packSize, packPrice: source.packPrice, vatRateBp: source.vatRateBp };
        const t = computeReceipt([input]);
        const b = batches.find((x) => x.id === source.batchId);
        if (b) b.saleUnits = Math.max(0, b.saleUnits - source.units);
        number += 1;
        const id = randomUUID();
        events.push({ kind: 'sale', id, sale: {
          id, type: 'sale', shiftId, cashierId, number, createdAt: at(date, '19:45:00'), payments: [{ method: 'cash', amount: t.total }], subtotal: t.subtotal, discountTotal: 0, total: t.total, vatTotal: t.vatTotal, change: 0,
          originalSaleId: null, fiscal: { mode: 'test', status: 'not_fiscal', notice: 'SINOV REJIMI — FISKAL CHEK EMAS' }, offline: true,
          lines: [{ id: randomUUID(), ...input, ...t.lines[0]!, markingCodes: source.markingCodes, prescription: source.prescription, originalLineId: null }],
        } });
        cash += t.total;
      }
    }
    // Bugungi smena ochiq qoladi; bir kuni kassada 5 000 so'm kamomad chiqqan.
    if (day > 0) events.push({ kind: 'shift_closed', id: randomUUID(), shiftId, cashierId, at: at(date, '20:10:00'), countedCash: day === 5 ? cash - 5_000_00 : cash, expectedCash: cash });
  }
  // Defektura (kassada «So'raldi»): kartochkasiz — nom bilan, ma'lumotnomadan (MXIK bilan) va hech qaysi praysda yo'q dori.
  const asked: [number, string, string | null][] = [
    [1, 'Sumamed 500 mg', null], [3, 'Sumamed 500 mg', null], [2, 'Seftriakson 1 g', `0300400${String(5).padStart(4, '0')}000000`],
    [0, 'Insulin glargin 100 TB/ml', null], [4, 'Insulin glargin 100 TB/ml', null], [6, 'Insulin glargin 100 TB/ml', null],
  ];
  for (const [day, name, mxikCode] of asked) {
    events.push({ kind: 'defectura', id: randomUUID(), at: at(dayIso(-day), '11:20:00'), cashierId: cashier1, productId: null, mxikCode, name });
  }
  for (let i = 0; i < events.length; i += 100) {
    const res = await call<{ results: { status: string; error?: string }[] }>('POST', '/pos/push', { events: events.slice(i, i + 100) }, regAuth);
    const bad = res.results.find((r) => r.status !== 'accepted');
    if (bad) throw new Error(`Namoyish savdosini yuklashda xato: ${bad.error ?? bad.status}`);
  }

  /* ------------------------------------------------------------ hisobdan chiqarish, qaytarish, inventarizatsiya */
  const saleNow = await stockAt(loc.sale);
  const state = (batchId: string) => batches.find((b) => b.id === batchId)!;
  const doc = async (body: object, post = true) => {
    const d = await call('POST', '/documents', { branchId, docDate: today, ...body });
    if (post) await call('POST', `/documents/${d.id}/post`);
    return d.id as string;
  };
  // Muddati o'tgan partiya (Analgin) to'liq hisobdan chiqariladi; ikkinchisi (Sitramon) sotuvda emas, lekin hali chiqarilmagan — ogohlantirish sifatida qoladi.
  const expired = saleNow.find((s) => s.productId === productIds[28] && s.series.startsWith('Q'));
  if (expired) await doc({ kind: 'write_off', locationId: loc.sale, reason: 'Yaroqlilik muddati o\'tgan (dalolatnoma №7)', lines: [{ productId: expired.productId, batchId: expired.batchId, units: expired.units, codes: [...state(expired.batchId).codes, ...(state(expired.batchId).opened ? [state(expired.batchId).opened!.code] : [])] }] });
  // Karantindagi qaytgan tovarlardan biri hisobdan chiqariladi.
  const quarantine = await stockAt(loc.quarantine);
  const refunded = events.find((e): e is PosEvent & { kind: 'sale' } => e.kind === 'sale' && e.sale.type === 'refund' && quarantine.some((s) => s.batchId === e.sale.lines[0]!.batchId));
  if (refunded) {
    const l = refunded.sale.lines[0]!;
    await doc({ kind: 'write_off', locationId: loc.quarantine, reason: 'Xaridordan qaytgan, qadoq ochilgan', lines: [{ productId: l.productId, batchId: l.batchId, units: l.units, codes: l.markingCodes }] });
  }
  await doc({ kind: 'write_off', locationId: loc.sale, reason: 'Qadoq shikastlangan', note: 'Qoralama: mudir tasdig\'ini kutmoqda', lines: [{ productId: productIds[48], batchId: saleNow.find((s) => s.productId === productIds[48])!.batchId, units: 3, codes: [] }] }, false);

  // Yetkazib beruvchiga qaytarish: zaxiradagi yangi partiyadan 2 qadoq (kodlari bilan).
  const back = (await stockAt(loc.storage)).find((s) => s.productId === productIds[13] && s.series.startsWith('C'));
  if (back) await doc({ kind: 'supplier_return', locationId: loc.storage, partnerId: partners[0], note: 'Qadoq ezilgan holda kelgan', lines: [{ productId: back.productId, batchId: back.batchId, units: 2 * PRODUCTS[13]!.pack, codes: (codesOf.get(`13|${back.series}`) ?? []).slice(0, 2) }] });

  // Ko'chirish qoralamasi.
  const more = (await stockAt(loc.storage)).filter((s) => s.series.startsWith('C')).slice(0, 3);
  await doc({ kind: 'transfer', locationId: loc.storage, toLocationId: loc.sale, note: 'Qoralama: ertaga ko\'chiriladi', lines: more.map((s) => ({ productId: s.productId, batchId: s.batchId, units: PRODUCTS[idxOf.get(s.productId)!]!.pack * 4, codes: [] })) }, false);

  // Nazoratdagi dorilar bo'yicha o'tkazilgan inventarizatsiya: bitta kamomad.
  const inv = await call('POST', '/inventory/start', { branchId, locationId: loc.sale, docDate: dayIso(-2), scope: 'controlled', note: 'Oylik nazorat sanog\'i' });
  const invDoc = await call('GET', `/documents/${inv.id}`);
  await call('PUT', `/documents/${inv.id}`, {
    kind: 'inventory', branchId, docDate: dayIso(-2), locationId: loc.sale, note: 'Oylik nazorat sanog\'i',
    lines: invDoc.lines.map((l: any, i: number) => ({ productId: l.productId, batchId: l.batchId, bookUnits: l.bookUnits, units: i === 0 ? Math.max(0, l.units - 1) : l.units, codes: [] })),
  });
  await call('POST', `/documents/${inv.id}/post`);
  // To'liq inventarizatsiya boshlangan, sanoq davom etmoqda (qoralama).
  await call('POST', '/inventory/start', { branchId, locationId: loc.storage, docDate: today, scope: 'all', note: 'Yillik inventarizatsiya: sanoq davom etmoqda' });

  /* ------------------------------------------------------------ kirim qoralamalari va EHF */
  // Qoralama: narxi chegaradan yuqori va muddati kiritilmagan qatorlar — o'tkazishda xato beradi.
  const draftLine = receiptLine(6, 'D0726', dayIso(500), 5);
  await receipt(0, loc.storage, partners[2]!, 'HF-3090', [
    { ...draftLine, retailPrice: draftLine.retailPrice + 15_000_00, codes: draftLine.codes.slice(0, 3) },
    { ...receiptLine(44, 'D4526', dayIso(600), 10), expiryDate: null, retailPrice: null },
  ], false);
  const cancelled = await receipt(8, loc.storage, partners[3]!, 'HF-4010', [receiptLine(51, 'X5225', dayIso(900), 2)], false);
  await call('POST', `/documents/${cancelled}/cancel`);

  const ehfLine = (ord: number, idx: number, series: string, packs: number, withMarks: boolean) => {
    const x = PRODUCTS[idx]!;
    const pr = prices(x);
    const total = (pr.purchase * packs) / 100;
    const expiry = dayIso(640);
    return {
      OrdNo: ord, Name: `${x.name} (${x.maker})`, CatalogCode: `0300400${String(idx + 1).padStart(4, '0')}000000`, PackageCode: String(1500000 + idx), Barcode: gtins[idx]!.slice(1), Serial: series,
      BaseSumma: (pr.base / 100).toFixed(2), ProfitRate: '15', DispenseType: x.rx ? 1 : 2, Count: String(packs), Summa: (total / packs / 1.12).toFixed(2), DeliverySum: (total / 1.12).toFixed(2), VatRate: '12',
      VatSum: (total - total / 1.12).toFixed(2), DeliverySumWithVat: total.toFixed(2), Origin: 1,
      Marks: withMarks && x.marked ? { ProductType: 2, KIZ: makeCodes(idx, series, expiry, packs) } : null,
    };
  };
  const ehf1 = await call('POST', '/edo/import-json', { provider: 'file', raw: {
    FacturaId: 'EHF-DEMO-0001', FacturaDoc: { FacturaNo: 'HF-2101', FacturaDate: dayIso(-1) }, SellerTin: '300000003', Seller: { Name: 'Sinov Pharm Distribyutsiya MChJ' }, BuyerTin: '300000001',
    ProductList: { Products: [ehfLine(1, 23, 'E2426', 20, true), ehfLine(2, 25, 'E2626', 10, true), ehfLine(3, 9, 'E1026', 8, true)] },
  } });
  await call('POST', `/edo/documents/${ehf1.id}/create-receipt`, { branchId, locationId: loc.storage, docDate: today });
  await call('POST', '/edo/import-json', { provider: 'file', raw: {
    FacturaId: 'EHF-DEMO-0002', FacturaDoc: { FacturaNo: 'HF-3102', FacturaDate: today }, SellerTin: '300000004', Seller: { Name: 'Misol Healthcare Trade MChJ' }, BuyerTin: '300000001',
    ProductList: { Products: [
      ehfLine(1, 26, 'E2726', 6, true),
      { OrdNo: 2, Name: 'Strepsils №24 (yangi tovar, kartochkasi yo\'q)', CatalogCode: '03004007770000000', PackageCode: '1577777', Barcode: '4780001099995', Serial: 'ST26', BaseSumma: '19000.00', ProfitRate: '15', DispenseType: 2, Count: '12', Summa: '19500.00', DeliverySum: '234000.00', VatRate: '12', VatSum: '28080.00', DeliverySumWithVat: '262080.00', Origin: 1, Marks: null },
      ehfLine(3, 32, 'E3326', 5, false),
    ] },
  } });
  await call('POST', '/edo/import-json', { provider: 'file', raw: {
    FacturaId: 'EHF-DEMO-0003', FacturaDoc: { FacturaNo: 'HF-4103', FacturaDate: dayIso(-5) }, SellerTin: '300000005', Seller: { Name: 'Namuna Med Ta\'minot MChJ' }, BuyerTin: '300000001',
    ProductList: { Products: [ehfLine(1, 47, 'E4826', 20, false), ehfLine(2, 48, 'E4926', 30, false)] },
  } });

  /* ------------------------------------------------------------ ogohlantirishlarning bir qismi ko'rib chiqilgan */
  const alerts = (await call<{ items: { id: number; kind: string }[] }>('GET', '/alerts')).items;
  for (const a of alerts.filter((x) => x.kind === 'SHORT_EXPIRY_RECEIVED').slice(0, 6)) await call('POST', `/alerts/${a.id}/resolve`);

  return { seeded: true };
}
