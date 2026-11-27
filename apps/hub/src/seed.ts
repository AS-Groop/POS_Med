/**
 * Markaziy serverning NAMOYISH ma'lumotlari: turli obuna holatidagi dorixonalar, to'lovlar tarixi,
 * onlayn va oflayn tugunlar. Hammasi O'YLAB TOPILGAN. Faqat `pnpm demo:hub` uchun.
 *
 * "Namuna Dorixona MChJ" — haqiqiy namoyish tuguni (pnpm demo:server) ulanadigan dorixona; qolganlarining
 * tugunlari sun'iy: ular API orqali ulanadi va bir marta holat yuboradi, so'ng "oxirgi aloqa" vaqti orqaga suriladi.
 */
import type { Db } from '@pos-med/db';
import { addDays } from '@pos-med/domain';
import type { Hub } from './app.ts';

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
  const call = async <T = any>(method: string, url: string, body?: unknown, auth?: string): Promise<T> => {
    const res = await hub.http.inject({ method: method as 'GET', url, payload: body as object, headers: auth ? { authorization: auth } : {} });
    if (res.statusCode >= 300) throw new Error(`Namoyish ma'lumotini yuklashda xato: ${method} ${url} → ${res.body}`);
    return JSON.parse(res.body) as T;
  };
  const fresh = (await db.query<{ n: number }>('select count(*)::int as n from operators')).rows[0]!.n === 0;
  if (fresh) await call('POST', '/setup', { login: HUB_DEMO.operator.login, fullName: 'Aziz (administrator)', password: HUB_DEMO.operator.password });
  const token = (await call('POST', '/auth/login', HUB_DEMO.operator)).token as string;
  if (!fresh) return { seeded: false, token };
  const auth = `Bearer ${token}`;
  const today = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);

  await call('POST', '/operators', { ...HUB_DEMO.billing, fullName: 'Hisob-kitob bo\'limi', role: 'billing' }, auth);
  await call('POST', '/operators', { ...HUB_DEMO.support, fullName: 'Qo\'llab-quvvatlash xizmati', role: 'support' }, auth);

  const plan: Record<string, string> = {};
  plan.boshlangich = (await call('POST', '/plans', { code: 'boshlangich', name: 'Boshlang\'ich', priceMonth: 300_000_00, modules: [], maxRegisters: 1, maxBranches: 1 }, auth)).id;
  plan.standart = (await call('POST', '/plans', { code: 'standart', name: 'Standart', priceMonth: 600_000_00, modules: ['edo', 'reports'], maxRegisters: 3, maxBranches: 1 }, auth)).id;
  plan.tarmoq = (await call('POST', '/plans', { code: 'tarmoq', name: 'Tarmoq', priceMonth: 1_500_000_00, modules: ['edo', 'reports', 'multi_branch'], maxRegisters: 20, maxBranches: 10 }, auth)).id;
  const old = await call('POST', '/plans', { code: 'eski-2025', name: 'Eski tarif (2025)', priceMonth: 250_000_00, modules: ['reports'], maxRegisters: 2, maxBranches: 1 }, auth);
  await call('PUT', `/plans/${old.id}`, { code: 'eski-2025', name: 'Eski tarif (2025)', priceMonth: 250_000_00, modules: ['reports'], maxRegisters: 2, maxBranches: 1, active: false }, auth);
  const price: Record<string, number> = { boshlangich: 300_000_00, standart: 600_000_00, tarmoq: 1_500_000_00 };

  // Haqiqiy namoyish tuguni ulanadigan dorixona: sinov muddati.
  await call('POST', '/tenants', { ...HUB_DEMO.tenant, contactName: 'Karimov Anvar', phone: '+998 90 000 00 00', address: 'Toshkent sh., Namuna ko\'chasi 1', planId: plan.standart, trialDays: 14 }, auth);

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
  return { seeded: true, token };
}
