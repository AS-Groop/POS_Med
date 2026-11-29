import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { keyProtectionFromEnv, loadProtectedSecret } from '../src/keystore.ts';

const dirs: string[] = [];
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), 'posmed-ks-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('kalit ombori', () => {
  it('rejim: Windowsda standart DPAPI, boshqa joyda fayl; noto\'g\'ri qiymat rad etiladi', () => {
    expect(keyProtectionFromEnv(undefined)).toBe(process.platform === 'win32' ? 'dpapi' : 'file');
    expect(keyProtectionFromEnv('file')).toBe('file');
    expect(() => keyProtectionFromEnv('xato')).toThrow();
  });

  it('file rejimi: kalit yaratiladi va qayta o\'qiladi', () => {
    const d = temp();
    const opts = { plainFile: join(d, 'k'), protectedFile: join(d, 'k.dpapi'), create: () => 'abc', protection: 'file' as const };
    expect(loadProtectedSecret(opts)).toMatchObject({ value: 'abc', storage: 'file' });
    expect(loadProtectedSecret({ ...opts, create: () => 'boshqa' }).value).toBe('abc');
  });

  it.runIf(process.platform === 'win32')('DPAPI: eski ochiq kalit himoyalangan faylga ko\'chiriladi, ochiq fayl o\'chadi, qiymat saqlanadi', () => {
    const d = temp();
    const plainFile = join(d, 'device.key');
    const protectedFile = join(d, 'device.key.dpapi');
    writeFileSync(plainFile, 'aa11bb22');
    const first = loadProtectedSecret({ plainFile, protectedFile, create: () => 'yangi', protection: 'dpapi' });
    expect(first).toEqual({ value: 'aa11bb22', storage: 'dpapi', migrated: true });
    expect(existsSync(plainFile)).toBe(false);
    expect(readFileSync(protectedFile, 'utf8')).not.toContain('aa11bb22');
    expect(loadProtectedSecret({ plainFile, protectedFile, create: () => 'yangi', protection: 'dpapi' })).toEqual({ value: 'aa11bb22', storage: 'dpapi', migrated: false });
    // DPAPI bilan himoyalangan kalitni "file" rejimida ochishga urinish — aniq xato.
    expect(() => loadProtectedSecret({ plainFile, protectedFile, create: () => 'x', protection: 'file' })).toThrow(/dpapi/);
  }, 120_000);
});
