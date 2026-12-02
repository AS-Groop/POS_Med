# Xavfsizlik: rasmiy talablar va ularning bajarilishi

Oxirgi yangilanish: 2026-11-29. Bu hujjat ikki maqsadga xizmat qiladi:

1. Dasturchi uchun — xavfsizlik qayerda va qanday ishlaydi, nima hali yopilmagan.
2. Ekspertiza uchun («Kiberxavfsizlik markazi» DUK xulosasi, «Yangi texnologiyalar» ILM markazi — fiskal ma'lumotlar operatori xulosasi) —
   virtual kassaga qo'yiladigan texnik talablarning har biri dasturda qanday bajarilgani.

Manba: «Онлайн-НКМ ёки виртуал кассаларни Давлат реестрига киритиш тартиби» — «Виртуал кассаларга қўйиладиган техник талаблар» bo'limi
(loyiha fayllarida `ofd-docs/online-kkm-virtual-requirements-ru.pdf`).

Belgilar: **Bajarildi** — kodda bor va avtomatik test bilan tekshirilgan. **Interfeys tayyor** — dastur tomoni yozilgan, lekin haqiqiy
fiskal modul (OFD protokoli shartnomadan keyin beriladi) ulanmaguncha to'liq ishlamaydi. **Qisman** — asosiy qism bor, kamchilik yozilgan.
**Tashqi** — dasturda yopilmaydi: hujjat, sertifikat, jihoz yoki shartnoma. **Yo'q** — hali qilinmagan.

## 1. Talablar jadvali (virtual kassa)

| # | Talab | Holat | Qanday bajarilgan / nima qoldi |
|---|---|---|---|
| 1 | Dasturiy mahsulot versiya raqami, seriya yoki litsenziya raqamiga ega bo'lishi | **Bajarildi** | Versiya `PRODUCT_VERSION` (`packages/domain/src/security.ts`). Har bir kassaning seriya raqami `PM-XXXX-XXXX-XXXX` — kassa identifikatoridan hosil bo'ladi (`registerSerial`), o'zgarmaydi. Chekda, smena hisobotida, kassa ekranida (kirish oynasi) va boshqaruv panelida («Kassalar» jadvali) ko'rinadi. Litsenziya — markaziy server imzolagan (Ed25519) obuna litsenziyasi. Reyestrga kiritilgach operator boshqa seriya formatini talab qilsa, faqat `registerSerial` o'zgaradi |
| 2 | Fiskal modulsiz foydalanish imkoni cheklangan | **Bajarildi** | Ishchi rejimda standart `UnconfiguredFiscalModule`: chek urilmaydi, kassa holatida blok (`FISCAL_NOT_READY`). Sinov rejimi faqat `--fiscal=test` bilan ochiq yoqiladi va har bir chekda «FISKAL CHEK EMAS» yoziladi |
| 3 | Ruxsatsiz foydalanishga urinilganda avtomatik bloklash | **Bajarildi** | Kassir kirishi: ketma-ket 5 ta xato paroldan keyin kassada kirish 15 daqiqaga yopiladi, holat bazada imzo bilan saqlanadi (qayta ishga tushirish blokni olib tashlamaydi), tugunga `POS_SECURITY` ogohlantirishi ketadi. Panel kirishi ham 5 xato → 15 daqiqa. Kassa tokeni tugunda bekor qilinsa (kassa o'chirilgan yoki boshqa kompyuterda qayta faollashtirilgan) — kassa birinchi aloqada `REGISTER_REVOKED` bilan bloklanadi. Kassaning lokal API si faqat 127.0.0.1 da, `Host` tekshiruvi va `SameSite=Strict` sessiya bilan |
| 4 | Ma'lumotlar bazasiga tashqi dasturlar orqali o'zgartirish kiritilganda avtomatik bloklash | **Bajarildi** (2-bo'lim) | Kassaning lokal bazasida: pul hodisalari HMAC zanjirida + zanjir oxiri bazadan tashqaridagi faylda; xavfsizlikka ta'sir qiladigan sozlamalar imzoli; ma'lumotnoma (tovar, narx, kassirlar va parol xeshlari) har sinxrondan keyin muhrlanadi; tugunga yuboriladigan navbat imzoli. Har qanday nomuvofiqlik → `TAMPERED` blok: sotuv ham, kassir kirishi ham yopiladi, tugunga kritik ogohlantirish ketadi |
| 5 | Fiskal modul nosoz holatga kelganda yoki xotirasi to'lganda avtomatik bloklash | **Interfeys tayyor** | `FiscalModuleState` da sabab kodi (`MODULE_MISSING`, `MODULE_FAULT`, `MODULE_FULL`) va `capacityLeft`; `fiscalLock()` (`packages/fiscal`) ularni `FISCAL_FAULT` / `FISCAL_MEMORY_FULL` blokiga aylantiradi, kassa chek urmaydi va ekranda sababni ko'rsatadi. Soxta modul bilan testlangan. Haqiqiy modul o'z holatini shu kodlarga aylantirishi kerak — OFD protokoli kelgach |
| 6 | 48 soat oflayn ishlagandan keyin avtomatik bloklash (VM 23, 23.01.2026 tahriri) | **Bajarildi** (kassa ↔ tugun) / **Interfeys tayyor** (fiskal modul) | Kassa tugun bilan oxirgi muvaffaqiyatli aloqadan 48 soat o'tsa bloklanadi. Chegara tashkilot sozlamasida kamaytirilishi mumkin, lekin 48 dan oshmaydi (`MAX_OFFLINE_HOURS`: sozlama tekshiruvi, `resolveSettings` va `evaluateOffline` uchala joyda cheklaydi); 4 soat qolganda ogohlantirish. Soat orqaga surilsa — `CLOCK_ROLLBACK`. Oxirgi aloqa vaqtini bazada o'zgartirish yoki o'chirish — `TAMPERED`. Fiskal modul navbatidagi eng eski yuborilmagan chek 48 soatdan oshsa — `FISCAL_OFFLINE_LIMIT` (haqiqiy modul `oldestPendingAt` ni berishi kerak). **Eslatma:** hozir "onlayn" = tugun bilan aloqa. Tugun internetsiz qolsa, kassa tugun bilan ishlayveradi; operatorga yetkazish fiskal modul navbati orqali nazorat qilinadi — u modul ulanganda kuchga kiradi |
| 7 | Shtrix-kod o'qish qurilmasini qo'llab-quvvatlash | **Bajarildi** | Klaviatura rejimidagi skaner (`ui/scanner.ts`), DataMatrix (GS1) tahlili, Azizning skaneri bilan sinalgan. `docs/QURILMALAR.md` |
| 8 | 2D-skaner / ma'lumot yig'ish terminali (ISO/IEC 15415 ga mos jihoz) | **Tashqi** (jihoz) | Dastur 2D kodni to'g'ri o'qiydi; jihozni dorixona sotib oladi. Tavsiya etiladigan skanerlar ro'yxati — o'rnatish qo'llanmasida bo'lishi kerak (hali yo'q) |
| 9 | Milliy katalog bo'yicha identifikatsiya kodlarini real vaqtda yuklash | **Qisman** | 42 796 MXIK ma'lumotnomasi tugunda (`docs/DORILAR-MALUMOTNOMASI.md`), kassaga sinxron orqali keladi. tasnif.soliq.uz bilan real vaqtli yangilash yo'q — fayl qo'lda yangilanadi |
| 10 | Barcha bank kartalari va QR orqali to'lovni shu qurilma orqali qabul qilish (VM 393) | **Interfeys tayyor** | Karta to'lovi (turi, tranzaksiya raqami) qayd qilinadi va chekka chiqadi; tranzaksiya raqami qarorda majburiy, lekin terminal ulanmaguncha vaqtincha ixtiyoriy (Aziz qarori 2026-12-02, DECISIONS 50). Terminal bilan bog'lanish uchun `CardTerminal` interfeysi (`apps/pos/src/core/payments.ts`); haqiqiy PIN-pad drayveri yo'q — raqam qo'lda kiritiladi, to'lov oynasi buni ochiq yozadi (docs/VM-943.md) |
| 11 | Yagona QR (bank) va elektron to'lov tizimlariga majburiy ulanish (VM 393) | **Interfeys tayyor** | `QrPaymentProvider` interfeysi (`payments.ts`). UzQR / Click / Payme drayveri yo'q (API kaliti va spetsifikatsiya bank orqali) |
| 12 | Kamida 6 belgili dasturiy parol yoki undan yuqori himoya | **Bajarildi** | Kassir/farmatsevt va boshqa rollar — kamida 6 belgi, egasi va menejer — kamida 8, operator (markaz) — kamida 10; bir xil belgilardan iborat parol rad etiladi (`validatePassword`). Parollar scrypt bilan xeshlanadi. Kassada kassir oflayn kirishi ham shu xesh bilan; xesh almashtirilsa — `TAMPERED` |
| 13 | Sertifikatlash organlari bergan muvofiqlik sertifikati | **Tashqi** | UNICON.UZ yoki O'zstandart |
| 14 | Mualliflik huquqini tasdiqlovchi hujjat | **Tashqi** | Intellektual mulk agentligi |
| 15 | Foydalanuvchi qo'llanmasi (davlat tilida va boshqa tillarda) | **Qisman** | O'zbek tilidagi qo'llanmalar `docs/qollanma/` da (kassa, panel, operator). Boshqa tildagi qo'llanma, o'rnatish qo'llanmasi va soliq inspektori yo'riqnomasi yo'q |
| 16 | Chekdagi raqam, harf va belgilar aniq ko'rinishi va bir xil o'qilishi | **Bajarildi** (dastur) | Lotin chek — matn, kirill — rasm (printer kod sahifalariga tayanmaydi). Standart shrift A (12×24 nuqta), 58 mm da 32 belgi. Rasm chekda katta harf ≥ 17 nuqta (2,13 mm, 203 dpi) bo'ladigan qilib vertikal masshtablanadi (`print-raw.ps1`, `MinCapDots`). B shrift (~1,5 mm) tanlansa ogohlantirish. Haqiqiy printerda o'lchash — o'rnatishda |
| 17 | Vaqt va sanani UTC+05:00 ga internet orqali moslash yoki operator serveridan olish | **Bajarildi** (kassa ↔ tugun) | Kassa har sinxronda tugun vaqtini oladi va kompyuter soati bilan farqni saqlaydi (imzo bilan); chek vaqti, oflayn muddat va boshqalar `kompyuter soati + farq` bo'yicha, Toshkent vaqtida (+05:00). Farq 1 daqiqadan oshsa kassada ogohlantirish. Tugun kompyuteri Windows vaqt sinxronidan foydalanadi (o'rnatish talabi). Fiskal operator serveri vaqti — fiskal modul orqali, OFD protokolidan keyin |
| 18 | Fiskal ma'lumotlar bevosita fiskal modul orqali faqat operatorga uzatilishi | **Interfeys tayyor** | Kassa fiskal chekni faqat `FiscalModule.registerReceipt()` orqali ro'yxatdan o'tkazadi; fiskal belgi, QR va modul raqami faqat moduldan keladi, kassa ularni o'zi yaratmaydi (CLAUDE.md 2-qoida). Tugun va markaziy serverga fiskal ma'lumot emas, ichki hisob ma'lumoti boradi |
| 19 | Bitta fiskal moduldan bir vaqtda faqat bitta virtual kassa foydalanishi | **Bajarildi** (kassa tomoni) | Birinchi ishlagan fiskal modul seriyasi kassaga bog'lanadi (`fiscal_module` — imzoli meta, `SEALED_META`); boshqa seriyali modul ulansa `FISCAL_MODULE_MISMATCH` blok, bog'lashni bazada o'zgartirish — `TAMPERED`. Modulni boshqa kassada ishlatmaslikni operator ham nazorat qiladi |
| 20 | Chekdagi ma'lumot ustun ravishda davlat tilida | **Bajarildi** | Barcha rekvizit nomlari o'zbek tilida |
| 21 | Fiskal ma'lumotlarni shakllantirishda qasddan o'zgartirishdan himoya | **Qisman** / **Interfeys tayyor** | Kassa tomonida: chek yozuvi va uning fiskal natijasi HMAC zanjirida, o'zgartirilsa `TAMPERED`. Fiskal belgining o'zi — fiskal modulda (OFD dan keyin) |
| 22 | Chek qog'ozi ≥ 55 mm, oq qog'oz, qora yozuv, harf ≥ 2 mm | **Bajarildi** (dastur) | 58 mm printer, A shrift. 16-qatorga qarang |
| 23 | Chekdagi majburiy rekvizitlar (25 ta), QR ≥ 30×30 mm | **Bajarildi** / **Interfeys tayyor** | To'liq jadval — docs/VM-943.md 2-bo'lim. To'lov shakli, tranzaksiya raqami, MXIK o'lchov birligi, shtrix-kod, retsept ID qo'shildi; rekvizitsiz tovar sotilmaydi. QR printerning o'z buyrug'i bilan ≥ 240 nuqta (30 mm) bosiladi; fiskal modul raqami, fiskal belgi va QR havolasi faqat moduldan (sinov chekida ataylab yo'q) |
| 24 | Reyestrga kiritilgan versiya; fiskal qism o'zgarsa qayta xulosa | **Tashqi** / tartib | Fiskal qism `packages/fiscal` da alohida va kichik saqlanadi — o'zgarishlar ko'rinib turadi (ARCHITECTURE.md «Fiskal chegara») |

