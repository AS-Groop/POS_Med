/**
 * Markaziy serverning NAMOYISH ma'lumotlari: turli obuna holatidagi dorixonalar, to'lovlar tarixi,
 * onlayn va oflayn tugunlar. Hammasi O'YLAB TOPILGAN. Faqat `pnpm demo:hub` uchun.
 *
 * "Namuna Dorixona MChJ" — haqiqiy namoyish tuguni (pnpm demo:server) ulanadigan dorixona; qolganlarining
 * tugunlari sun'iy: ular API orqali ulanadi va bir marta holat yuboradi, so'ng "oxirgi aloqa" vaqti orqaga suriladi.
 */
import type { Db } from '@pos-med/db';
import { randomToken } from '@pos-med/db/security';
import { addDays } from '@pos-med/domain';
import { hashPassword } from '@pos-med/domain/node';
import { demoPriceCatalog } from '../../server/src/seed.ts';
import type { Hub } from './app.ts';
import { writeXlsx } from './xlsx.ts';

export const HUB_DEMO = {
  operator: { login: 'operator', password: 'Operator-2026' },
  billing: { login: 'hisobchi', password: 'Hisobchi-2026' },
  support: { login: 'yordam', password: 'Yordamchi-2026' },
  /** Namoyish tugunidagi (pnpm demo:server) tashkilot bilan bir xil STIR. */
  tenant: { name: 'Namuna Dorixona MChJ', tin: '300000001' },
} as const;

interface DemoTenant {
  name: string; tin: string; contact: string; phone: string; address: string; plan: 'boshlangich' | 'standart' | 'tarmoq';
  /** To'langan muddat: bugundan necha kun (manfiy — o'tib ketgan). */
  paidOffset: number;
  /** To'lovlar tarixi: necha oy oldin, necha oyga. */
  payments?: [monthsAgo: number, months: number][];
  status?: { value: 'suspended' | 'closed'; reason: string };
  /** Tugunlar: nomi va oxirgi aloqadan beri o'tgan daqiqalar (null — hech ulanmagan). */
  nodes: { name: string; silentMinutes: number | null; registers: number; sales: number; total: number; critical?: number; expired?: number; version?: string }[];
  note?: string;
}

