import { describe, expect, it } from 'vitest';
import { dateText, distributorActionAllowed, guessPriceMapping, pickCheapest, priceTextToTiyin, quantityText, suggestPacks } from '../src/orders.ts';

describe('Prays matnini o\'qish', () => {
  it('narx: turli yozuvlar aniq tiyinga, suzuvchi nuqtasiz', () => {
    expect(priceTextToTiyin('12 500,50')).toBe(1_250_050);
    expect(priceTextToTiyin('12,500.50')).toBe(1_250_050);
    expect(priceTextToTiyin('12.500,50')).toBe(1_250_050);
    expect(priceTextToTiyin('12500.5')).toBe(1_250_050);
    expect(priceTextToTiyin('12,500')).toBe(1_250_000);
    expect(priceTextToTiyin('1,250,000')).toBe(125_000_000);
    expect(priceTextToTiyin('12,5')).toBe(1_250);
    expect(priceTextToTiyin('12499.999999999998')).toBe(1_250_000); // Excel ikkilik kasr qoldig'i
    expect(priceTextToTiyin('0.125')).toBe(13); // yarmidan yuqoriga
    expect(priceTextToTiyin('1.25E+4')).toBe(1_250_000);
    expect(priceTextToTiyin('1.25e-2')).toBe(1);
    expect(priceTextToTiyin("12 500 so'm")).toBe(1_250_000);
    expect(priceTextToTiyin(8900)).toBe(890_000);
    for (const bad of ['', 'kelishilgan', '-5', '12a', '1.2.3,4,5']) expect(() => priceTextToTiyin(bad)).toThrow();
  });

  it('qoldiq va sana', () => {
    expect(quantityText('1 200')).toBe(1200);
    expect(quantityText('>100')).toBe(100);
    expect(quantityText('12,0')).toBe(12);
    expect(quantityText('bor')).toBeNull();
    expect(dateText('31.03.2028')).toBe('2028-03-31');
    expect(dateText('2028-03-31')).toBe('2028-03-31');
    expect(dateText('31/03/28')).toBe('2028-03-31');
    expect(dateText('02.2028')).toBe('2028-02-29');
    expect(dateText('46112')).toBe('2026-03-31');
    expect(dateText('31.02.2028')).toBeNull();
    expect(dateText('—')).toBeNull();
  });

  it('ustunlarni aniqlash: sarlavha qatori qidiriladi, «Код товара» kod, «Цена с НДС» narx', () => {
    const rows = [['Prays-list'], [], ['Код товара', 'Наименование товара', 'Производитель', 'Цена с НДС', 'НДС', 'Срок годности', 'Кол-во']];
    expect(guessPriceMapping(rows)).toEqual({ headerRow: 2, columns: { code: 0, name: 1, manufacturer: 2, price: 3, vat: 4, expiry: 5, stock: 6 } });
    expect(guessPriceMapping([['Nomi', 'Narxi', 'Shtrix-kod', 'MXIK']])).toEqual({ headerRow: 0, columns: { name: 0, price: 1, gtin: 2, mxik: 3 } });
    expect(guessPriceMapping([['a', 'b'], ['1', '2']])).toBeNull();
  });
});

describe('Buyurtma qoidalari', () => {
  it('taklif: butun qadoqda; minimal qoldiq, sotuv tezligi, yo\'ldagi buyurtma', () => {
    const base = { stockUnits: 0, soldUnits: 0, days: 30, coverDays: 14, minStockUnits: 0, onOrderUnits: 0, packSize: 20 };
    expect(suggestPacks({ ...base, minStockUnits: 200 })).toBe(10);
    expect(suggestPacks({ ...base, soldUnits: 300 })).toBe(7); // 300*14/30 = 140 → 7 qadoq
    expect(suggestPacks({ ...base, soldUnits: 300, stockUnits: 100 })).toBe(2);
    expect(suggestPacks({ ...base, soldUnits: 300, stockUnits: 100, onOrderUnits: 40 })).toBe(0);
    expect(suggestPacks({ ...base, soldUnits: -50, minStockUnits: 0 })).toBe(0);
  });

  it('eng arzon taklif: qoldig\'i yetmaydigan va muddati yaqinlar chetlatiladi', () => {
    const offers = {
      a: [
        { priceItemId: '1', distributorId: 'D1', price: 100, stock: 5, expiry: '2028-01-01' },
        { priceItemId: '2', distributorId: 'D2', price: 90, stock: 1, expiry: '2028-01-01' },
        { priceItemId: '3', distributorId: 'D3', price: 80, stock: null, expiry: '2026-12-10' },
      ],
      b: [{ priceItemId: '4', distributorId: 'D2', price: 50, stock: null, expiry: null }],
      c: [],
    };
    const r = pickCheapest([{ key: 'a', packs: 3 }, { key: 'b', packs: 1 }, { key: 'c', packs: 1 }], (l) => offers[l.key as 'a'], '2027-06-01');
    expect([...r.byDistributor.keys()]).toEqual(['D1', 'D2']);
    expect(r.missing.map((l) => l.key)).toEqual(['c']);
  });

  it('distribyutor javoblari faqat ruxsat etilgan holatdan', () => {
    expect(distributorActionAllowed('accept', 'delivered')).toBe(true);
    expect(distributorActionAllowed('accept', 'cancelled')).toBe(false);
    expect(distributorActionAllowed('ship', 'delivered')).toBe(false);
    expect(distributorActionAllowed('reject', 'accepted')).toBe(true);
    expect(distributorActionAllowed('reject', 'shipped')).toBe(false);
  });
});

