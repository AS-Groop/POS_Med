# Android kassa

Aziz qarori (2026-12-11): «Kassa Android uchun kerak». Ilova — to'laqonli kassa: o'z bazasi bor, internetsiz ham sotadi, tugun bilan
kompyuterdagi kassa kabi almashadi. Kod markirovkasi telefon kamerasi bilan o'qiladi.

**Holat (2026-12-11):** APK yig'iladi va imzolanadi. Yadro, interfeys va kamera o'qishi kompyuterda sinalgan (pastda «Nima sinalgan»).
Bitta haqiqiy telefonda asosiy yo'l o'tdi (Xiaomi 2201117TG, Android 13, SINOV yig'masi). Chek printeri ulanmagan. Haqiqiy savdoga tayyor emas (fiskal modul yo'q).

## Qanday qurilgan

```
MainActivity (Java)
├── interfeys sahifasi  https://kassa.invalid   ← apps/pos/src/ui (kompyuterdagi bilan bitta kod)
│     KassaUi.call(id, usul, yo'l, tana)  ──┐
├── yadro sahifasi      https://yadro.invalid   ← apps/pos/src/core (kompyuterdagi bilan bitta kod), ko'rinmaydi
│     __kassaApi(...) ◄─────────────────────┘
│     KassaNative: db, file*, deviceKey, http
└── KassaCore (Java): Android SQLite, yopiq papka, Android Keystore, HttpURLConnection
```

- **Sotuv, hisob, navbat, sinxron, jurnal zanjiri, bloklar — AYNAN kompyuterdagi kod.** Android uchun faqat `node:` modullarining
  o'rnini bosuvchilar yozilgan: `src/android/shims/*` (`crypto` — @noble ustida, `sqlite` — Java ko'prigi, `fs`, `Buffer`). Yadroga yangi
  `node:` funksiyasi qo'shilsa, shu yerga ham qo'shing — aks holda `pnpm android:sinov` yiqiladi.
- **Yo'llar bitta joyda:** `src/core/routes.ts`. Kompyuterda ularni Fastify (`http.ts`), Androidda `src/android/router.ts` beradi. Yangi yo'l
  qo'shilsa ikkalasida ham ishlaydi; kassir talab qilinmaydigan yo'llar ro'yxati (`WITHOUT_CASHIER`) ham umumiy.