const TENANTS: DemoTenant[] = [
  { name: 'Shifo Plus MChJ', tin: '301100221', contact: 'Abdullayev Rustam', phone: '+998 90 111 22 33', address: 'Toshkent sh., Chilonzor tumani', plan: 'tarmoq', paidOffset: 124, payments: [[8, 6], [2, 6]],
    nodes: [{ name: 'Asosiy tugun', silentMinutes: 0, registers: 4, sales: 213, total: 18_450_000_00 }] },
  { name: 'Darmon Farm MChJ', tin: '302200332', contact: 'Qodirova Nilufar', phone: '+998 91 222 33 44', address: 'Samarqand sh., Registon ko\'chasi', plan: 'standart', paidOffset: 4, payments: [[4, 3], [1, 1]],
    nodes: [{ name: 'Asosiy tugun', silentMinutes: 1, registers: 2, sales: 87, total: 6_120_000_00, critical: 2, expired: 3 }] },
  { name: 'Salomatlik Dorixonasi MChJ', tin: '303300443', contact: 'Tursunov Otabek', phone: '+998 93 333 44 55', address: 'Buxoro sh.', plan: 'boshlangich', paidOffset: -2, payments: [[3, 3]],
    nodes: [{ name: 'Asosiy tugun', silentMinutes: 190, registers: 1, sales: 34, total: 1_980_000_00 }], note: 'To\'lov va\'da qilingan: dushanba kuni' },
  { name: 'Tabib Apteka MChJ', tin: '304400554', contact: 'Ismoilova Zarina', phone: '+998 94 444 55 66', address: 'Namangan sh.', plan: 'standart', paidOffset: -9, payments: [[5, 3], [2, 2]],
    nodes: [{ name: 'Asosiy tugun', silentMinutes: 2 * 1440 + 30, registers: 2, sales: 0, total: 0, expired: 5, version: '0.0.9' }] },
  { name: 'Najot Farm MChJ', tin: '305500665', contact: 'Hamidov Sherzod', phone: '+998 97 555 66 77', address: 'Qarshi sh.', plan: 'boshlangich', paidOffset: -40, payments: [[4, 3]],
    nodes: [{ name: 'Asosiy tugun', silentMinutes: 20 * 1440, registers: 1, sales: 0, total: 0, version: '0.0.9' }], note: 'Telefonga javob bermayapti' },
  { name: 'Baraka Dorixona YaTT', tin: '30101199012345', contact: 'Sobirov Baxtiyor', phone: '+998 99 666 77 88', address: 'Farg\'ona sh.', plan: 'boshlangich', paidOffset: 21, payments: [[1, 2]],
    status: { value: 'suspended', reason: 'Shartnoma shartlari buzilgan: dastur boshqa tashkilotga berilgan' }, nodes: [{ name: 'Asosiy tugun', silentMinutes: 3, registers: 1, sales: 0, total: 0 }] },
  { name: 'Oq Yo\'l Farm MChJ', tin: '306600776', contact: 'Rasulov Akmal', phone: '+998 90 777 88 99', address: 'Andijon sh.', plan: 'standart', paidOffset: -95, payments: [[9, 6]],
    status: { value: 'closed', reason: 'Dorixona faoliyatini to\'xtatgan' }, nodes: [{ name: 'Asosiy tugun', silentMinutes: 95 * 1440, registers: 1, sales: 0, total: 0, version: '0.0.8' }] },
  { name: 'Yangi Hayot Dorixonasi MChJ', tin: '307700887', contact: 'Mirzayeva Sevara', phone: '+998 88 888 99 00', address: 'Nukus sh.', plan: 'standart', paidOffset: 12,
    nodes: [{ name: 'Asosiy tugun', silentMinutes: null, registers: 0, sales: 0, total: 0 }], note: 'Sinov muddati. O\'rnatish 2 kundan keyin rejalashtirilgan' },
  { name: 'Zarafshon Farm Tarmoq MChJ', tin: '308800998', contact: 'Jo\'rayev Dilshod', phone: '+998 95 999 00 11', address: 'Navoiy sh.', plan: 'tarmoq', paidOffset: 58, payments: [[10, 12]],
    nodes: [
      { name: 'Navoiy markaziy', silentMinutes: 0, registers: 3, sales: 156, total: 11_300_000_00 },
      { name: 'Zarafshon filiali', silentMinutes: 75, registers: 2, sales: 61, total: 4_050_000_00, critical: 1 },
    ] },
];

