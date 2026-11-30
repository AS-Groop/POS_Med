/**
 * E-IMZO mijozi (brauzer). E-IMZO — foydalanuvchi kompyuteridagi dastur; imzo faqat shu yerda qo'yiladi,
 * kalit va parol brauzerdan ham, serverdan ham o'tmaydi (parolni E-IMZO o'z oynasida so'raydi).
 *
 * Protokol E-IMZO 6.4.7 ning o'z API sahifasi (https://127.0.0.1:64443/apidoc.html, e-imzo.js) va Didox hujjati
 * («01. Работа с E-IMZO») bo'yicha: har bir chaqiruv — alohida WebSocket ulanish, bitta JSON xabar, bitta javob.
 *  - sahifa https da bo'lsa wss://127.0.0.1:64443, http da bo'lsa ws://127.0.0.1:64646;
 *  - birinchi `apikey` (domen + kalit): localhost va 127.0.0.1 uchun E-IMZO ochiq kalit beradi, boshqa domenga kalit
 *    E-IMZO ishlab chiquvchisidan olinadi (tugundagi `EIMZO_API_KEYS`);
 *  - `pfx.list_all_certificates` → `pfx.load_key` → `pkcs7.create_pkcs7(data64, keyId, 'no')`;
 *  - USB token: `ckc.list_ckc`, imzoda keyId o'rniga 'ckc'.
 */

const wsUrl = () => (location.protocol === 'https:' ? 'wss://127.0.0.1:64443' : 'ws://127.0.0.1:64646') + '/service/cryptapi';

export class EimzoError extends Error {}

function call<T = any>(message: Record<string, unknown>, timeoutMs = 15_000): Promise<T> {
  return new Promise((resolve, reject) => {
    let socket: WebSocket;
    try {
      socket = new WebSocket(wsUrl());
    } catch {
      reject(new EimzoError('E-IMZO ga ulanib bo\'lmadi'));
      return;
    }
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // yopilgan
      }
      fn();
    };
    const timer = setTimeout(() => finish(() => reject(new EimzoError('E-IMZO javob bermadi'))), timeoutMs);
    socket.onopen = () => socket.send(JSON.stringify(message));
    socket.onerror = () => finish(() => reject(new EimzoError('E-IMZO dasturi ishga tushmagan yoki o\'rnatilmagan. https://e-imzo.uz dan o\'rnating va ishga tushiring')));
    socket.onmessage = (event) =>
      finish(() => {
        try {
          resolve(JSON.parse(String(event.data)) as T);
        } catch {
          reject(new EimzoError('E-IMZO javobi o\'qilmadi'));
        }
      });
  });
}

const failure = (data: any, fallback: string) => new EimzoError(String(data?.reason ?? data?.message ?? fallback));

export interface EimzoKey {
  kind: 'pfx' | 'ckc';
  /** Ro'yxatda ko'rsatiladigan nom. */
  title: string;
  /** Tashkilot STIR i (sertifikatda bo'lsa). */
  tin: string | null;
  /** Jismoniy shaxs JShShIR i. */
  pinfl: string | null;
  organization: string | null;
  validTo: Date | null;
  expired: boolean;
  /** pfx: load_key argumentlari. */
  args?: [string, string, string, string];
  deviceId?: string;
}

/** Sertifikat alias satrini maydonlarga ajratadi: "cn=...,o=...,1.2.860.3.16.1.1=STIR,1.2.860.3.16.1.2=JShShIR,validto=...". */
export function parseAlias(alias: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of alias.split(/,(?=[a-z0-9.]+=)/i)) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim();
  }
  return out;
}

