# Holat: nima tayyor, nima qoralama, nima yo'q

Oxirgi yangilanish: 2026-11-27. Bu fayl har bir mazmunli o'zgarishda yangilanadi.

Belgilar: **Tayyor** — yozilgan va avtomatik test bilan tekshirilgan. **Sinalgan (qo'lda)** — brauzerda asosiy oqim
ochib ko'rilgan, avtomatik UI testi yo'q. **Qoralama** — yozilgan, lekin haqiqiy tashqi tizim yoki jihoz bilan sinalmagan.
**Yo'q** — hali boshlanmagan.

Umumiy xulosa: tizim namoyish va ishlab chiqish uchun ishlaydi; **haqiqiy savdoda ishlatishga tayyor emas** (fiskal integratsiya yo'q).

## Avtomatik tekshiruv

`pnpm check` → typecheck (6 paket), 50 ta test (domen 27, server 13, kassa 10), ikkala interfeys yig'iladi.
Server testlari PGlite (jarayon ichidagi haqiqiy PostgreSQL) ustida, kassa testlari haqiqiy server ilovasi bilan birga ishlaydi.
Haqiqiy PostgreSQL serverida (`pg` drayveri bilan) hali ishga tushirilmagan — kod yo'li bor, sinov yo'q.

## 1. Umumiy domen (`packages/domain`) — Tayyor

| Narsa | Holat |
|---|---|
| Pul (tiyin), yaxlitlash, taqsimlash | Tayyor |
| GS1 DataMatrix tahlili (01, 21, 17, 10, 11, 91, 92), GTIN nazorat raqami, MXIK/STIR formati | Tayyor. Haqiqiy "Asl Belgisi" kodlari namunasi bilan solishtirilmagan |
| Narx chegarasi: Rx chakana ustama 20%, referent narx, tannarxdan past narx | Tayyor. Hisoblash asosi bo'yicha ochiq savollar bor (DOMAIN.md) |
| FEFO, yaroqlilik muddati holati | Tayyor |
| Chek hisobi (chegirma taqsimoti, QQS), to'lov (naqd/karta/QR/aralash, karta turi), qisman qaytarish | Tayyor |
| Sotuv tekshiruvlari (muddat, blok, qoldiq, markirovka, retsept, narx, chegirma) | Tayyor |
| Oflayn siyosat (24 soat, ogohlantirish, soat orqaga surilishi) | Tayyor |
| Rollar va huquqlar | Tayyor |

## 2. Fiskal modul (`packages/fiscal`) — faqat interfeys

| Narsa | Holat |
|---|---|
| `FiscalModule` interfeysi, chek rekvizitlari tuzilmasi, dastlabki tekshiruv | Tayyor |
| `UnconfiguredFiscalModule` (standart: chek urilmaydi) | Tayyor |
| `TestFiscalModule` (sinov: "FISKAL CHEK EMAS") | Tayyor |
| Haqiqiy fiskal modul / hamkor kassa drayveri | **Yo'q** — protokol operator bilan shartnomadan keyin |

## 3. Markaziy server (`apps/server`)

| Narsa | Holat |
|---|---|
| Sxema, RLS (ko'p tashkilot), migratsiya | Tayyor |
| Kirish (parol xeshi, blokirovka), rollar, foydalanuvchilar, filial/joy/kassa, faollashtirish kodi | Tayyor |
| Tovar, shtrix-kod, kontragent ma'lumotnomalari | Tayyor. Umumiy (barcha mijozlar uchun) ma'lumotnoma yo'q — hozir har tashkilot o'ziniki |
| Kirim: qo'lda, narx va markirovka tekshiruvi, o'tkazish, bekor qilish | Tayyor |
| Ko'chirish, hisobdan chiqarish, yetkazib beruvchiga qaytarish | Tayyor. O'tkazilgan hujjatni bekor qilish faqat kirim uchun |
| Inventarizatsiya (surat, to'liq / nazoratdagi dorilar) | Tayyor. Kod (DataMatrix) darajasida sanoq va telefon ilovasi yo'q |
| Narxni o'zgartirish (chegara, tarix), seriyani bloklash | Tayyor |
| Kassa sinxroni (`/pos/sync`), qabul (`/pos/push`), idempotentlik, ogohlantirishlar | Tayyor. Katta bazada sahifalash yo'q (birinchi sinxron bitta javobda) |
| Hisobotlar: savdo, yalpi foyda, minimal qoldiq, predmet-miqdoriy hisob jurnali, bosh sahifa | Tayyor (asosiy). Bosma shakllar, eksport yo'q |
| Audit jurnali | Tayyor |
| EHF: JSON import, tovarga bog'lash (xotira bilan), kirim qoralamasi | Tayyor (o'ylab topilgan namuna bilan) |
| EHF: Didox API mijozi (`src/edo/didox.ts`), hujjat tahlili (`parseInvoice`) | **Qoralama** — haqiqiy Didox javobi bilan sinalmagan; so'rov parametrlari va maydon nomlari tekshirilishi kerak |
| E-IMZO imzosi, foydalanuvchi tokenini avtomatik olish, chiquvchi EHF | **Yo'q** |
| Asl Belgisi API (kodni tekshirish, muomaladan chiqarish) | **Yo'q** — kodlar faqat ichki hisobda yuritiladi |
| Elektron retsept API | **Yo'q** — ochiq hujjat topilmagan; retsept raqami chek bilan qayd qilinadi |
| Buyurtma taklifi, buxgalteriya eksporti, Excel/1C dan import | **Yo'q** |
| Ishchi muhit: zaxira nusxa, monitoring, HTTPS, deploy skriptlari | **Yo'q** (RUNBOOK.md da talablar yozilgan) |

## 4. Kassa (`apps/pos`)

| Narsa | Holat |
|---|---|
| Lokal baza (SQLite), faollashtirish, sinxron, oflayn kassir kirishi | Tayyor |
| Qidiruv (lotin/kirill), analoglar, skaner (DataMatrix / shtrix-kod) | Tayyor |
| Savat hisobi, FEFO, barcha sotuv tekshiruvlari, qisman (bo'lib) sotuv | Tayyor |
| Chek: fiskal modul orqali ikki bosqichli yakunlash, uzilishdan keyin tiklash | Tayyor (sinov moduli bilan) |
| Qaytarish (shu kassa cheki bo'yicha, qisman, karantinga) | Tayyor. Boshqa kassa cheki bo'yicha qaytarish yo'q |
| Kechiktirilgan chek, smena, X-hisobot, naqd pul kiritish/chiqarish | Tayyor |
| Navbat, takroriy yuborish, 24 soat bloklash, soat orqaga surilishi | Tayyor |
| Yaxlitlik jurnali (HMAC zanjiri, tashqi "bosh") va bloklash | Tayyor, lekin **qisman himoya**: baza shifrlanmagan, qurilma kaliti oddiy faylda |
| Kassir ekrani (React) | Sinalgan (qo'lda): faollashtirish, kirish, smena, qidiruv, skaner, to'lov, chek |
| Chek matni (rekvizitlar, sinov belgisi) | Tayyor. Printer drayveri yo'q — brauzer orqali chop etiladi |
| Desktop qobig'i (o'rnatuvchi, avtoyangilanish, OS kalit ombori), chek printeri, pul qutisi, xaridor ekrani | **Yo'q** — hozir lokal xizmat + brauzer oynasi |
| Bank terminali / QR-to'lov integratsiyasi | **Yo'q** — summa va RRN qo'lda kiritiladi |
| Chegirma kiritish ekrani, bonus/ijtimoiy karta | Yadroda chegirma bor, ekranda kiritish yo'q; bonus/ijtimoiy karta yo'q |

## 5. Veb-panel (`apps/web`)

Barcha sahifalar yozilgan va yig'iladi. Qo'lda ochib ko'rilgan: kirish, bosh sahifa, qoldiq, kirim ro'yxati va hujjati.
Qolgan sahifalar (ko'chirish, hisobdan chiqarish, inventarizatsiya, EHF, cheklar, hisobotlar, sozlamalar, audit) yozilgan,
ular chaqiradigan server yo'llari testlangan, lekin ekranning o'zi qo'lda sinalmagan. Avtomatik UI testlari yo'q.

## Ma'lum cheklovlar va texnik qarz

- Kassa tokeni va qurilma kaliti lokal faylda ochiq saqlanadi (desktop qobig'ida OS himoyasiga o'tkaziladi).
- Fiskal modul bekor qilgan chekda bazada bo'lmagan (noma'lum) markirovka kodi "omborda" holatiga qaytishi mumkin (`revertCodes`).
- Veb-panel tokeni `sessionStorage` da; ikki bosqichli kirish yo'q.
- `pnpm demo:server` faqat namoyish uchun: PGlite bitta ulanishli, ishchi yuk uchun emas.
- Ishga tushirish `tsx` orqali (manba koddan); ishchi muhit uchun yig'ilgan to'plam tayyorlanmagan.

## Keyingi qadamlar (tavsiya etilgan tartib)

1. Operatorga integratsiya xati, parallel ravishda reyestrdagi kassa egasi bilan muzokara → `FiscalModule` ning haqiqiy amalga oshirilishi.
2. Didox hamkorlik tokeni → `didox.ts` va `parseInvoice` ni test muhitida tekshirish, E-IMZO orqali token va imzo.
3. Desktop qobig'i: o'rnatuvchi, chek printeri (ESC/POS), pul qutisi, kalitni DPAPI da saqlash, bazani shifrlash.
4. Haqiqiy PostgreSQL da sinov, zaxira nusxa va tiklash tartibi, deploy.
5. Bitta dorixonada sinov: tovar bazasini import qilish (Excel/1C), boshlang'ich qoldiq.
6. Asl Belgisi va elektron retsept integratsiyasi (hujjatlar olingach).