export async function seedHubDemo(hub: Hub, db: Db): Promise<{ seeded: boolean; token: string }> {
  let calls = 0;
  const call = async <T = any>(method: string, url: string, body?: unknown, auth?: string): Promise<T> => {
    // Har bir so'rov o'z manzilidan: o'nlab tugun bir daqiqada ulanadi, IP bo'yicha urinishlar cheklovi esa namoyishda ham yoqiq.
    const remoteAddress = url === '/setup' ? '127.0.0.1' : `10.0.${calls >> 8}.${calls++ & 255}`;
    const res = await hub.http.inject({ method: method as 'GET', url, payload: body as object, headers: auth ? { authorization: auth } : {}, remoteAddress });
    if (res.statusCode >= 300) throw new Error(`Namoyish ma'lumotini yuklashda xato: ${method} ${url} → ${res.body}`);
    return JSON.parse(res.body) as T;
  };
  const fresh = (await db.query<{ n: number }>('select count(*)::int as n from operators')).rows[0]!.n === 0;
  // Namoyish parollari loginga o'xshash — API bunday parolni rad etadi (X5). Shuning uchun hisob tasodifiy parol bilan
  // yaratiladi, namoyish parolining xeshi esa faqat shu yerda, to'g'ridan-to'g'ri bazaga yoziladi.
  const operator = async (url: string, creds: { login: string; password: string }, extra: object, auth?: string) => {
    const { id } = await call('POST', url, { login: creds.login, password: randomToken(), ...extra }, auth);
    await db.query('update operators set password_hash = $2 where id = $1', [id, hashPassword(creds.password)]);
  };
  if (fresh) await operator('/setup', HUB_DEMO.operator, { fullName: 'Aziz (administrator)' });
  const token = (await call('POST', '/auth/login', HUB_DEMO.operator)).token as string;
  if (!fresh) {
    await upgradeOrdersDemo(call, `Bearer ${token}`);
    return { seeded: false, token };
  }
  const auth = `Bearer ${token}`;
  const today = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);

  await operator('/operators', HUB_DEMO.billing, { fullName: 'Hisob-kitob bo\'limi', role: 'billing' }, auth);
  await operator('/operators', HUB_DEMO.support, { fullName: 'Qo\'llab-quvvatlash xizmati', role: 'support' }, auth);

  const plan: Record<string, string> = {};
  plan.boshlangich = (await call('POST', '/plans', { code: 'boshlangich', name: 'Boshlang\'ich', priceMonth: 300_000_00, modules: [], maxRegisters: 1, maxBranches: 1 }, auth)).id;
  plan.standart = (await call('POST', '/plans', { code: 'standart', name: 'Standart', priceMonth: 600_000_00, modules: ['edo', 'reports', 'orders'], maxRegisters: 3, maxBranches: 1 }, auth)).id;
  plan.tarmoq = (await call('POST', '/plans', { code: 'tarmoq', name: 'Tarmoq', priceMonth: 1_500_000_00, modules: ['edo', 'reports', 'multi_branch', 'orders'], maxRegisters: 20, maxBranches: 10 }, auth)).id;
  const old = await call('POST', '/plans', { code: 'eski-2025', name: 'Eski tarif (2025)', priceMonth: 250_000_00, modules: ['reports'], maxRegisters: 2, maxBranches: 1 }, auth);
  await call('PUT', `/plans/${old.id}`, { code: 'eski-2025', name: 'Eski tarif (2025)', priceMonth: 250_000_00, modules: ['reports'], maxRegisters: 2, maxBranches: 1, active: false }, auth);
  const price: Record<string, number> = { boshlangich: 300_000_00, standart: 600_000_00, tarmoq: 1_500_000_00 };

  // Haqiqiy namoyish tuguni ulanadigan dorixona: sinov muddati.
  await call('POST', '/tenants', { ...HUB_DEMO.tenant, contactName: 'Karimov Anvar', phone: '+998 90 000 00 00', address: 'Toshkent sh., Namuna ko\'chasi 1', planId: plan.standart, trialDays: 14 }, auth);

  const nodeTokens: Record<string, string> = {};
  for (const t of TENANTS) {
    const created = await call('POST', '/tenants', { name: t.name, tin: t.tin, contactName: t.contact, phone: t.phone, address: t.address, planId: plan[t.plan], trialDays: 14, note: t.note ?? null }, auth);
    for (const [monthsAgo, months] of t.payments ?? []) {
      const paidAt = addDays(today, -monthsAgo * 30);
      await call('POST', `/tenants/${created.id}/payments`, { amount: price[t.plan]! * months, months, paidAt, method: monthsAgo % 2 ? 'bank' : 'card', reference: `P-${t.tin.slice(-4)}-${monthsAgo}` }, auth);
    }
    await call('PATCH', `/tenants/${created.id}`, { paidUntil: addDays(today, t.paidOffset) }, auth);

    const nodeIds: string[] = [created.nodeId];
    await call('PATCH', `/nodes/${created.nodeId}`, { name: t.nodes[0]!.name }, auth);
    for (const extra of t.nodes.slice(1)) nodeIds.push((await call('POST', `/tenants/${created.id}/nodes`, { name: extra.name }, auth)).id);

    for (const [i, n] of t.nodes.entries()) {
      if (n.silentMinutes === null) {
        await call('POST', `/nodes/${nodeIds[i]}/enroll-code`, undefined, auth); // ulash kodi berilgan, tugun hali ulanmagan
        continue;
      }
      const { code } = await call('POST', `/nodes/${nodeIds[i]}/enroll-code`, undefined, auth);
      const enrolled = await call('POST', '/node/enroll', { code, tin: t.tin, appVersion: n.version ?? '0.1.0' });
      if (i === 0) nodeTokens[t.tin] = enrolled.token as string;
      const seen = new Date(Date.now() - n.silentMinutes * 60_000);
      await call('POST', '/node/heartbeat', {
        appVersion: n.version ?? '0.1.0',
        telemetry: {
          version: n.version ?? '0.1.0', time: seen.toISOString(), orgs: [{ name: t.name, tin: t.tin }],
          counts: { branches: t.plan === 'tarmoq' ? 3 : 1, registers: n.registers, users: n.registers * 2 + 2, products: 640 + n.registers * 137, drafts: n.registers },
          registers: Array.from({ length: n.registers }, (_x, k) => ({ name: `Kassa ${k + 1}`, branch: n.name === 'Asosiy tugun' ? 'Markaziy filial' : n.name, lastSeenAt: new Date(seen.getTime() - k * 40_000).toISOString(), appVersion: n.version ?? '0.1.0', activated: true })),
          today: { sales: n.sales, total: n.total, refunds: Math.floor(n.sales / 40), nonFiscal: n.sales, lastSaleAt: n.sales ? seen.toISOString() : null },
          alerts: { open: (n.critical ?? 0) + 3, critical: n.critical ?? 0 }, stock: { expired: n.expired ?? 0, expiring30: 4 + n.registers, negative: n.critical ? 1 : 0 },
          replicaLag: 0, licenseStage: 'active',
          // Namoyishda "onlayn" ko'rinishi kerak bo'lgan sun'iy tugun: demo.ts uning aloqa vaqtini yangilab turadi.
          demoLive: n.silentMinutes <= 3,
        },
      }, `Node ${enrolled.token}`);
      // Sun'iy tugunning "oxirgi aloqa" vaqti orqaga suriladi (oflayn holatlarni ko'rsatish uchun).
      await db.query('update nodes set last_seen_at = $2, enrolled_at = $3 where id = $1', [nodeIds[i], seen.toISOString(), new Date(Date.now() - 120 * 86_400_000).toISOString()]);
    }
    if (t.status) await call('PATCH', `/tenants/${created.id}`, { status: t.status.value, statusReason: t.status.reason }, auth);
  }
  await seedOrdersDemo(call, auth, nodeTokens);
  return { seeded: true, token };
}

