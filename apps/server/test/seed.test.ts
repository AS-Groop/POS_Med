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
});
