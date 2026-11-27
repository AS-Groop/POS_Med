import { describe, expect, it } from 'vitest';
import { type LicensePayload, addMonths, evaluateLicense, licenseAllows } from '../src/index.ts';
import { generateLicenseKeyPair, signLicense, verifyLicense } from '../src/node.ts';

describe('litsenziya', () => {
  const payload: LicensePayload = {
    v: 1, licenseId: 'l1', tenantId: 't1', nodeId: 'n1', tenantName: 'Namuna', tin: '300000001', plan: 'standart', modules: ['edo'],
    maxRegisters: 2, maxBranches: 1, issuedAt: '2026-11-01T00:00:00Z', paidUntil: '2026-11-30', graceDays: 5, restrictDays: 10, offlineLimitDays: 30, revoked: false,
  };
  const at = (iso: string, extra: Partial<{ lastHubContactAt: number; highWater: number }> = {}) =>
    evaluateLicense(payload, { now: Date.parse(iso), lastHubContactAt: extra.lastHubContactAt ?? Date.parse(iso), highWater: extra.highWater ?? null });

  it('bosqichlar: faol, imtiyozli, cheklangan, to\'xtatilgan', () => {
    expect(at('2026-11-10T10:00:00+05:00')).toMatchObject({ stage: 'active', warning: false, daysLeft: 21 });
    expect(at('2026-11-25T10:00:00+05:00')).toMatchObject({ stage: 'active', warning: true });
    expect(at('2026-11-30T23:00:00+05:00').stage).toBe('active'); // to'langan kunning o'zi ham kiradi
    expect(at('2026-12-01T00:10:00+05:00')).toMatchObject({ stage: 'grace', reason: 'EXPIRED' });
    expect(at('2026-12-06T00:10:00+05:00').stage).toBe('restricted');
    const suspended = at('2026-12-16T00:10:00+05:00');
    expect(suspended.stage).toBe('suspended');
    expect(suspended.salesBlockedAt).toBe(new Date(Date.parse('2026-12-15T23:59:59.999+05:00')).toISOString());
  });

  it('imkoniyatlar: o\'qish va eksport hech qachon yopilmaydi', () => {
    const restricted = at('2026-12-06T00:10:00+05:00');
    expect([licenseAllows(restricted, 'sell'), licenseAllows(restricted, 'receive'), licenseAllows(restricted, 'edo')]).toEqual([true, false, false]);
    const suspended = at('2026-12-20T00:00:00+05:00');
    expect([licenseAllows(suspended, 'sell'), licenseAllows(suspended, 'write'), licenseAllows(suspended, 'read'), licenseAllows(suspended, 'export')]).toEqual([false, false, true, true]);
    const active = at('2026-11-10T10:00:00+05:00');
    expect([licenseAllows(active, 'edo'), licenseAllows(active, 'reports')]).toEqual([true, false]); // tarifda hisobotlar yo'q
  });

  it('litsenziyasiz, bekor qilingan, uzoq aloqasiz va soat orqaga surilgan holatlar', () => {
    expect(evaluateLicense(null, { now: 0, lastHubContactAt: null, highWater: null })).toMatchObject({ stage: 'suspended', reason: 'NO_LICENSE' });
    expect(
      evaluateLicense({ ...payload, revoked: true, revokeReason: 'Shartnoma bekor qilindi' }, { now: Date.parse('2026-11-10T00:00:00Z'), lastHubContactAt: null, highWater: null }),
    ).toMatchObject({ stage: 'suspended', reason: 'REVOKED' });
    const longOffline = evaluateLicense({ ...payload, paidUntil: '2027-06-30' }, { now: Date.parse('2026-12-20T00:00:00Z'), lastHubContactAt: Date.parse('2026-11-10T00:00:00Z'), highWater: null });
    expect(longOffline).toMatchObject({ stage: 'restricted', reason: 'HUB_UNREACHABLE' });
    // Soatni orqaga surish muddatni cho'zmaydi.
    expect(at('2026-11-10T10:00:00+05:00', { highWater: Date.parse('2026-12-20T00:00:00+05:00') }).stage).toBe('suspended');
  });

  it('imzo: o\'zgartirilgan yoki boshqa kalit bilan imzolangan litsenziya rad etiladi', () => {
    const keys = generateLicenseKeyPair();
    const token = signLicense(payload, keys.privateKey);
    expect(verifyLicense(token, keys.publicKey)).toEqual(payload);
    const forged = Buffer.from(JSON.stringify({ ...payload, paidUntil: '2099-01-01' })).toString('base64url') + '.' + token.split('.')[1];
    expect(verifyLicense(forged, keys.publicKey)).toBeNull();
    expect(verifyLicense(token, generateLicenseKeyPair().publicKey)).toBeNull();
    expect(verifyLicense('axlat', keys.publicKey)).toBeNull();
  });

  it('oy qo\'shish', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
  });
});