/* ------------------------------------------------------------------ distribyutorlar, prays-listlar, buyurtmalar */

/**
 * Buyurtma bo'limidan OLDIN yaratilgan namoyish bazasi (`apps/hub/data`): distribyutorlar hali yo'q bo'lsa ular va prays-listlar qo'shiladi,
 * «standart» va «tarmoq» tariflariga «Buyurtma» moduli yoqiladi. Mavjud ma'lumotga boshqa tegilmaydi; bir marta ishlaydi.
 */
async function upgradeOrdersDemo(call: <T = any>(method: string, url: string, body?: unknown, auth?: string) => Promise<T>, auth: string) {
  if ((await call<{ items: unknown[] }>('GET', '/distributors', undefined, auth)).items.length > 0) return;
  const plans = (await call<{ items: { id: string; code: string; name: string; priceMonth: number; modules: string[]; maxRegisters: number; maxBranches: number; active: boolean }[] }>('GET', '/plans', undefined, auth)).items;
  for (const p of plans.filter((x) => ['standart', 'tarmoq'].includes(x.code) && !x.modules.includes('orders'))) {
    await call('PUT', `/plans/${p.id}`, { code: p.code, name: p.name, priceMonth: Number(p.priceMonth), modules: [...p.modules, 'orders'], maxRegisters: p.maxRegisters, maxBranches: p.maxBranches, active: p.active }, auth);
  }
  await seedOrdersDemo(call, auth, {});
  console.log('Namoyish: 5 ta distribyutor va prays-listlar qo\'shildi, «standart»/«tarmoq» tariflarida «Buyurtma» moduli yoqildi.');
}

