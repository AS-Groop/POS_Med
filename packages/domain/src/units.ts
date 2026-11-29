/**
 * Tovarning baza birligi nomlari (kartochkadagi "Birlik nomi" maydoni).
 *
 * Standart ro'yxat dorilar ma'lumotnomasidagi (Milliy katalog, 42 796 MXIK) birliklarning eng ko'p uchraydiganlaridan
 * olingan (2026-11-29 holati: tabletka 14 356, flakon 12 199, ampula 6 622, kapsula 3 117, tuba 1 407, paketcha 1 119,
 * pachka 1 007 ...) va dorixonada dori bo'lmagan tovarlar uchun bir nechta umumiy birlik bilan to'ldirilgan.
 * Ro'yxat majburiy emas: ro'yxatda yo'q birlik qo'lda yoziladi (server faqat 1–30 belgini tekshiradi), mavjud
 * kartochkalardagi qiymatlar o'zgartirilmaydi.
 */
export const STANDARD_UNIT_NAMES: readonly string[] = [
  'dona',
  'tabletka',
  'kapsula',
  'draje',
  'ampula',
  'flakon',
  'shprits',
  'shprits-ruchka',
  'kartrij',
  'tuba',
  'shamcha',
  'paketcha',
  'sashe',
  'paket',
  'pachka',
  'qadoq',
  'pastila',
  'yunidoz',
  'plastir',
  'butilka',
  'banka',
  'ballon',
  'konteyner',
  'juft',
  'rulon',
];

/** Birlik nomini solishtirish uchun: bo'sh joylar qisqartiriladi, kichik harf. */
export function unitNameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Nom standart ro'yxatda bormi (katta-kichik harf farqi hisobga olinmaydi). */
export function isStandardUnitName(name: string): boolean {
  const key = unitNameKey(name);
  return STANDARD_UNIT_NAMES.some((u) => u === key);
}

/**
 * Tanlov ro'yxati: avval standart birliklar, keyin dorixonaning o'zi qo'lda kiritgan (standartda yo'q) birliklar
 * alifbo tartibida. Takrorlar (katta-kichik harf farqi bilan) bitta bo'ladi, bo'sh qiymatlar tashlanadi.
 */
export function unitNameOptions(used: readonly (string | null | undefined)[] = []): string[] {
  const seen = new Set(STANDARD_UNIT_NAMES);
  const extra: string[] = [];
  for (const raw of used) {
    const name = (raw ?? '').trim().replace(/\s+/g, ' ');
    if (!name) continue;
    const key = unitNameKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    extra.push(name);
  }
  extra.sort((a, b) => a.localeCompare(b));
  return [...STANDARD_UNIT_NAMES, ...extra];
}
