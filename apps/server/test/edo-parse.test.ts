/**
 * parseInvoice ni Didox rasmiy hujjatidagi namuna bilan solishtirish
 * (api-docs.didox.uz, «07. JSON документов», 2-bo'lim «Счет-фактура (ФАРМ)», 2026-11-30 holati).
 * Bu haqiqiy Didox javobi EMAS — hujjatdagi namuna; haqiqiy javob hamkorlik tokeni olingach tekshiriladi.
 */
import { describe, expect, it } from 'vitest';
import { parseInvoice } from '../src/edo/provider.ts';

const product = {
  OrdNo: 1,
  LgotaId: null,
  Serial: 'SER-000123',
  BaseSumma: '80000.00',
  ProfitRate: '25.00',
  DispenseType: 2,
  Name: 'Препарат «Пример» 500 мг, таблетки №20',
  CatalogCode: '02100000000000001',
  CatalogName: 'Лекарственное средство (пример)',
  Marks: null,
  Barcode: '',
  PackageCode: '1500001',
  PackageName: 'упаковка',
  Count: 1,
  Summa: '100000.00',
  DeliverySum: '100000.00',
  VatRate: '12',
  VatSum: '12000.00',
  ExciseRate: 0,
  ExciseSum: 0,
  DeliverySumWithVat: '112000.00',
  WithoutVat: false,
  Origin: 2,
};

const farmDoc = {
  Version: 1,
  HasMarking: false,
  FacturaType: 0,
  ProductList: { HasMedical: true, Tin: '310529901', HasVat: true, Products: [product] },
  FacturaDoc: { FacturaNo: 'SF-FARM-0000001', FacturaDate: '2026-08-04' },
  ContractDoc: { ContractNo: 'D-000456', ContractDate: '2026-08-04' },
  SellerTin: '310529901',
  Seller: { Name: '"DIDOX TECH" MCHJ' },
  BuyerTin: '302936161',
  Buyer: { Name: '"VENKON GROUP" MCHJ' },
};

/** Kalitlarni kichik harfga o'tkazadi — Didox saqlangan hujjatni shu ko'rinishda qaytaradi. */
function lowerKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(lowerKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k.toLowerCase(), lowerKeys(v)]));
  }
  return value;
}

describe('parseInvoice: Didox hujjatidagi farm hisob-faktura namunasi', () => {
  const expectParsed = (raw: unknown, fallbackId?: string) => {
    const inv = parseInvoice(raw, fallbackId);
    expect(inv.warnings).toEqual([]);
    expect(inv.number).toBe('SF-FARM-0000001');
    expect(inv.date).toBe('2026-08-04');
    expect(inv.sellerTin).toBe('310529901');
    expect(inv.sellerName).toBe('"DIDOX TECH" MCHJ');
    expect(inv.buyerTin).toBe('302936161');
    expect(inv.total).toBe(11_200_000);
    expect(inv.lines).toHaveLength(1);
    expect(inv.lines[0]).toMatchObject({
      ordNo: 1,
      mxikCode: '02100000000000001',
      packageCode: '1500001',
      barcode: null,
      series: 'SER-000123',
      basePrice: 8_000_000,
      profitRateBp: 2500,
      rx: false,
      packs: 1,
      purchasePrice: 11_200_000,
      vatRateBp: 1200,
      totalWithVat: 11_200_000,
      marks: [],
      origin: '2',
    });
    return inv;
  };

  it('yuborish ko\'rinishi (PascalCase)', () => {
    expectParsed(farmDoc, 'ABC');
  });

  it('GET /v1/documents/{id} javobi ko\'rinishi: data.json, kichik harfli kalitlar', () => {
    const inv = expectParsed({ data: { json: lowerKeys(farmDoc), document: { doc_id: 'X' } } }, '11EF000000000000000000000000AAA2');
    expect(inv.externalId).toBe('11EF000000000000000000000000AAA2');
  });

  it('retsept bilan beriladigan dori (DispenseType = 1)', () => {
    const raw = { ...farmDoc, ProductList: { ...farmDoc.ProductList, Products: [{ ...product, DispenseType: 1 }] } };
    expect(parseInvoice(raw).lines[0]?.rx).toBe(true);
  });
});