/**
 * Distribyutorlar — namoyish tugunidagi hamkorlar bilan bir xil STIR (300000002–5): buyurtmadan kirim qilinganda yetkazib beruvchi
 * to'g'ri topiladi. Prays-listlar namoyish tovarlari (shtrix-kod, MXIK) bo'yicha; bir nechta qator ataylab shtrix-kodsiz
 * (operator bog'lashini ko'rsatish uchun). Telegram — namoyish rejimi (xabarlar operator panelida, tashqariga hech narsa ketmaydi).
 */
async function seedOrdersDemo(call: <T = any>(method: string, url: string, body?: unknown, auth?: string) => Promise<T>, auth: string, nodeTokens: Record<string, string>) {
  const catalog = demoPriceCatalog();
  let seed = 7;
  const rnd = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648);
  const year = new Date().getFullYear();
  const dists = [
    { name: 'Namuna Farm Savdo MChJ', tin: '300000002', phone: '+998 71 000 00 02', minOrderAmount: 500_000_00, markup: 1.0, share: 0.9, contacts: ['Sardor Aliyev', 'Kamola Tosheva'] },
    { name: 'Sinov Pharm Distribyutsiya MChJ', tin: '300000003', phone: '+998 71 000 00 03', minOrderAmount: 0, markup: 0.97, share: 0.7, contacts: ['Javohir Ergashev'] },
    { name: 'Misol Healthcare Trade MChJ', tin: '300000004', phone: '+998 66 000 00 04', minOrderAmount: 1_000_000_00, markup: 1.04, share: 0.5, contacts: ['Dilnoza Rahimova'], clientsOnly: true },
    // Telegram xodimi ulanmagan distribyutor: buyurtma markazda saqlanadi, operator «Telegram xato / ulanmagan» ni ko'radi.
    { name: 'Namuna Med Ta\'minot MChJ', tin: '300000005', phone: '+998 71 000 00 05', minOrderAmount: 0, markup: 1.02, share: 0.6, contacts: [] },
    { name: 'Shifo Distribyutsiya MChJ', tin: '300000007', phone: '+998 71 000 00 07', minOrderAmount: 300_000_00, markup: 0.99, share: 0.8, contacts: ['Bekzod Usmonov'] },
  ];
  const ids: string[] = [];
  for (const d of dists) {
    const id = (await call('POST', '/distributors', {
      name: d.name, tin: d.tin, phone: d.phone, minOrderAmount: d.minOrderAmount, visibility: d.clientsOnly ? 'clients' : 'all', responseMinutes: 60,
      licenseNo: `FL-${d.tin.slice(-4)}`, licenseUntil: `${year + 2}-06-30`,
    }, auth)).id as string;
    ids.push(id);
    for (const fullName of d.contacts) {
      const c = await call('POST', `/distributors/${id}/contacts`, { fullName }, auth);
      const link = await call('POST', `/contacts/${c.id}/link-code`, undefined, auth);
      await call('POST', '/telegram/demo/message', { text: `/start ${link.code}`, name: fullName }, auth);
    }
    if (d.share > 0) {
      const rows: (string | number | null)[][] = [[`${d.name} — prays-list`], [`Sana: ${new Date().toLocaleDateString('ru-RU')}`], [], ['Код', 'Наименование', 'Производитель', 'Штрих-код', 'ИКПУ', 'Цена', 'Срок годности', 'Остаток']];
      catalog.forEach((x, i) => {
        if (rnd() > d.share) return;
        const price = Math.round((x.purchase / 100) * d.markup * (0.95 + rnd() * 0.1) / 10) * 10;
        const noBarcode = i % 11 === 3; // shtrix-kodsiz va MXIKsiz qator — operator bog'laydi
        const month = 1 + Math.floor(rnd() * 12);
        rows.push([`${d.tin.slice(-1)}${String(i + 1).padStart(4, '0')}`, x.name, x.maker, noBarcode ? '' : x.gtin, noBarcode ? '' : x.mxik, price, `${String(month).padStart(2, '0')}.${year + 1 + (i % 2)}`, Math.floor(rnd() * 400) + (i % 9 === 0 ? 0 : 5)]);
      });
      const fileBase64 = writeXlsx(rows).toString('base64');
      const preview = await call('POST', `/distributors/${id}/price-lists/preview`, { fileBase64 }, auth);
      await call('POST', `/distributors/${id}/price-lists`, { fileBase64, fileName: `prays-${d.tin}.xlsx`, mapping: preview.mapping }, auth);
    }
  }
  // Mijozlar ro'yxati: «Misol Healthcare» faqat ikki dorixonaga ko'rinadi (biri — namoyish tuguni dorixonasi).
  const tenants = (await call<{ items: { id: string; tin: string }[] }>('GET', '/tenants', undefined, auth)).items;
  await call('PUT', `/distributors/${ids[2]}/clients`, { tenantIds: tenants.filter((t) => ['300000001', '301100221'].includes(t.tin)).map((t) => t.id) }, auth);

  // Sun'iy dorixonalardan bir nechta buyurtma (turli holatda) — operator panelida kuzatuvni ko'rsatish uchun.
  const node = (tin: string) => `Node ${nodeTokens[tin]}`;
  const orders: { tin: string; dist: number; take: number[]; action?: 'accept' | 'reject' | 'ship'; comment?: string }[] = [
    { tin: '301100221', dist: 0, take: [0, 3, 5, 8, 12], action: 'accept', comment: 'Ertaga 10:00 gacha yetkazamiz' },
    { tin: '301100221', dist: 1, take: [1, 2, 9], action: 'ship' },
    { tin: '302200332', dist: 0, take: [4, 6, 7, 10, 14, 15], action: 'reject', comment: 'Omborda qolmagan, ertaga yangi prays' },
    { tin: '302200332', dist: 1, take: [11, 13] },
  ];
  let no = 100;
  for (const o of orders) {
    if (!nodeTokens[o.tin]) continue;
    const offers = (await call<{ items: { priceItemId: string; distributorId: string }[] }>('POST', '/node/orders/offers', { mxik: catalog.map((c) => c.mxik), gtin: catalog.map((c) => c.gtin) }, node(o.tin))).items.filter((x) => x.distributorId === ids[o.dist]);
    const lines = o.take.map((k) => offers[k]).filter(Boolean).map((x, k) => ({ priceItemId: x!.priceItemId, qty: 20 + k * 10 }));
    if (!lines.length) continue;
    no += 1;
    const r = await call('POST', '/node/orders/submit', { clientOrderId: crypto.randomUUID(), number: `B-${String(no).padStart(5, '0')}`, distributorId: ids[o.dist], branchName: 'Markaziy filial', contactName: 'Mudir', lines }, node(o.tin));
    if (!o.action) continue;
    const msgs = (await call<{ items: { id: number; orderId: string; kind: string; buttons: { data: string }[][] | null }[] }>('GET', `/telegram/messages?orderId=${r.id}`, undefined, auth)).items.filter((m) => m.kind === 'order');
    const first = msgs[0];
    if (!first) continue;
    await call('POST', '/telegram/demo/press', { messageId: first.id, data: `o:${o.action === 'ship' ? 'accept' : o.action}:${r.id}` }, auth);
    if (o.action === 'ship') await call('POST', '/telegram/demo/press', { messageId: first.id, data: `o:ship:${r.id}` }, auth);
    if (o.comment) await call('POST', '/telegram/demo/message', { replyTo: first.id, text: o.comment }, auth);
  }
}
