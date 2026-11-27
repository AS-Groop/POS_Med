/**
 * NAMOYISH ma'lumotlari. Faqat `pnpm demo` uchun: haqiqiy bazaga hech qachon yuklanmaydi.
 * Tovarlar, MXIK kodlari, shtrix-kodlar va markirovka kodlari O'YLAB TOPILGAN —
 * ular rasmiy ma'lumotnomalarga mos kelmaydi va faqat dasturni sinab ko'rish uchun.
 *
 * Kirish ma'lumotlari ham faqat namoyish uchun (lokal kompyuterdagi vaqtinchalik baza).
 */
import type { App } from './http.ts';

export const DEMO = {
  owner: { login: 'egasi', password: 'Namoyish-2026' },
  cashier: { login: 'kassir', password: 'kassir-2026' },
  storekeeper: { login: 'omborchi', password: 'ombor-2026' },
} as const;

const GS = '\u001d';

function gtin14(base13: string): string {
  const digits = base13.split('').map(Number).reverse();
  const total = digits.reduce((a, d, i) => a + d * (i % 2 === 0 ? 3 : 1), 0);
  return base13 + String((10 - (total % 10)) % 10);
}
const markingCode = (gtin: string, n: number, expiryYYMMDD: string) => `01${gtin}17${expiryYYMMDD}21DEMO${String(n).padStart(9, '0')}${GS}91EE06${GS}92bmFtb3lpc2g=`;

interface DemoProduct {
  tradeName: string; inn: string; form: string; dosage: string; manufacturer: string; unitName: string; packSize: number;
  divisible: boolean; rx: boolean; marked: boolean; controlled?: 'potent'; storage?: 'fridge'; vatRateBp?: number;
  base: number; purchase: number; retail: number; packs: number; series: string; expiry: string; minStock?: number;
}

// Narxlar so'mda (1 qadoq). Retsept dorilarida chakana narx baza narx × 1,2 × 1,12 dan oshmaydi.
const PRODUCTS: DemoProduct[] = [
  { tradeName: 'Amoksiklav 625 mg №14', inn: 'Amoksitsillin + klavulan kislotasi', form: 'tabletka', dosage: '625 mg', manufacturer: 'Namuna Farm', unitName: 'tabletka', packSize: 14, divisible: false, rx: true, marked: true, base: 62000, purchase: 72000, retail: 83000, packs: 12, series: 'AK2501', expiry: '2028-03-31' },
  { tradeName: 'Azitromitsin 500 mg №3', inn: 'Azitromitsin', form: 'kapsula', dosage: '500 mg', manufacturer: 'Namuna Farm', unitName: 'kapsula', packSize: 3, divisible: false, rx: true, marked: true, base: 21000, purchase: 24500, retail: 28000, packs: 20, series: 'AZ2412', expiry: '2027-12-31' },
  { tradeName: 'Paratsetamol 500 mg №10', inn: 'Paratsetamol', form: 'tabletka', dosage: '500 mg', manufacturer: 'Sinov Pharm', unitName: 'tabletka', packSize: 10, divisible: true, rx: false, marked: true, base: 2500, purchase: 3000, retail: 4500, packs: 60, series: 'PR2503', expiry: '2029-01-31', minStock: 200 },
  { tradeName: 'Panadol 500 mg №12', inn: 'Paratsetamol', form: 'tabletka', dosage: '500 mg', manufacturer: 'Misol Healthcare', unitName: 'tabletka', packSize: 12, divisible: true, rx: false, marked: true, base: 11000, purchase: 13000, retail: 17000, packs: 25, series: 'PN2502', expiry: '2028-08-31' },
  { tradeName: 'Ibuprofen 400 mg №20', inn: 'Ibuprofen', form: 'tabletka', dosage: '400 mg', manufacturer: 'Sinov Pharm', unitName: 'tabletka', packSize: 20, divisible: true, rx: false, marked: true, base: 9000, purchase: 10500, retail: 14000, packs: 30, series: 'IB2501', expiry: '2027-02-28' },
  { tradeName: 'Insulin glargin 100 TB/ml 3 ml №5', inn: 'Insulin glargin', form: 'in\'eksiya uchun eritma', dosage: '100 TB/ml', manufacturer: 'Namuna Biotech', unitName: 'shprits-ruchka', packSize: 5, divisible: true, rx: true, marked: true, storage: 'fridge', base: 310000, purchase: 362000, retail: 415000, packs: 6, series: 'IN2504', expiry: '2027-06-30' },
  { tradeName: 'Tramadol 50 mg №20', inn: 'Tramadol', form: 'kapsula', dosage: '50 mg', manufacturer: 'Namuna Farm', unitName: 'kapsula', packSize: 20, divisible: false, rx: true, marked: true, controlled: 'potent', base: 34000, purchase: 39500, retail: 45500, packs: 5, series: 'TR2411', expiry: '2027-11-30' },
  { tradeName: 'Sitramon №10', inn: 'Atsetilsalitsil kislotasi + paratsetamol + kofein', form: 'tabletka', dosage: '', manufacturer: 'Sinov Pharm', unitName: 'tabletka', packSize: 10, divisible: true, rx: false, marked: true, base: 2800, purchase: 3300, retail: 5000, packs: 40, series: 'ST2409', expiry: '2026-12-20' },
  { tradeName: 'Askorbin kislotasi 500 mg №20', inn: 'Askorbin kislotasi', form: 'tabletka', dosage: '500 mg', manufacturer: 'Misol Healthcare', unitName: 'tabletka', packSize: 20, divisible: false, rx: false, marked: false, base: 12000, purchase: 14000, retail: 19000, packs: 18, series: 'VC2506', expiry: '2028-06-30' },
  { tradeName: 'Tibbiy niqob №50', inn: '', form: 'tibbiy buyum', dosage: '', manufacturer: 'Namuna Med', unitName: 'dona', packSize: 50, divisible: true, rx: false, marked: false, base: 20000, purchase: 23000, retail: 35000, packs: 10, series: 'MN2501', expiry: '2030-01-31' },
];

