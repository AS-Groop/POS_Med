import { describe, expect, it } from 'vitest';
import { type DrugCatalogItem, catalogItemWarnings, productDraftFromCatalog } from '../src/index.ts';

const BASE: DrugCatalogItem = {
  mxikCode: '03004098001027001', name: 'ПЛАВИКС®', maker: 'Sanofi Aventis France', form: 'Таблеткалар, плёнка билан қопланган 75 мг блистерлар №28(2x14)',
  inn: 'Клопидогрел', atc: 'B01AC04', gtin: '04601234567893', unitName: 'tabletka', packSize: 28, packText: 'қадоқ * 2 блистер ( 14 дона (таблетка (75 мг))',
  benefitId: '102870', regNumber: 'DV/X 00001/01/26', regCheck: 'ok', regName: 'Плавикс', regInn: 'Clopidogrel', regAtc: 'B01AC04', regDosage: '75 мг',
  regMaker: 'Sanofi Winthrop Industrie', regCountry: 'Франция', rx: 'rx', regValidUntil: '2031-01-01', annulled: false,
};

describe('dorilar ma\'lumotnomasi → tovar kartochkasi', () => {
  it('reyestr ma\'lumoti ustun, qadoq va shtrix-kod katalogdan', () => {
    expect(productDraftFromCatalog(BASE)).toEqual({
      tradeName: 'ПЛАВИКС®', inn: 'Clopidogrel', form: BASE.form, dosage: '75 мг', manufacturer: 'Sanofi Winthrop Industrie', country: 'Франция',
      mxikCode: '03004098001027001', unitName: 'tabletka', packSize: 28, rx: true, barcodes: ['04601234567893'],
    });
  });

  it('reyestrsiz qator: faqat katalog, retsept belgilanmaydi, xavfsiz standartlar', () => {
    const draft = productDraftFromCatalog({
      ...BASE, gtin: null, unitName: null, packSize: null, regNumber: null, regCheck: null, regName: null, regInn: null, regAtc: null, regDosage: null,
      regMaker: null, regCountry: null, rx: null, regValidUntil: null,
    });
    expect(draft).toMatchObject({ inn: 'Клопидогрел', manufacturer: 'Sanofi Aventis France', country: '', dosage: '', unitName: 'dona', packSize: 1, rx: false, barcodes: [] });
  });

  it('bir nechta dozali guvohnomada doza olinmaydi; uzun matn kesiladi', () => {
    expect(productDraftFromCatalog({ ...BASE, regDosage: '2,5 мг; 5 мг; 10 мг' }).dosage).toBe('');
    expect(productDraftFromCatalog({ ...BASE, form: 'x'.repeat(400) }).form).toHaveLength(300);
  });

  it('eslatmalar: bekor qilingan, muddati o\'tgan, reyestrsiz, qadoq noma\'lum', () => {
    const today = '2026-11-29';
    expect(catalogItemWarnings(BASE, today).join(' ')).toMatch(/taklif/);
    expect(catalogItemWarnings(BASE, today).join(' ')).not.toMatch(/BEKOR|tugagan|yo'q/);
    expect(catalogItemWarnings({ ...BASE, annulled: true }, today).join(' ')).toMatch(/BEKOR QILINGAN/);
    expect(catalogItemWarnings({ ...BASE, regValidUntil: '2026-01-01' }, today).join(' ')).toMatch(/muddati tugagan/);
    expect(catalogItemWarnings({ ...BASE, regCheck: 'maker' }, today).join(' ')).toMatch(/ishlab chiqaruvchi nomi farq/);
    const bare = catalogItemWarnings({ ...BASE, regNumber: null, regCheck: null, rx: null, packSize: null, gtin: null }, today).join(' ');
    expect(bare).toMatch(/bog'lanish yo'q/);
    expect(bare).toMatch(/aniqlanmadi/);
    expect(bare).toMatch(/shtrix-kod yo'q/);
  });
});