- **Ikki sahifa** — kompyuterdagi «interfeys ↔ lokal API» chegarasining o'zi: interfeys bazani, kalitni va tarmoqni ko'rmaydi. Tarmoq porti
  ochilmaydi, DECISIONS 52 (yadro faqat qurilmaning o'zida) buzilmaydi.
- **Interfeysda Android'ga xos kod** faqat `import.meta.env.MODE === 'android'` ostida (`ui/android.ts`, `ui/camera.tsx`). Kompyuter yig'masiga
  kamera moduli tushmaydi (DECISIONS 54: kompyuter o'zgarmaydi).
- Gradle yo'q: tashqi Java kutubxonasi yo'q, shuning uchun SDK vositalari yetadi (`scripts/android.mts`).

## Yig'ish

Kerak: JDK 17 (`JAVA_HOME`), Android SDK (`ANDROID_HOME`): `platforms/android-34`, `build-tools/34.0.0`. Telefon: Android 11 yoki yangi.

```
pnpm android:sinov    # apps/pos/android/pos-med-kassa-<versiya>-sinov.apk
```

- **SINOV yig'masi**: cheklar «FISKAL CHEK EMAS», ilova nomi «POS Med Kassa SINOV» (`uz.posmed.kassa.sinov`), nosozlikni qidirish yoqilgan.
- **Ishchi yig'ma** (`npx tsx scripts/android.mts --ishchi`): fiskal modulsiz chek urmaydi; `KASSA_KEYSTORE`, `KASSA_KEYSTORE_PASSWORD` talab qiladi.
  Ishchi imzo kaliti hali yaratilmagan. U yo'qolsa o'rnatilgan ilovalarni yangilab bo'lmaydi — zaxira nusxasi bilan saqlanadi.
- Sinov imzo kaliti `apps/pos/android/.keys/` da o'zi yaratiladi, git'ga tushmaydi. Boshqa kompyuterda yig'ilgan APK eskisining ustiga
  o'rnatilmaydi (avval o'chirish kerak, u bilan kassa bazasi ham o'chadi).

## Telefonda ishga tushirish (namoyish bilan)

1. Kompyuterda `pnpm demo:server`. Namoyish tuguni faqat shu kompyuterda tinglaydi, telefon unga USB orqali ulanadi:
   `adb reverse tcp:3000 tcp:3000`, ilovada manzil `http://127.0.0.1:3000`. Ishchi tugunga (`node-main.ts`) Wi-Fi orqali, uning manzili bilan ulanadi.
2. `adb install apps/pos/android/pos-med-kassa-0.1.0-sinov.apk` yoki APK ni telefonga ko'chirib oching.
3. Faollashtirish kodi — boshqaruv panelida Sozlamalar → Kassalar. Kompyuterdagi kassa ulangan kassa uchun kod olinsa, u uzilib qoladi:
   telefon uchun alohida kassa yarating. **Cheklar tarixi bor kassani yangi qurilmaga bermang:** yangi qurilma chek raqamini 1 dan boshlaydi,
   tugunda esa `unique (register_id, number)` bor — cheklar «Serverda qayta ishlash xatosi» bilan navbatda qolib ketadi (telefonda kuzatilgan,
   2026-12-11; Android'ga xos emas, kompyuter kassasini almashtirganda ham shunday bo'ladi). Tuzatilmagan, ochiq masala.

**Kabelsiz (Wi-Fi) ulanish.** `adb reverse` har safar kabel uzilib ulanganda o'chadi; kassa serverni topa olmay, 48 soatdan keyin
bloklanadi (2026-12-19 da telefonda aynan shunday bo'lgan). Kabelsiz ishlash uchun:

1. Kompyuterda namoyish tugunini tarmoqda oching: `pnpm demo:server:lan` (yoki `HOST=0.0.0.0`). Konsolda telefon uchun manzil chiqadi
   (`http://192.168.x.x:3000`). Windows xavfsizlik devori so'rasa — xususiy tarmoq uchun ruxsat bering. Namoyish parollari hammaga
   ma'lum (`seed.ts`), shuning uchun faqat ishonchli tarmoqda va vaqtincha.
2. Telefon/planshet shu Wi-Fi tarmog'ida bo'lsin (mobil internet orqali ko'rinmaydi).
3. Yangi qurilma: faollashtirishda shu manzilni kiriting. Allaqachon faollashtirilgan kassa: **Kassa → Server manzili** —
   manzilni almashtiradi, qayta faollashtirish kerak emas (cheklar va raqamlar joyida qoladi).

Jurnal: `adb logcat -s chromium`; sahifani tekshirish (SINOV yig'masida): kompyuterdagi Chrome → `chrome://inspect`.

## Xavfsizlik

| Talab | Android'da |
|---|---|
| Baza yaxlitligi (XAVFSIZLIK.md 3-bo'lim) | O'zgarmagan: imzolar, muhr, jurnal zanjiri, `journal.head` |
| Qurilma kaliti | Windows DPAPI o'rnida Android Keystore: kalit telefondan chiqarib bo'lmaydigan AES bilan shifrlangan. Ochilmasa yangisi yaratilmaydi |
| Baza fayli | Ilovaning yopiq papkasida; bulutga va boshqa telefonga nusxalanmaydi (`allowBackup=false`). Fayl alohida shifrlanmagan |
| Tarmoq | `https://`; `http://` faqat ichki tarmoq manziliga (10.x, 172.16–31.x, 192.168.x, 127.x, 169.254.x), ikki joyda tekshiriladi. Yo'naltirishga ergashilmaydi |
| Sertifikat | Tizim va foydalanuvchi o'rnatgan sertifikatlar (tugunning o'zi imzolagan sertifikati uchun) |
| Sahifalar | Faqat ilova ichidan, CSP bilan; tashqi sahifa ochilmaydi. Kamera ruxsati faqat interfeysga, mikrofon rad etiladi |
| Root qilingan telefon | Himoya yo'q, aniqlanmaydi — ochiq masala |

## Kamera

`ui/camera.tsx` (zxing-cpp, WebAssembly, ilova ichida — internet kerak emas). DataMatrix, EAN-13/8, UPC-A, Code 128, ITF-14, QR. GS ajratuvchisi
saqlanadi: matn emas, baytlar olinadi (`camera-read.ts`). Kod o'qilgach telefon titraydi, dori savatga tushadi — keyingi yo'l oddiy skaner bilan
bir xil (`submitQuery`). Kadrning ramka atrofidagi qismi o'qiladi. Bluetooth skaner klaviatura rejimida avvalgidek ishlashi kerak (sinalmagan).

## Nima sinalgan

- `apps/pos/test/android.test.ts`: haqiqiy yadro yig'masi soxta Java ko'prigi va haqiqiy tugun ustida — faollashtirish, kirish, smena, sotuv,
  aloqasiz sotuv, ilovani qayta ochish, navbat yuborilishi, baza o'zgartirilsa blok; o'rinbosarlar Node bilan bir xil natija beradi;
  DataMatrix va EAN-13 o'qilishi.
- Qo'lda (2026-12-11, Edge, telefon o'lchami): interfeys + yadro yig'masi, soxta kamera tasviri bilan markirovka kodini o'qish → savat → to'lov → chek.

- Haqiqiy telefonda (2026-12-11, Xiaomi 2201117TG, Android 13, USB orqali ajratilgan sinov tuguni bilan): faollashtirish va birinchi sinxron (2–6 s),
  kirish (0,4–0,6 s), smena ochish, sotuv (chek 0,2–0,5 s), aloqasiz kirish va sotuv, ilovani majburan yopib qayta ochish (blok yo'q, cheklar joyida),
  aloqa tiklangach navbat o'zi ketishi, haqiqiy dori qutisidagi DataMatrix kamera bilan o'qilib ma'lumotnomadan topilishi (fokus bilan 6 s gacha).

## Haqiqiy telefonda hali tekshirilmagan

1. Qaytarish, smenani yopish, kechiktirilgan chek, retseptli dori.
2. Aynan sotuv paytida ilova yopilishi; telefon uzoq uyqudan chiqqanda sinxron.
3. Kamera bilan o'qilgan markirovkali dorini sotish (sinov bazasida qutidagi dori yo'q edi), EAN-13, chiroq tugmasi, titrash, ruxsat rad etilgan holat.
4. Wi-Fi va HTTPS orqali ulanish, o'zi imzolangan sertifikat.
5. Ekranni burish, klaviatura ochilganda joylashuv, katta tizim shrifti, boshqa telefon va planshetlar, Bluetooth skaner.

## Hali yo'q

- **Chek printeri haqiqiy qurilmada sinalmagan.** Printer tanlash (Kassa → Printer sozlamalari) va uzatish yozilgan: juftlangan
  Bluetooth (SPP), USB (OTG) va tarmoq printeri — `KassaPrinter.java`, `src/android/printer.ts`; tartibi `docs/QURILMALAR.md`
  («Android'da printer»). Faqat BLE printerlar va ilova ichidan juftlash yo'q.
- Fiskal modul — kompyuterdagi kabi faqat interfeys (`packages/fiscal`). Android uchun modul drayveri operator bilan alohida kelishiladi.
- Ishchi imzo kaliti, Google Play yoki boshqa tarqatish yo'li, avtomatik yangilanish.
- iPhone: so'ralmagan. Yadro va interfeys shu holda yaraydi, faqat qobiq qismi Swift'da qayta yoziladi.