Coordinator rejasidagi qo'shimcha bandlar:

| Band | Holat | Izoh |
|---|---|---|
| HTTPS | **Bajarildi** (dastur tomoni) | Tugun: `TLS_CERT_FILE` + `TLS_KEY_FILE` berilsa faqat HTTPS (haqiqiy sertifikat bilan sinalgan, 2026-11-29). Markaz: o'zi HTTPS yoki 127.0.0.1 + teskari proksi; tashqi manzilda HTTPS siz ishlasa ogohlantiradi. Tugun ishchi rejimda markazga faqat `https://` bilan ulanadi (`hubUrlProblem`). Kassa `https://` tugun manziliga ulanadi; o'z-o'zidan imzolangan sertifikatda kassa kompyuterida `NODE_EXTRA_CA_CERTS`. **Qolgan (tashqi):** markaz uchun domen va sertifikat (Let's Encrypt), dorixona LAN sertifikatini o'rnatuvchi chiqarishi |
| Lokal bazani shifrlash | **Qisman** (3-bo'lim) | Kalitlar Windows DPAPI bilan shifrlangan; kassa tokeni bazada AES-256-GCM bilan; tugunda tashqi tokenlar AES-256-GCM. Baza faylining o'zi shifrlanmagan — o'rnatishda BitLocker talab qilinadi |

## 2. Kassaning lokal bazasini himoyalash (apps/pos/src/core/store.ts)

| Nima | Qanday | Buzilsa |
|---|---|---|
| Chek, smena, kassa amali | Har bir yozuv `journal` ga HMAC zanjiri bilan; zanjir oxiri `journal.head` faylida (bazadan tashqarida) | `Jurnal zanjiri buzilgan`, `... ma'lumoti o'zgartirilgan`, `oxirgi yozuvlari o'chirilgan` |
| Sozlamalar (`SEALED_META`): kassa sozlamasi (oflayn chegara, obuna), server manzili va tokeni, oxirgi aloqa vaqti, eng katta ko'rilgan vaqt, server bilan soat farqi, oxirgi chek raqami, kirish bloki | Har biri `sig:<kalit>` imzosi bilan | `Sozlama tashqaridan o'zgartirilgan: ...` yoki `Sozlama o'chirilgan: ...` |
| Ma'lumotnoma: `products`, `barcodes`, `batches` (narxlar), `cashiers` (parol xeshlari), `reg_annulled` | Har sinxrondan keyin butun jadvallarning HMAC "barmoq izi" (`ref_seal`); kassir kirishida va har sinxronda tekshiriladi | `Ma'lumotnoma (tovar, narx, kassirlar) bazada tashqaridan o'zgartirilgan` |
| Tugunga yuboriladigan navbat (`outbox`) | Har bir hodisa imzosi (`mac` ustuni) | Hodisa yuborilmaydi (`rejected`), kassa bloklanadi |
| Server tokeni | AES-256-GCM, kalit qurilma kalitidan olinadi | Ochilmasa — blok |
| Imzolarni o'chirib "eski baza" qilib ko'rsatish | `journal.head` faylida `sealed: true` belgisi | `Bazadagi himoya belgilari o'chirilgan` |
| `journal.head` faylini o'chirish | Baza imzolangan va jurnalda yozuv bo'lsa | `Jurnalning tashqi nazorat fayli o'chirilgan` |

Hamma kalitlar bitta **qurilma kalitidan** (32 bayt) olinadi: Windowsda `data/device.key.dpapi` (DPAPI, joriy Windows foydalanuvchisi
doirasi), boshqa tizimlarda `data/device.key` (faqat egasi o'qiydi). Kalit bazada saqlanmaydi.

Bloklanganda: sotuv, smena amallari va kassir kirishi yopiladi; ekranda «Kassa bloklangan» va sababi. Bloklangan kassa ham navbatdagi (imzosi
to'g'ri) cheklarni tugunga yuborishda davom etadi — sotilgan narsa yo'qolmaydi. Tugunda `POS_SECURITY` (kritik) ogohlantirishi va audit yozuvi
paydo bo'ladi. Blokni dasturning o'zidan olib tashlash yo'li **ataylab yo'q**: kassa qayta faollashtiriladi (RUNBOOK.md «Kassa bloklangan bo'lsa»).

Eski baza bilan moslik: yangi versiya birinchi ishga tushganda mavjud bazani bir marta imzolaydi (ma'lumot o'zgarmaydi, token shifrlanadi) va
eski ochiq `device.key` ni DPAPI faylga ko'chiradi — himoyalangan fayl qayta ochib tekshirilgandan keyingina ochiq fayl o'chiriladi;
DPAPI ishlamasa kassa ochiq fayl bilan ishlashda davom etadi va ogohlantiradi. **Diqqat:** shundan keyin shu ma'lumotlar papkasini eski versiya
bilan ochib ishlatish (eski versiya ma'lumotnomani qayta muhrlamaydi) keyingi yangi versiya ishga tushishida `TAMPERED` beradi.

## 3. Nima himoyalanmagan (qoldiq xavf) — ekspertizaga ochiq aytiladi

1. **Baza faylining o'zi shifrlanmagan.** `node:sqlite` SQLCipher ni qo'llab-quvvatlamaydi. Ma'lumotni o'qish mumkin, sezdirmasdan
   o'zgartirib bo'lmaydi. O'rnatishda kassa va tugun kompyuterida **BitLocker** (disk shifrlash) majburiy talab sifatida yoziladi.
   To'liq baza shifrlash — desktop qobig'i/o'rnatuvchi bosqichida SQLCipher qo'llaydigan drayver bilan (DECISIONS.md 31).
2. **Shu Windows foydalanuvchisi huquqidagi hujumchi** (yoki administrator) DPAPI kalitini ochib, imzolarni qayta hisoblashi mumkin.
   Dasturiy himoya buni to'liq yopa olmaydi; fiskal ma'lumotning haqiqiy himoyasi — fiskal modulda (apparat yoki operator tomonidagi
   imzo). Kassir Windows hisobida administrator huquqi bo'lmasligi kerak (o'rnatish talabi).
3. **Tugun bazasi** (PostgreSQL/PGlite) — ishchi ma'lumot. Kirish RLS va rollar bilan; disk — BitLocker; zaxira nusxa — markazga
   (parol xeshlari va tokenlarsiz). Tugundagi jadvallarni tashqaridan o'zgartirishni aniqlash (kassadagidek muhr) yo'q — tugun dorixonaning
   o'z serveri, uni ma'lumot egasi boshqaradi; harakatlar jurnali (`stock_movements`, `audit_log`) `pos_app` roli uchun faqat qo'shiladi.
4. **Obuna cheklovi** dasturiy: tugun kompyuteriga to'liq kirish huquqi bor odam uni aylanib o'tishi mumkin (STATUS.md).
5. **Litsenziya ochiq kaliti** birinchi ulanishda qabul qilinadi (trust-on-first-use) — o'rnatuvchi chiqqach dastur bilan birga beriladi.
6. **Lokal tarmoqda HTTPS ixtiyoriy**: sertifikat berilmasa kassa ↔ tugun va panel trafigi shifrlanmaydi (tugun ishga tushishda ogohlantiradi).
7. **Panel tokeni** brauzerning `sessionStorage` ida; ikki bosqichli kirish yo'q (operatorlar uchun ham).

## 4. Fiskal modul ulanganda (OFD shartnomasidan keyin) qilinadiganlar

- `FiscalModule` ning haqiqiy amalga oshirilishi: `state()` modul holatini `FiscalFaultCode`, `pendingCount`, `oldestPendingAt`,
  `capacityLeft` bilan qaytaradi; xatolarni `FiscalError` kodlariga aylantiradi.
- Modul seriya raqamini kassa seriyasiga bog'lash (bitta modul — bitta kassa), boshqa kassada ishlatishni rad etish.
- Chekka fiskal modul raqami, fiskal belgi va QR (≥ 30×30 mm) — modul javobidan.
- Vaqtni operator serveridan modul orqali olish (hozir tugun vaqti).
- Fiskal qism o'zgarsa — operator va Kiberxavfsizlik markazidan qayta xulosa.

## 5. Kodda qayerda

| Qism | Fayl |
|---|---|
| Versiya, seriya raqami, kirish bloki qoidasi, soat farqi | `packages/domain/src/security.ts` |
| Kalitlarni DPAPI bilan saqlash | `packages/domain/src/keystore.ts` (`@pos-med/domain/node`) |
| Fiskal blok qoidasi | `packages/fiscal/src/index.ts` → `fiscalLock` |
| Kassa bazasi himoyasi | `apps/pos/src/core/store.ts` |
| Kassa bloklari, kirish bloki, server vaqti, xavfsizlik hodisalari | `apps/pos/src/core/engine.ts` (`lockReason`, `login`, `checkSecurity`, `pull`) |
| Tugunda xavfsizlik hodisasini qabul qilish (`POS_SECURITY`) | `apps/server/src/modules/pos.ts` |
| HTTPS, markazga faqat https | `apps/server/src/node-main.ts`, `apps/server/src/uplink.ts` (`hubUrlProblem`), `apps/hub/src/main.ts` |
| Testlar | `apps/pos/test/security.test.ts`, `apps/server/test/security.test.ts`, `packages/domain/test/keystore.test.ts` |
