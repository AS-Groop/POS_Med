import { describe, expect, it } from 'vitest';
import { STANDARD_UNIT_NAMES, isStandardUnitName, unitNameOptions } from '../src/index.ts';

describe('tovar birliklari ro\'yxati', () => {
  it('standart ro\'yxat "dona" bilan boshlanadi, takrorsiz va kichik harfda', () => {
    expect(STANDARD_UNIT_NAMES[0]).toBe('dona');
    expect(new Set(STANDARD_UNIT_NAMES).size).toBe(STANDARD_UNIT_NAMES.length);
    for (const u of STANDARD_UNIT_NAMES) expect(u).toBe(u.trim().toLowerCase());
    for (const u of ['tabletka', 'kapsula', 'ampula', 'flakon', 'tuba', 'paketcha', 'pachka']) expect(STANDARD_UNIT_NAMES).toContain(u);
  });

  it('katta-kichik harf va bo\'sh joy farqi standartni o\'zgartirmaydi', () => {
    expect(isStandardUnitName(' Tabletka ')).toBe(true);
    expect(isStandardUnitName('rulon bint')).toBe(false);
  });

  it('dorixonaning o\'z birliklari standartdan keyin, takrorsiz, alifbo tartibida qo\'shiladi', () => {
    const options = unitNameOptions(['tabletka', 'Metr', null, '', 'gramm', 'metr', 'Flakon', '  quti  ']);
    expect(options.slice(0, STANDARD_UNIT_NAMES.length)).toEqual([...STANDARD_UNIT_NAMES]);
    expect(options.slice(STANDARD_UNIT_NAMES.length)).toEqual(['gramm', 'Metr', 'quti']);
  });
});
