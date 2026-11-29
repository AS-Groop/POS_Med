/**
 * Dorilar ma'lumotnomasi: repozitoriydagi HAQIQIY fayl PGlite ga yuklanadi va qidiruv, kartochka bilan bog'lanish,
 * huquqlar hamda buzilgan faylni rad etish tekshiriladi.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { type DrugCatalogItem, isValidGtin, productDraftFromCatalog } from '@pos-med/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { type Db, createPgliteDb, migrate } from '../src/db.ts';
import { loadDrugCatalog } from '../src/drug-catalog.ts';
import type { App } from '../src/http.ts';

let db: Db;
let app: App;
let token = '';
let orgId = '';

async function call<T = any>(method: string, url: string, body?: unknown, auth: string = `Bearer ${token}`): Promise<{ status: number; body: T }> {
  const res = await app.http.inject({ method: method as 'GET', url, payload: body as object, headers: { authorization: auth } });
  return { status: res.statusCode, body: res.body ? (JSON.parse(res.body) as T) : (undefined as T) };
}
async function ok<T = any>(method: string, url: string, body?: unknown, auth?: string): Promise<T> {
  const res = await call<T>(method, url, body, auth);
  if (res.status >= 300) throw new Error(`${method} ${url} → ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body;
}
const count = async (): Promise<number> => Number((await db.query<{ n: number }>('select count(*)::int as n from drug_catalog')).rows[0]!.n);

function fixtureDir(rows: object[], meta: { version: string; rows: number }): string {
  const dir = mkdtempSync(join(tmpdir(), 'drug-catalog-'));
  writeFileSync(join(dir, 'drug-catalog.jsonl.gz'), gzipSync(rows.map((r) => JSON.stringify(r)).join('\n') + '\n'));
  writeFileSync(join(dir, 'drug-catalog.meta.json'), JSON.stringify(meta));
  return dir;
}
const ROW = {
  mxik: '03004999999999001', name: 'Sinovdori', maker: 'Sinov Farm', form: 'Tabletkalar 10 mg №20', inn: 'Sinovin', atc: 'A01AA01', cls: '03004', gtin: '',
  unit: 'tabletka', pack: 20, packText: '', benefit: '', reg: '', regCheck: '', regName: '', regInn: '', regAtc: '', regDosage: '', regMaker: '', regCountry: '',
  rx: '', regUntil: '', annulled: false,
};

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db);
  app = await buildApp(db, { jwtSecret: 'test-secret-test-secret-test-secret-1234', secretsKey: 'c'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: true });
  const setup = await ok('POST', '/setup', { orgName: 'Shifo Farm MChJ', tin: '301234567', branchName: 'Chilonzor filiali', branchAddress: 'Toshkent', ownerLogin: 'egasi', ownerName: 'Aliyev Vali', ownerPassword: 'Parol-12345' }, '');
  orgId = setup.orgId;
  token = (await ok('POST', '/auth/login', { login: 'egasi', password: 'Parol-12345' }, '')).token;
});
afterAll(async () => {
  await app.http.close();
  await db.close();
});

describe('dorilar ma\'lumotnomasi', () => {
  it('yuklanmaguncha bo\'sh; haqiqiy fayl to\'liq yuklanadi va qayta yuklanmaydi', async () => {
    expect(await ok('GET', '/drug-catalog/status')).toEqual({ version: null, rows: 0 });
    expect((await ok('GET', '/drug-catalog?q=paratsetamol')).items).toEqual([]);

    const first = await loadDrugCatalog(db);
    expect(first.status).toBe('loaded');
    expect(first.rows).toBe(42_796);
    expect(await count()).toBe(42_796);
    expect(await ok('GET', '/drug-catalog/status')).toEqual({ version: `${first.version}+s2`, rows: 42_796 });
    expect((await loadDrugCatalog(db)).status).toBe('current');

    // Fayl butunligi: har bir shtrix-kod 14 xonali, nazorat raqami to'g'ri va takrorlanmaydi; reyestr maydonlari faqat bog'langanlarda.
    const gtins = (await db.query<{ gtin: string }>('select gtin from drug_catalog where gtin is not null')).rows.map((r) => r.gtin);
    expect(gtins.length).toBeGreaterThan(19_000);
    expect(new Set(gtins).size).toBe(gtins.length);
    expect(gtins.every((g) => isValidGtin(g))).toBe(true);
    const stray = await db.query('select 1 from drug_catalog where reg_number is null and (reg_name is not null or rx is not null or annulled) limit 1');
    expect(stray.rows).toHaveLength(0);
    const linked = Number((await db.query<{ n: number }>('select count(*)::int as n from drug_catalog where reg_number is not null')).rows[0]!.n);
    expect(linked).toBeGreaterThan(16_000);
  }, 180_000);

  it('qidiruv: nom, shtrix-kod, MXIK; kartochka qoralamasi', async () => {
    const byName = (await ok('GET', `/drug-catalog?q=${encodeURIComponent('плавикс')}`)).items as (DrugCatalogItem & { productId: string | null })[];
    expect(byName.length).toBeGreaterThan(0);
    expect(byName.every((i) => /плавикс/i.test(i.name))).toBe(true);
    // Lotincha yozilsa ham kirillcha nom topiladi (qidiruv ustuni normallashtirilgan).
    const latin = (await ok('GET', '/drug-catalog?q=plaviks')).items as DrugCatalogItem[];
    expect(latin.map((i) => i.mxikCode).sort()).toEqual(byName.map((i) => i.mxikCode).sort());
    const item = byName.find((i) => i.gtin && i.packSize) ?? byName[0]!;
    expect(item.productId).toBeNull();

    const byMxik = (await ok('GET', `/drug-catalog?q=${item.mxikCode}`)).items;
    expect(byMxik).toHaveLength(1);
    expect(byMxik[0].mxikCode).toBe(item.mxikCode);
    if (item.gtin) {
      const byGtin = (await ok('GET', `/drug-catalog?q=${item.gtin.replace(/^0+/, '')}`)).items;
      expect(byGtin.map((i: DrugCatalogItem) => i.mxikCode)).toContain(item.mxikCode);
      // Qadoqdagi markirovka kodi skanerlansa ham shu dori topiladi.
      const byScan = (await ok('GET', `/drug-catalog?q=${encodeURIComponent(`01${item.gtin}21SKANER0000001` + '91UZF092' + 'A'.repeat(44))}`)).items;
      expect(byScan.map((i: DrugCatalogItem) => i.mxikCode)).toContain(item.mxikCode);
    }
    // Ikki so'z: ikkalasi ham uchrashi kerak.
    const two = (await ok('GET', `/drug-catalog?q=${encodeURIComponent('плавикс sanofi')}`)).items as DrugCatalogItem[];
    expect(two.length).toBeGreaterThan(0);
    expect((await ok('GET', `/drug-catalog?q=${encodeURIComponent('плавикс yoqnarsa')}`)).items).toHaveLength(0);
    // LIKE belgilari matn sifatida: hamma narsani qaytarmaydi.
    expect((await ok('GET', `/drug-catalog?q=${encodeURIComponent('%%')}`)).items).toHaveLength(0);
    expect((await call('GET', '/drug-catalog?q=a')).status).toBe(400);

    // Qoraloma POST /products ga to'g'ridan-to'g'ri yaraydi; shundan keyin ma'lumotnoma kartochkani ko'rsatadi.
    const draft = productDraftFromCatalog(item);
    expect(draft.mxikCode).toBe(item.mxikCode);
    const { id } = await ok('POST', '/products', draft);
    const again = (await ok('GET', `/drug-catalog?q=${item.mxikCode}`)).items;
    expect(again[0].productId).toBe(id);
    const product = await ok('GET', `/products/${id}`);
    expect(product.tradeName).toBe(item.name);
    if (item.gtin) expect(product.barcodes).toEqual([item.gtin]);
  });

  it('huquqlar: kassa yo\'li faqat kassa tokeni bilan; ilova roli ma\'lumotnomani o\'zgartira olmaydi', async () => {
    expect((await call('GET', '/drug-catalog/status', undefined, 'Bearer yaroqsiz')).status).toBe(401);
    expect((await call('GET', '/pos/drug-catalog?gtin=4601234567893')).status).toBe(401);
    await expect(db.tenant(orgId, (q) => q.query('delete from drug_catalog'))).rejects.toThrow();
    await expect(db.tenant(orgId, (q) => q.query("update drug_catalog set name = 'x'"))).rejects.toThrow();
    expect(await count()).toBe(42_796);
  });

  it('buzilgan fayl rad etiladi va mavjud ma\'lumotnoma o\'zgarmaydi; yangi versiya to\'liq almashtiradi', async () => {
    const version = (await ok('GET', '/drug-catalog/status')).version;
    await expect(loadDrugCatalog(db, fixtureDir([ROW], { version: 'buzilgan-1', rows: 2 }))).rejects.toThrow(/buzilgan/);
    await expect(loadDrugCatalog(db, fixtureDir([{ ...ROW, mxik: '123' }], { version: 'buzilgan-2', rows: 1 }))).rejects.toThrow(/MXIK/);
    await expect(loadDrugCatalog(db, fixtureDir([{ ...ROW, gtin: '04601234567890' }], { version: 'buzilgan-3', rows: 1 }))).rejects.toThrow(/shtrix-kod/);
    await expect(loadDrugCatalog(db, fixtureDir([ROW, ROW], { version: 'buzilgan-4', rows: 2 }))).rejects.toThrow(/takrorlangan/);
    expect(await count()).toBe(42_796);
    expect((await ok('GET', '/drug-catalog/status')).version).toBe(version);
    expect(version).toMatch(/\+s2$/);
    expect((await loadDrugCatalog(db, mkdtempSync(join(tmpdir(), 'drug-catalog-empty-')))).status).toBe('missing');

    const next = await loadDrugCatalog(db, fixtureDir([ROW, { ...ROW, mxik: '03004999999999002', name: 'Boshqadori', gtin: '04601234567893', reg: 'DV/X 00001/01/26', regCheck: 'ok', regName: 'Boshqadori', regInn: 'Boshqin', rx: 'rx', regUntil: '2031-01-01' }], { version: 'sinov-1', rows: 2 }));
    expect(next).toEqual({ status: 'loaded', version: 'sinov-1', rows: 2 });
    expect((await ok('GET', '/drug-catalog/status')).version).toBe('sinov-1+s2');
    expect(await count()).toBe(2);
    const found = (await ok('GET', '/drug-catalog?q=boshqin')).items;
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ name: 'Boshqadori', rx: 'rx', regValidUntil: '2031-01-01', gtin: '04601234567893', annulled: false });
    // Tovar kartochkalariga tegilmagan.
    expect((await ok('GET', '/products')).items).toHaveLength(1);
  });
});