describe('Savatni minimal summa bilan bo\'lish', () => {
  const o = (id: string, d: string, price: number) => ({ priceItemId: id, distributorId: d, price, stock: null, expiry: null });
  it('minimal summaga yetmagan distribyutor qatorlari keyingi arzon, talabga javob beruvchiga o\'tadi', async () => {
    const { splitByMinOrder } = await import('../src/orders.ts');
    const offers: Record<string, ReturnType<typeof o>[]> = {
      a: [o('1', 'A', 100), o('2', 'B', 110)],
      b: [o('3', 'A', 200)],
      c: [o('4', 'C', 50), o('5', 'B', 55)],
    };
    const lines = [{ key: 'a', packs: 10 }, { key: 'b', packs: 10 }, { key: 'c', packs: 2 }];
    const mins: Record<string, number> = { A: 1000, B: 0, C: 500 };
    const r = splitByMinOrder(lines, (l) => offers[l.key]!, (d) => mins[d] ?? 0);
    // C (100 < 500) → B ga o'tadi (+10); A (3000) talabga javob beradi.
    expect([...r.byDistributor.keys()].sort()).toEqual(['A', 'B']);
    expect(r).toMatchObject({ moved: 1, extraCost: 10, belowMin: [] });
  });
  it('o\'tkazib bo\'lmasa — odamga ko\'rsatiladi (yarim buyurtma qilinmaydi)', async () => {
    const { splitByMinOrder } = await import('../src/orders.ts');
    const r = splitByMinOrder([{ key: 'x', packs: 1 }], () => [o('1', 'A', 100)], () => 1000);
    expect(r.belowMin).toEqual([{ distributorId: 'A', total: 100, min: 1000 }]);
    expect(r.moved).toBe(0);
  });
});

describe('Buyurtma / EHF / kirim solishtiruvi', () => {
  it('kam kelgan, ortiqcha, buyurtmada yo\'q, narx oshgan qatorlar topiladi', async () => {
    const { compareOrder } = await import('../src/orders.ts');
    const r = compareOrder(
      [{ key: 'a', name: 'A', qty: 10, price: 100 }, { key: 'b', name: 'B', qty: 5, price: 200 }, { key: 'c', name: 'C', qty: 1, price: 50 }],
      [{ key: 'a', name: 'A', qty: 10, price: 110 }, { key: 'b', name: 'B', qty: 5, price: 200 }, { key: 'd', name: 'D', qty: 2, price: 10 }],
      [{ key: 'a', name: 'A', qty: 8, price: 110 }, { key: 'b', name: 'B', qty: 5, price: 200 }, { key: 'd', name: 'D', qty: 2, price: 10 }],
    );
    const by = Object.fromEntries(r.rows.map((x) => [x.key, x.issues]));
    expect(by).toEqual({ a: ['short', 'edo_qty', 'price_up'], b: [], c: ['not_received'], d: ['not_ordered'] });
    expect(r.priceDiff).toBe(80); // A: (110-100) × 8
    expect(r.problems).toBe(3);
  });
  it('EHF va kirim hali yo\'q — faqat buyurtma', async () => {
    const { compareOrder } = await import('../src/orders.ts');
    expect(compareOrder([{ key: 'a', name: 'A', qty: 1, price: 1 }], null, null)).toMatchObject({ problems: 0, rows: [{ issues: [] }] });
  });
});
