/**
 * Maxfiy kalitlarni diskda saqlash (faqat Node).
 *
 * Windowsda kalit DPAPI bilan shifrlanadi (`ProtectedData`, standart: joriy Windows foydalanuvchisi doirasi): faylni
 * boshqa kompyuterga yoki boshqa foydalanuvchiga ko'chirib ochib bo'lmaydi. Boshqa tizimlarda (va `file` rejimida) kalit
 * oddiy faylda, faqat egasi o'qiy oladigan huquq bilan qoladi.
 *
 * Eski ochiq fayl bo'lsa: kalit himoyalangan faylga ko'chiriladi, qayta ochib tekshiriladi va shundan keyingina ochiq fayl
 * o'chiriladi. Himoyalash ishlamasa (PowerShell yo'q va h.k.) dastur ochiq fayl bilan ishlashda davom etadi va ogohlantiradi —
 * kassa ishdan to'xtamaydi, mavjud ma'lumot yo'qolmaydi.
 *
 * MUHIM: DPAPI kaliti Windows foydalanuvchi profiliga bog'liq. Windows qayta o'rnatilsa yoki dastur boshqa foydalanuvchi
 * nomidan ishga tushirilsa kalit ochilmaydi — kassa bloklanadi va qayta faollashtiriladi (docs/XAVFSIZLIK.md, RUNBOOK.md).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';

export type KeyProtection = 'dpapi' | 'dpapi-machine' | 'file';

export function keyProtectionFromEnv(value: string | undefined): KeyProtection {
  const v = (value ?? '').trim().toLowerCase();
  if (v === 'dpapi' || v === 'dpapi-machine' || v === 'file') return v;
  if (v && v !== 'auto') throw new Error(`Kalit himoyasi rejimi noto'g'ri: ${value} (auto | dpapi | dpapi-machine | file)`);
  return process.platform === 'win32' ? 'dpapi' : 'file';
}

const ENTROPY = 'pos-med/keystore/v1';

function dpapi(op: 'Protect' | 'Unprotect', data: Buffer, scope: 'CurrentUser' | 'LocalMachine'): Buffer {
  if (process.platform !== 'win32') throw new Error('DPAPI faqat Windowsda ishlaydi');
  const script = [
    'Add-Type -AssemblyName System.Security',
    '$in = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())',
    `$e = [System.Text.Encoding]::UTF8.GetBytes('${ENTROPY}')`,
    `$out = [System.Security.Cryptography.ProtectedData]::${op}($in, $e, [System.Security.Cryptography.DataProtectionScope]::${scope})`,
    '[Console]::Out.Write([Convert]::ToBase64String($out))',
  ].join('; ');
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    input: data.toString('base64'),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60_000,
  });
  return Buffer.from(out.trim(), 'base64');
}

const scopeOf = (p: KeyProtection) => (p === 'dpapi-machine' ? 'LocalMachine' : 'CurrentUser');

export interface ProtectedSecretOptions {
  /** Eski/ochiq fayl yo'li (masalan `device.key`). */
  plainFile: string;
  /** Himoyalangan fayl yo'li (masalan `device.key.dpapi`). */
  protectedFile: string;
  /** Kalit hali yo'q bo'lsa yangisini yaratadi. */
  create: () => string;
  protection: KeyProtection;
  /** Ogohlantirishlar (standart: console.warn). */
  warn?: (message: string) => void;
}

export interface ProtectedSecret {
  value: string;
  /** Kalit qayerda turibdi. */
  storage: 'dpapi' | 'file';
  /** Shu ishga tushishda ochiq fayl himoyalangan faylga ko'chirildi. */
  migrated: boolean;
}

/** Kalitni o'qiydi (yo'q bo'lsa yaratadi), imkon bo'lsa DPAPI himoyasiga o'tkazadi. */
export function loadProtectedSecret(options: ProtectedSecretOptions): ProtectedSecret {
  const { plainFile, protectedFile, protection } = options;
  const warn = options.warn ?? ((m: string) => console.warn(m));
  const scope = scopeOf(protection);

  if (existsSync(protectedFile)) {
    if (protection === 'file') throw new Error(`${protectedFile} DPAPI bilan himoyalangan: uni ochish uchun kalit himoyasi rejimi "dpapi" bo'lishi kerak`);
    let value: string;
    try {
      value = dpapi('Unprotect', Buffer.from(readFileSync(protectedFile, 'utf8').trim(), 'base64'), scope).toString('utf8');
    } catch (err) {
      throw new Error(
        `Himoyalangan kalit (${protectedFile}) ochilmadi: dastur boshqa Windows foydalanuvchisi nomidan ishga tushirilgan yoki Windows qayta o'rnatilgan bo'lishi mumkin. ${(err as Error).message}`,
      );
    }
    // Ko'chirish oxirigacha yetmagan bo'lsa (ochiq fayl qolgan) — endi o'chiramiz.
    if (existsSync(plainFile) && readFileSync(plainFile, 'utf8').trim() === value) rmSync(plainFile, { force: true });
    return { value, storage: 'dpapi', migrated: false };
  }

  const existing = existsSync(plainFile) ? readFileSync(plainFile, 'utf8').trim() : null;
  const value = existing ?? options.create();
  if (protection === 'file') {
    if (existing === null) writeFileSync(plainFile, value, { mode: 0o600 });
    return { value, storage: 'file', migrated: false };
  }

  try {
    const sealed = dpapi('Protect', Buffer.from(value, 'utf8'), scope).toString('base64');
    const tmp = `${protectedFile}.tmp`;
    writeFileSync(tmp, sealed, { mode: 0o600 });
    // Yozilgan faylni qayta ochib tekshiramiz: faqat shundan keyin ochiq nusxa o'chiriladi.
    if (dpapi('Unprotect', Buffer.from(readFileSync(tmp, 'utf8').trim(), 'base64'), scope).toString('utf8') !== value) {
      rmSync(tmp, { force: true });
      throw new Error('tekshiruvda kalit mos kelmadi');
    }
    renameSync(tmp, protectedFile);
    if (existing !== null) rmSync(plainFile, { force: true });
    return { value, storage: 'dpapi', migrated: existing !== null };
  } catch (err) {
    warn(`DIQQAT: kalitni DPAPI bilan himoyalab bo'lmadi (${(err as Error).message}). Kalit oddiy faylda qoladi: ${plainFile}`);
    if (existing === null) writeFileSync(plainFile, value, { mode: 0o600 });
    return { value, storage: 'file', migrated: false };
  }
}