export async function seedDemo(app: App): Promise<{ seeded: boolean }> {
  const existing = (await app.db.query<{ n: number }>('select count(*)::int as n from organizations')).rows[0]!.n;
  if (existing > 0) return { seeded: false };

  let token = '';
  const call = async <T = any>(method: string, url: string, body?: unknown): Promise<T> => {
    const res = await app.http.inject({ method: method as 'GET', url, payload: body as object, headers: token ? { authorization: `Bearer ${token}` } : {} });
    if (res.statusCode >= 300) throw new Error(`Namoyish ma'lumotini yuklashda xato: ${method} ${url} → ${res.body}`);
    return JSON.parse(res.body) as T;
  };

  const setup = await call('POST', '/setup', {
    orgName: 'Namuna Dorixona MChJ', tin: '300000001', vatPayer: true, branchName: 'Markaziy filial', branchAddress: 'Toshkent sh., Namuna ko\'chasi 1',
    ownerLogin: DEMO.owner.login, ownerName: 'Namoyish Egasi', ownerPassword: DEMO.owner.password,
  });
  token = (await call('POST', '/auth/login', DEMO.owner)).token;
  const { locations } = await call<{ locations: { id: string; kind: string }[] }>('GET', '/branches');
  const loc = Object.fromEntries(locations.map((l) => [l.kind, l.id]));

  await call('POST', '/users', { login: DEMO.cashier.login, fullName: 'Namoyish Kassir', password: DEMO.cashier.password, role: 'pharmacist', branchId: setup.branchId });
  await call('POST', '/users', { login: DEMO.storekeeper.login, fullName: 'Namoyish Omborchi', password: DEMO.storekeeper.password, role: 'storekeeper', branchId: setup.branchId });
  await call('POST', '/registers', { branchId: setup.branchId, name: 'Kassa 1', saleLocationId: loc.sale, quarantineLocationId: loc.quarantine });
  const partner = await call('POST', '/partners', { name: 'Namuna Farm Savdo MChJ', tin: '300000002', address: 'Toshkent sh.' });

  const lines = [];
  let serial = 0;
  for (const [i, p] of PRODUCTS.entries()) {
    const gtin = gtin14(`047800010${String(i + 1).padStart(4, '0')}`);
    const product = await call('POST', '/products', {
      tradeName: p.tradeName, inn: p.inn || null, form: p.form, dosage: p.dosage || null, manufacturer: p.manufacturer,
      mxikCode: `0300400${String(i + 1).padStart(4, '0')}000000`, packageCode: String(1500000 + i), unitName: p.unitName, packSize: p.packSize,
      divisible: p.divisible, vatRateBp: p.vatRateBp ?? 1200, rx: p.rx, marked: p.marked, controlled: p.controlled ?? 'none', storage: p.storage ?? 'room',
      minStockUnits: p.minStock ?? 0, barcodes: [gtin],
    });
    const yymmdd = p.expiry.slice(2).replace(/-/g, '');
    lines.push({
      productId: product.id, series: p.series, expiryDate: p.expiry, units: p.packs * p.packSize,
      basePrice: p.base * 100, purchasePrice: p.purchase * 100, retailPrice: p.retail * 100,
      codes: p.marked ? Array.from({ length: p.packs }, () => markingCode(gtin, (serial += 1), yymmdd)) : [],
    });
  }
  const today = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
  const doc = await call('POST', '/documents', { kind: 'receipt', branchId: setup.branchId, docDate: today, locationId: loc.sale, partnerId: partner.id, supplierDocNo: 'NAMOYISH-1', supplierDocDate: today, lines });
  await call('POST', `/documents/${doc.id}/post`);
  return { seeded: true };
}
