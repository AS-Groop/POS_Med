/** Namoyish ma'lumotlari toza bazaga xatosiz yuklanishini va kutilgan holatlarni yaratishini tekshiradi. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { type Db, createPgliteDb, migrate } from '../src/db.ts';
import type { App } from '../src/http.ts';
import { DEMO, seedDemo } from '../src/seed.ts';

let db: Db;
let app: App;

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db);
  app = await buildApp(db, { jwtSecret: 'seed-secret-seed-secret-seed-secret-1234', secretsKey: 'e'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: true });
});
afterAll(async () => {
  await app.http.close();
  await db.close();
});

describe('namoyish ma\'lumotlari', () => {
  it('yuklanadi va barcha holatlarni qamraydi', async () => {
    expect(await seedDemo(app)).toEqual({ seeded: true });
    expect(await seedDemo(app)).toEqual({ seeded: false }); // ikkinchi marta yuklanmaydi

    const one = async <T>(sql: string) => (await db.query<T>(sql)).rows;
    const count = async (sql: string) => (await one<{ n: number }>(`select count(*)::int as n from ${sql}`))[0]!.n;
    expect(await count('products')).toBeGreaterThanOrEqual(50);
    expect(await count('users')).toBe(8);
    expect(await count('sales where type = \'sale\'')).toBeGreaterThan(100);
    expect(await count('sales where type = \'refund\'')).toBeGreaterThanOrEqual(5);
    expect(await count('shifts where closed_at is null')).toBe(1);

    // Har bir hujjat turi va holati bor.
    const docs = (await one<{ kind: string; status: string }>('select distinct kind, status from documents')).map((d) => `${d.kind}:${d.status}`);
    expect(docs).toEqual(expect.arrayContaining([
      'receipt:posted', 'receipt:draft', 'receipt:cancelled', 'transfer:posted', 'transfer:draft', 'write_off:posted', 'write_off:draft',
      'supplier_return:posted', 'inventory:posted', 'inventory:draft',
    ]));
    // Muddat holatlari: o'tgan, 30 va 90 kun ichida tugaydigan partiyalar qoldiqda bor.
    const expiry = (await one<{ expired: number; soon: number; later: number }>(
      `select count(*) filter (where b.expiry_date < current_date)::int as expired,
              count(*) filter (where b.expiry_date between current_date and current_date + 30)::int as soon,
              count(*) filter (where b.expiry_date between current_date + 31 and current_date + 90)::int as later
       from stock_balances s join batches b on b.id = s.batch_id where s.units > 0`,
    ))[0]!;
    expect(expiry.expired).toBeGreaterThanOrEqual(1);
    expect(expiry.soon).toBeGreaterThanOrEqual(3);
    expect(expiry.later).toBeGreaterThanOrEqual(2);
    expect(await count('batches where blocked')).toBeGreaterThanOrEqual(1);
    expect((await one<{ kind: string }>('select distinct l.kind from stock_balances s join locations l on l.id = s.location_id where s.units > 0')).map((r) => r.kind).sort()).toEqual(['fridge', 'quarantine', 'sale', 'storage']);
    expect(await count('stock_balances where units < 0')).toBe(0);

    const alerts = (await one<{ kind: string }>('select distinct kind from alerts')).map((a) => a.kind);
    expect(alerts).toEqual(expect.arrayContaining(['SHORT_EXPIRY_RECEIVED', 'MARKING_DOUBLE_SALE', 'CASH_DISCREPANCY']));
    expect(alerts).not.toContain('TOTAL_MISMATCH');
    expect(alerts).not.toContain('POS_EVENT_REJECTED');
    expect(await count('alerts where resolved_at is not null')).toBeGreaterThan(0);
    expect(await count('edo_documents')).toBe(3);
    expect(await count('price_history')).toBe(3);

    // Barcha namoyish foydalanuvchilari kira oladi.
    for (const creds of Object.values(DEMO)) {
      const res = await app.http.inject({ method: 'POST', url: '/auth/login', payload: creds });
      expect(res.statusCode, creds.login).toBe(200);
    }
  });

  it("bosh sahifa (dashboard): hisobotlar bilan mos va rolga qarab bo'limlar yopiladi", async () => {
    let visits = 0;
    const as = async (creds: { login: string; password: string }, url: string) => {
      // Har safar yangi manzil: kirish urinishlari IP bo'yicha cheklangan (X5).
      const token = (await app.http.inject({ method: 'POST', url: '/auth/login', payload: creds, remoteAddress: `10.0.0.${++visits}` })).json().token;
      const res = await app.http.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });
      expect(res.statusCode, `${creds.login} ${url}`).toBe(200);
      return res.json();
    };
    const owner = await as(DEMO.owner, '/dashboard/overview?days=14');
    expect(owner.sales.days).toHaveLength(14);
    expect(owner.period.to).toBe(owner.sales.days[13].day);
    // Sof tushum Savdo hisobotidagi bilan aynan bir xil.
    const report = await as(DEMO.owner, `/reports/sales-summary?from=${owner.period.from}&to=${owner.period.to}`);
    const reportNet = report.byDay.reduce((a: number, d: any) => a + Number(d.saleTotal) - Number(d.refundTotal), 0);
    expect(Number(owner.sales.totals.net)).toBe(reportNet);
    expect(owner.sales.days.reduce((a: number, d: any) => a + Number(d.net), 0)).toBe(reportNet);
    expect(owner.sales.totals.saleCount).toBeGreaterThan(50);
    // To'lov turlari yig'indisi = sof tushum (naqddan qaytim ayirilgan).
    expect(owner.sales.payments.reduce((a: number, p: any) => a + Number(p.amount), 0)).toBe(reportNet);
    expect(owner.sales.heat.reduce((a: number, h: any) => a + h.count, 0)).toBe(owner.sales.totals.saleCount);
    expect(owner.sales.openShifts).toHaveLength(1);
    expect(owner.sales.cashiers.length).toBeGreaterThanOrEqual(2);
    expect(Number(owner.profit.totals.revenue)).toBe(reportNet);
    expect(Number(owner.profit.totals.cost)).toBeGreaterThan(0);
    expect(owner.stock.expiry.map((e: any) => e.bucket)).toEqual(['expired', 'd30', 'd90', 'd180', 'later']);
    expect(owner.stock.expiry[0].batches).toBeGreaterThanOrEqual(1);
    expect(owner.stock.expiry.reduce((a: number, e: any) => a + Number(e.value), 0)).toBe(Number(owner.stock.retailValue));
    expect(owner.stock.costValue).not.toBeNull();
    expect(owner.alerts.critical).toBeGreaterThan(0);

    // Kassir savdoni ko'radi, foyda va tannarxni ko'rmaydi; omborchi savdoni ham ko'rmaydi.
    const cashier = await as(DEMO.cashier, '/dashboard/overview?days=7');
    expect(cashier.sales.days).toHaveLength(7);
    expect(cashier.profit).toBeNull();
    expect(cashier.stock.costValue).toBeNull();
    const storekeeper = await as(DEMO.storekeeper, '/dashboard/overview');
    expect(storekeeper.sales).toBeNull();
    expect(storekeeper.profit).toBeNull();
    expect(storekeeper.stock.lowStock).toBeTypeOf('number');
    const bad = await app.http.inject({ method: 'GET', url: '/dashboard/overview?days=5', headers: { authorization: `Bearer ${(await app.http.inject({ method: 'POST', url: '/auth/login', payload: DEMO.owner })).json().token}` } });
    expect(bad.statusCode).toBe(400);
  });
});
