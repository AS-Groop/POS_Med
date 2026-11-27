# Holat: nima tayyor, nima qoralama, nima yo'q

Oxirgi yangilanish: 2026-11-27 (operator tomoni va dorixona tuguni qo'shilgandan keyin). Bu fayl har bir mazmunli o'zgarishda yangilanadi.

Belgilar: **Tayyor** — yozilgan va avtomatik test bilan tekshirilgan. **Sinalgan (qo'lda)** — brauzerda asosiy oqim
ochib ko'rilgan, avtomatik UI testi yo'q. **Qoralama** — yozilgan, lekin haqiqiy tashqi tizim yoki jihoz bilan sinalmagan.
**Yo'q** — hali boshlanmagan.

Umumiy xulosa: tizim namoyish va ishlab chiqish uchun ishlaydi; **haqiqiy savdoda ishlatishga tayyor emas** (fiskal integratsiya yo'q).

## Avtomatik tekshiruv

`pnpm check` → typecheck (9 paket), 64 ta test (`packages/domain` 32, `apps/server` 13, `apps/pos` 11, `apps/hub` 8), uchala veb-interfeys yig'iladi.
Testlar PGlite (jarayon ichidagi haqiqiy PostgreSQL) ustida; kassa testlari haqiqiy tugun ilovasi bilan, markaz testlari haqiqiy tugun
bilan birga ishlaydi (tarmoq va vaqt test tomonidan boshqariladi). Haqiqiy PostgreSQL serverida hali ishga tushirilmagan.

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

## 3. Dorixona tuguni (`apps/server`) — dorixonaning ichidagi server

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
| Litsenziya nazorati (bosqichlar, modullar, kassa/filial chegarasi), oflayn tekshiruv | Tayyor |
| Markaziy serverga ulanish, holat yuborish, ma'lumot nusxasini yuborish | Tayyor |
| Boshqaruv panelini tugunning o'zidan berish; CSV eksport (tovar, qoldiq, cheklar) | Tayyor |
| Tugunni dorixonada ishga tushirish (`node-main.ts`: PostgreSQL yoki o'rnatilgan PGlite) | **Qoralama** — o'rnatuvchi, Windows xizmati, HTTPS, avtoyangilanish yo'q; PGlite rejimi yuk ostida sinalmagan |
| Bir tashkilotda bir nechta tugun (har filialda o'z oflayn tuguni) | **Yo'q** — hozir bitta tashkilot = bitta tugun |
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

Qo'shimcha: «Sozlamalar → Obuna va ulanish» (holat, markazga ulash, eksport) qo'lda ochib ko'rilgan; obuna ogohlantirishi va
tarifga kirmaydigan bo'limlarni yashirish yozilgan, ekranda cheklangan holat qo'lda sinalmagan (server tomoni testlangan).

## 6. Markaziy server (`apps/hub`) — operator tomoni

| Narsa | Holat |
|---|---|
| Operatorlar (admin / hisob-kitob / qo'llab-quvvatlash), kirish, jurnal | Tayyor |
| Tariflar (narx, modullar, kassa va filial chegarasi) | Tayyor |
| Dorixonalar, sinov muddati, to'lovni qayd qilish va muddatni uzaytirish, qo'lda to'xtatish/tiklash | Tayyor |
| Imzolangan litsenziya berish (Ed25519), tugunni ulash (bir martalik kod, STIR tekshiruvi) | Tayyor |
| Kuzatuv: tugun holati, kassalar, savdo, ogohlantirishlar, yig'ma ko'rinish | Tayyor |
| Ma'lumot nusxasini qabul qilish; sabab va jurnal bilan ko'rish | Tayyor |
| Nusxadan tugunni tiklash vositasi | **Yo'q** |
| To'lov tizimlari (Click, Payme) bilan avtomatik bog'lash, hisob-faktura chiqarish | **Yo'q** — to'lov qo'lda qayd qilinadi |
| Xabarnomalar (muddat tugashi, tugun oflayn) — SMS/Telegram/e-pochta | **Yo'q** — faqat panelda ko'rinadi |
| Tugunlarga masofadan buyruq (yangilash, sozlama yuborish) | **Yo'q** |
| Ikki bosqichli kirish (operatorlar uchun) | **Yo'q** |

## 7. Operator paneli (`apps/operator`)

Barcha sahifalar yozilgan va yig'iladi. Qo'lda ochib ko'rilgan (haqiqiy tugun ulangan holda): kirish, umumiy holat, dorixona tafsiloti.
Yozilgan, lekin ekranda qo'lda sinalmagan: dorixona yaratish, to'lov, to'xtatish, tahrirlash, ma'lumot nusxasi oynasi, tariflar, operatorlar,
jurnal (ular chaqiradigan server yo'llari testlangan).

## Ma'lum cheklovlar va texnik qarz

- Litsenziya ochiq kaliti tugunga birinchi ulanishda qabul qilinadi (trust-on-first-use); o'rnatuvchi paydo bo'lgach dastur bilan birga beriladi.
- Tugun ↔ markaz va kassa ↔ tugun aloqasi kodda HTTP; ishchi muhitda HTTPS (teskari proksi yoki sertifikat) shart.
- Nusxada o'chirilgan qatorlar (masalan bekor qilingan kirimning markirovka kodlari) o'chirilmaydi.
- Obuna cheklovi dasturiy: tugun kompyuteriga to'liq kirish huquqi bor odam uni aylanib o'tishi mumkin (kod ochiq ishlaydi). Haqiqiy himoya shartnoma va yangilanishlar orqali.

- Kassa tokeni va qurilma kaliti lokal faylda ochiq saqlanadi (desktop qobig'ida OS himoyasiga o'tkaziladi).
- Fiskal modul bekor qilgan chekda bazada bo'lmagan (noma'lum) markirovka kodi "omborda" holatiga qaytishi mumkin (`revertCodes`).
- Veb-panel tokeni `sessionStorage` da; ikki bosqichli kirish yo'q.
- `pnpm demo:server` faqat namoyish uchun: PGlite bitta ulanishli, ishchi yuk uchun emas.
- Ishga tushirish `tsx` orqali (manba koddan); ishchi muhit uchun yig'ilgan to'plam tayyorlanmagan.

## Keyingi qadamlar (tavsiya etilgan tartib)

1. Operatorga integratsiya xati, parallel ravishda reyestrdagi kassa egasi bilan muzokara → `FiscalModule` ning haqiqiy amalga oshirilishi.
2. Dorixona uchun o'rnatuvchi: tugun (Windows xizmati) + kassa (desktop qobiq), chek printeri, kalitlarni OS himoyasida saqlash, HTTPS.
3. Markaziy serverni joylashtirish: haqiqiy PostgreSQL, HTTPS, zaxira nusxa, xabarnomalar (muddat, oflayn tugun).
4. Didox hamkorlik tokeni → `didox.ts` va `parseInvoice` ni test muhitida tekshirish, E-IMZO orqali token va imzo.
5. Bitta dorixonada sinov: tovar bazasini import qilish (Excel/1C), boshlang'ich qoldiq.
6. Asl Belgisi va elektron retsept integratsiyasi (hujjatlar olingach).
