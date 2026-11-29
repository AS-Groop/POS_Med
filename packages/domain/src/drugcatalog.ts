/**
 * Dorilar ma'lumotnomasi (umumiy, barcha tashkilotlar uchun bir xil, faqat o'qiladi).
 *
 * Manba: Milliy katalog (tasnif.soliq.uz, 030 guruh) — har bir MXIK uchun bitta qator; Davlat reyestri ma'lumoti
 * faqat tasdiqlangan bog'lanish bo'lsa to'ldiriladi (`reg*` maydonlari). Tayyorlash usuli: docs/DORILAR-MALUMOTNOMASI.md.
 *
 * Ma'lumotnoma tovar kartochkasini ALMASHTIRMAYDI: u kartochkani tez va xatosiz to'ldirish uchun manba. Qadoqdagi
 * birliklar soni va birlik nomi katalog matnidan hosil qilingan TAKLIF — saqlashdan oldin foydalanuvchi tasdiqlaydi
 * (qadoq hajmi harakatdan keyin o'zgarmaydi).
 */
export interface DrugCatalogItem {
  mxikCode: string;
  /** Savdo nomi (katalogdagi brend). */
  name: string;
  /** Katalogda ko'rsatilgan ishlab chiqaruvchi. */
  maker: string | null;
  /** Dori shakli, doza va qadoq tavsifi (katalog matni). */
  form: string | null;
  /** Katalog bo'yicha xalqaro nom va ATX kodi. */
  inn: string | null;
  atc: string | null;
  /** 14 xonali GTIN (faqat nazorat raqami to'g'ri bo'lsa). */
  gtin: string | null;
  unitName: string | null;
  packSize: number | null;
  packText: string | null;
  benefitId: string | null;
  /** Davlat reyestri guvohnomasi (tasdiqlangan bog'lanish bo'lsa). */
  regNumber: string | null;
  /** 'ok' — nom va ishlab chiqaruvchi mos; 'maker' — nom mos, ishlab chiqaruvchi boshqacha yozilgan (qo'lda ko'rish kerak). */
  regCheck: 'ok' | 'maker' | null;
  regName: string | null;
  regInn: string | null;
  regAtc: string | null;
  regDosage: string | null;
  regMaker: string | null;
  regCountry: string | null;
  /** Reyestr bo'yicha berilish sharti: 'rx' — retsept bo'yicha, 'otc' — retseptsiz, null — noma'lum. */
  rx: 'rx' | 'otc' | null;
  regValidUntil: string | null;
  /** Guvohnoma bekor qilinganlar ro'yxatida. */
  annulled: boolean;
}

/** Tovar kartochkasi formasi uchun boshlang'ich qiymatlar (POST /products tanasi bilan mos). */
export interface ProductDraftFromCatalog {
  tradeName: string;
  inn: string;
  form: string;
  dosage: string;
  manufacturer: string;
  country: string;
  mxikCode: string;
  unitName: string;
  packSize: number;
  rx: boolean;
  barcodes: string[];
}

const clip = (value: string | null | undefined, max: number): string => (value ?? '').trim().slice(0, max);

/**
 * Ma'lumotnoma qatoridan kartochka qoralamasi. Reyestr ma'lumoti bor joyda u ustun (MNN, ishlab chiqaruvchi,
 * mamlakat, retsept sharti); doza faqat bitta qiymat bo'lsa olinadi (guvohnoma bir nechta dozani qamrashi mumkin —
 * aniq doza `form` matnida bor).
 */
export function productDraftFromCatalog(item: DrugCatalogItem): ProductDraftFromCatalog {
  const dosage = item.regDosage && !/[;\n]/.test(item.regDosage) ? item.regDosage : '';
  return {
    tradeName: clip(item.name, 500),
    inn: clip(item.regInn || item.inn, 300),
    form: clip(item.form, 300),
    dosage: clip(dosage, 300),
    manufacturer: clip(item.regMaker || item.maker, 300),
    country: clip(item.regCountry, 300),
    mxikCode: item.mxikCode,
    unitName: clip(item.unitName, 30) || 'dona',
    packSize: item.packSize && item.packSize >= 1 ? item.packSize : 1,
    rx: item.rx === 'rx',
    barcodes: item.gtin ? [item.gtin] : [],
  };
}

/** Kartochkani saqlashdan oldin foydalanuvchiga ko'rsatiladigan eslatmalar. */
export function catalogItemWarnings(item: DrugCatalogItem, today: string): string[] {
  const out: string[] = [];
  if (item.annulled) out.push('Davlat reyestrida bu dorining ro\'yxatdan o\'tkazish guvohnomasi BEKOR QILINGAN.');
  else if (item.regValidUntil && item.regValidUntil < today) out.push(`Ro'yxatdan o'tkazish guvohnomasining muddati tugagan (${item.regValidUntil}).`);
  if (!item.regNumber) out.push('Davlat reyestri bilan tasdiqlangan bog\'lanish yo\'q: MNN, ishlab chiqaruvchi va retsept shartini qadoqdan tekshiring.');
  else if (item.regCheck === 'maker') out.push('Katalog va reyestrda ishlab chiqaruvchi nomi farq qiladi: qadoqdan tekshiring.');
  if (item.regNumber && !item.rx) out.push('Reyestrda retsept sharti aniq emas: qo\'lda belgilang.');
  if (!item.packSize) out.push('Qadoqdagi birliklar soni katalogdan aniqlanmadi: qo\'lda kiriting (harakatdan keyin o\'zgarmaydi).');
  else out.push(`Qadoqdagi birliklar soni (${item.packSize}) katalog matnidan olingan taklif: saqlashdan oldin qadoq bilan solishtiring.`);
  if (!item.gtin) out.push('Katalogda shtrix-kod yo\'q: qadoqdagi shtrix-kodni skanerlab qo\'shing.');
  return out;
}