const parseDate = (s: string | undefined): Date | null => {
  if (!s) return null;
  const d = new Date(s.replace(/\./g, '-').replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : d;
};

let initializedFor = '';

/** E-IMZO borligini tekshiradi va API kalitini o'rnatadi. */
export async function eimzoInit(apiKeys: [string, string][]): Promise<{ version: string }> {
  const version = await call<{ success: boolean; major: string; minor: string; patch?: string }>({ name: 'version' });
  if (!version?.success) throw failure(version, 'E-IMZO versiyasi aniqlanmadi');
  const host = location.hostname.toLowerCase();
  if (initializedFor !== host) {
    if (!apiKeys.some(([d]) => d === host)) {
      throw new EimzoError(`Panel «${host}» manzilida ochilgan: E-IMZO bu domen uchun API kalit talab qiladi. Panelni shu kompyuterda http://127.0.0.1 orqali oching yoki administrator EIMZO_API_KEYS ni sozlasin`);
    }
    const res = await call<{ success: boolean; reason?: string }>({ name: 'apikey', arguments: apiKeys.flat() });
    if (!res?.success) throw failure(res, 'E-IMZO API kaliti qabul qilinmadi');
    initializedFor = host;
  }
  return { version: [version.major, version.minor, version.patch].filter(Boolean).join('.') };
}

/** Kompyuterdagi kalitlar (.pfx) va ulangan USB tokenlar. */
export async function listKeys(): Promise<EimzoKey[]> {
  const keys: EimzoKey[] = [];
  const pfx = await call<{ success: boolean; certificates?: { disk: string; path: string; name: string; alias: string }[]; reason?: string }>({ plugin: 'pfx', name: 'list_all_certificates' });
  if (!pfx?.success) throw failure(pfx, 'Kalitlar ro\'yxati olinmadi');
  for (const c of pfx.certificates ?? []) {
    const a = parseAlias(c.alias);
    const validTo = parseDate(a.validto);
    keys.push({
      kind: 'pfx',
      title: a.cn ?? c.name,
      tin: a['1.2.860.3.16.1.1'] ?? null,
      pinfl: a['1.2.860.3.16.1.2'] ?? null,
      organization: a.o ?? null,
      validTo,
      expired: Boolean(validTo && validTo.getTime() < Date.now()),
      args: [c.disk, c.path, c.name, c.alias],
    });
  }
  const ckc = await call<{ success: boolean; devices?: { type: string; deviceID: string }[] }>({ plugin: 'ckc', name: 'list_ckc' }).catch(() => null);
  for (const d of ckc?.success ? (ckc.devices ?? []) : []) {
    keys.push({ kind: 'ckc', title: `USB token: ${d.deviceID}`, tin: null, pinfl: null, organization: null, validTo: null, expired: false, deviceId: d.deviceID });
  }
  return keys;
}

/** Kalitni yuklaydi (E-IMZO parolni o'z oynasida so'raydi). */
async function keyIdOf(key: EimzoKey): Promise<string> {
  if (key.kind === 'ckc') return 'ckc';
  const res = await call<{ success: boolean; keyId?: string; reason?: string }>({ plugin: 'pfx', name: 'load_key', arguments: key.args }, 180_000);
  if (!res?.success || !res.keyId) throw failure(res, 'Kalit yuklanmadi (parol noto\'g\'ri yoki bekor qilindi)');
  return res.keyId;
}

/** base64 ma'lumotni imzolaydi (PKCS#7, ma'lumot ichida — Didox talabi). */
export async function signBase64(key: EimzoKey, data64: string): Promise<{ pkcs7: string; signatureHex: string }> {
  const keyId = await keyIdOf(key);
  const res = await call<{ success: boolean; pkcs7_64?: string; signature_hex?: string; reason?: string }>({ plugin: 'pkcs7', name: 'create_pkcs7', arguments: [data64, keyId, 'no'] }, 180_000);
  if (!res?.success || !res.pkcs7_64 || !res.signature_hex) throw failure(res, 'Imzo qo\'yilmadi');
  return { pkcs7: res.pkcs7_64, signatureHex: res.signature_hex };
}

/** UTF-8 matn → base64. */
export const toBase64 = (text: string): string => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
