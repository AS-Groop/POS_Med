# Xavfsizlik: rasmiy talablar va ularning bajarilishi

Oxirgi yangilanish: 2026-12-11 (6-bo'lim: Kiberxavfsizlik markazi ekspertizasi qoidalari). Bu hujjat ikki maqsadga xizmat qiladi:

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
| Android kassa | **Qoralama** | Kalit Android Keystore'da, tarmoq va sahifa cheklovlari: `docs/ANDROID.md` «Xavfsizlik». Asosiy yo'l bitta haqiqiy telefonda sinalgan |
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
7. **Panel tokeni** brauzerning `sessionStorage` ida. Token o'g'irlansa ham uzoq ishlamaydi: sessiya serverda yuritiladi, «Chiqish», parol yoki rol
   o'zgarishi va harakatsizlik uni yopadi (6.1-jadval X1, X2); sahifaga begona skript tushishini CSP to'sadi. Ikki bosqichli kirish yo'q
   (operatorlar uchun ham, X10).
8. **Hisobni ataylab bloklash**: loginni bilgan odam 5 ta xato urinish bilan hisobni 15 daqiqaga yopib qo'ya oladi (bir IP dan takrorlash
   cheklangan). Bu parol tanlashdan himoyaning narxi; bloklash jurnalda `login_locked` bo'lib ko'rinadi. Panelda ochiq sessiya yopilmaydi,
   kassadagi kirish bundan mustaqil.
9. **IP cheklovi jarayon xotirasida**: server qayta ishga tushsa nollanadi (hisob bloki bazada qoladi). Teskari proksi boshqa kompyuterda bo'lsa
   hamma mijoz bitta IP bo'lib ko'rinadi — proksi shu kompyuterda turishi kerak (RUNBOOK.md).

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
| Server sessiyasi (X1, X2) | `packages/db/src/sessions.ts` |
| IP bo'yicha urinishlar cheklovi, sarlavhalar (CSP...), CORS va lokal so'rov tekshiruvi | `packages/http/src` |
| Parol talabi va oddiy parollar ro'yxati | `packages/domain/src/roles.ts`, `common-passwords.ts` |
| Yo'l × rol jadvali | `apps/server/test/access-matrix.ts` → `docs/XAVFSIZLIK-ROLLAR.md` (`npx tsx scripts/rollar-jadvali.mts`) |
| Testlar | `apps/server/test/{sessions,login-limits,headers,roles,static}.test.ts`, `apps/pos/test/idle.test.ts`, `apps/pos/test/security.test.ts`, `apps/server/test/security.test.ts`, `packages/domain/test/keystore.test.ts` |

## 6. Kiberxavfsizlik markazi ekspertizasi: tekshiruv tartibi va doimiy qoidalar

Manba: Kiberxavfsizlik markazining boshqa axborot tizimiga bergan ekspertiza xulosasi namunasi (2026-12-11 da o'rganilgan; asl nusxa
va batafsil tahlil repoda emas, loyiha fayllarida). Bizning dasturlar ham shu tartibda tekshiriladi deb hisoblanadi.

**Qanday tekshiriladi.** Ekspertiza chegarasi buyurtmachi xatida yoziladi (qaysi tizim qismlari va manzillar). Ikki usul birga:
qora quti (tashqaridan, hech qanday ma'lumotsiz) va oq quti (biz bergan loginlar, texnologiyalar ro'yxati bilan). Standartlar:
OWASP (Top 2025), NIST SP 800-115, PTES, OSSTMM. Bosqichlar: ma'lumot yig'ish → formalar va qismlar → dasturiy ta'minot va
kutubxonalar versiyalari → ish jarayoni, rollar va administrator xatolari → topilgan zaiflikni amalda ekspluatatsiya qilib isbotlash →
hisobot. Har bir topilma CWE raqami, OWASP toifasi va daraja (yuqori / o'rta / past) bilan yoziladi. Xulosa faqat tekshirilgan versiyaga
tegishli.

**Tekshiriladigan ro'yxat:** SQL-inyeksiya, OS buyruq inyeksiyasi, XSS, bajariluvchi fayl yuklash, CSRF, masofadan kod bajarish,
open redirect, autentifikatsiya xatolari, hamma uchun ochiq ma'lumot va formalar, avtorizatsiya va rollar huquqi, muhim resurslarga
ruxsat, ko'p kirish urinishlarini cheklash, ma'lumot chiqib ketishi, parol tanlashdan himoya.

**Namunada eng ko'p uchragan topilmalar:** chiqishdan keyin ham tokenning amal qilishi (CWE-613), sessiyaning uzoq yashashi (CWE-613),
avtorizatsiya yo'qligi yoki rollar huquqining buzilishi (CWE-862), ixtiyoriy manbaga ishonadigan CORS (CWE-942), ichki fayl va
sahifalarning ochiqligi (CWE-200), kirish oynasida parol tanlashdan himoya yo'qligi (CWE-307). Umumiy tavsiyalar: versiyalarni muntazam
yangilash, WAF va IDS/IPS, davriy xavfsizlik tekshiruvi, kirishda OTP / CAPTCHA / ERI, administrator kirishini foydalanuvchi kirishidan
ajratish va faqat ishonchli IP manzillardan ruxsat berish.

### 6.1. Doimiy qoidalar (yangi kod yozilganda tekshiriladi)

| # | Qoida | Bog'liq CWE | Holat (2026-12-11) |
|---|---|---|---|
| X1 | «Chiqish» serverda sessiyani bekor qiladi. Parol o'zgarsa, foydalanuvchi bloklansa yoki o'chirilsa — uning barcha sessiyalari bekor bo'ladi. Faqat brauzerdan tokenni o'chirish yetarli emas | 613 | **Bajarildi** (`224ba17`): `user_sessions` / `operator_sessions`, `packages/db/src/sessions.ts`, `POST /auth/logout`; `sessions.test.ts`. Kassa tokeni sessiya emas — panelda kassani o'chirish yoki yangi kod berish bilan bekor bo'ladi |
| X2 | Har bir sessiyaning harakatsizlik muddati va umumiy chegarasi bor (panel ~30 daqiqa, operator ~15 daqiqa, umumiy ≤ 8 soat; kassada ekran qulfi). Qiymatlar sozlamada, chegaralar `packages/domain` da | 613 | **Bajarildi** (`9ce68dd`): panel 30, operator 15 daqiqa, umumiy 8 soat (faqat kamaytirish mumkin); kassa ekran qulfi 5–60 daqiqa (standart 15), savat saqlanadi; `sessions.test.ts`, `apps/pos/test/idle.test.ts` |
| X3 | Har bir yangi API yo'li `requireUser(req, '<huquq>')` (tugun) yoki `op(req, ...rollar)` / `node(req)` (markaz) bilan boshlanadi; ochiq yo'llar ro'yxati qisqa va ataylab. Interfeysda tugmani yashirish huquq tekshiruvi emas. Yangi yo'l uchun rol bo'yicha 403 testi yoziladi | 862, 639 | **Bajarildi** (`4b5d5d2`): har bir yo'l × rol haqiqiy so'rov bilan sinaladi (`roles.test.ts`), jadval — `XAVFSIZLIK-ROLLAR.md`; yangi yo'l avtomatik tushadi. **Qisman:** filial chegarasi hujjat, chek, harakat va ogohlantirishlarda testlangan, hamma yo'l uchun avtomatik jadval yo'q |
| X4 | CORS ishchi rejimda bo'sh. `*`, `true` yoki `http://` manba ishchi rejimda qabul qilinmaydi | 942 | **Bajarildi** (`7202745`): noto'g'ri `CORS_ORIGINS` bilan server ishga tushmaydi; `headers.test.ts` |
| X5 | Kirish, faollashtirish va ulash kodi yo'llarida: hisob bo'yicha blok + IP bo'yicha cheklov (CAPTCHA ishlatilmaydi — Aziz qarori 2026-12-11). Yo'q hisob va bloklangan hisob bir xil javob oladi. Oddiy va standart parollar rad etiladi; namoyish parollari ishchi o'rnatishda bo'lmaydi | 307, 204, 521 | **Bajarildi** (`4d171da`): 5 xato → 15 daqiqa blok; IP bo'yicha 10/daqiqa va 50/soat (`packages/http`); bir xil 401 va bir xil javob vaqti; 640 ta oddiy parol va loginli parol rad etiladi; `login-limits.test.ts`. CAPTCHA yo'q — Aziz qarori (DECISIONS 57) |
| X6 | Javoblarda ichki ma'lumot yo'q: stack, SQL xatosi, versiya, ichki yo'llar. Statik fayl beruvchida katalog ro'yxati yo'q, source map ishchi yig'ishda yo'q. Xavfsizlik sarlavhalari (CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, HTTPS da HSTS) har bir javobda | 200, 1021 | **Bajarildi** (`7202745`): `packages/http/src/headers.ts` tugun, markaz va kassada; `/health` versiyasiz; `sourcemap: false`; `headers.test.ts`, `static.test.ts`. `style-src` da `'unsafe-inline'` qolgan (React `style` atributi) |
| X7 | Kutubxonalar: `pnpm audit --prod` da yuqori va kritik zaiflik bo'lmasligi kerak; har relizdan oldin tekshiriladi | 1104 | **Bajarildi** (`19b26f4`): 2026-12-11 da `pnpm audit --prod` toza. Har relizdan oldin qayta ishga tushiriladi |
| X8 | SQL faqat parametrli (`$1`), satrga qo'shib so'rov yozilmaydi. Tashqi jarayon (`spawn`) faqat qotirilgan buyruq va argumentlar bilan, foydalanuvchi matni buyruq qatoriga tushmaydi | 89, 78 | **Bajarildi** (2026-12-11 da kod ko'rib chiqildi, avtomatik test yo'q): SQL ga faqat kodda qotirilgan qismlar qo'shiladi; `spawn`/`execFile` faqat printer va DPAPI uchun, matn stdin orqali |
| X9 | Foydalanuvchi matni HTML sifatida chizilmaydi (`dangerouslySetInnerHTML` ishlatilmaydi). Yuklangan fayl xotirada, o'lcham cheklovi bilan o'qiladi va diskka bajariluvchi bo'lib yozilmaydi | 79, 434 | **Bajarildi** (`7202745`): `dangerouslySetInnerHTML` qolmadi, Telegram matni React elementlari bilan; prays fayli xotirada, cheklov bilan o'qiladi (`apps/hub/src/xlsx.ts`) |
| X10 | Administrator (operator paneli) kirishi foydalanuvchi va tugun API sidan alohida manzilda, IP ro'yxati bilan; operatorlar uchun ikki bosqichli kirish | 284, 308 | **Yo'q**: alohida manzil va IP ro'yxati joylashtirishda (proksi), ikki bosqichli kirish kodda — ikkalasi Aziz qarorini kutadi |
| X11 | Birinchi sozlash yo'li (`/setup`) ishchi o'rnatishda maxfiy kalitsiz ochilmaydi | 306 | **Bajarildi** (`7202745`): `HUB_SETUP_TOKEN` (markaz) / `SETUP_TOKEN` (tugun) berilsa har doim talab qilinadi, berilmasa faqat shu kompyuterdan; `headers.test.ts` |
| X12 | Maxfiy kalit, token, parol repoda, jurnalda va javobda bo'lmaydi | 312, 532 | **Qisman**: kalitlar DPAPI yoki shifrlangan holda, javob va jurnalga chiqmaydi (kod ko'rib chiqilgan); repo tarixini maxfiy kalitga avtomatik skanlash yo'q |

### 6.2. Ekspertizaga tayyorgarlik ro'yxati

- Ekspertiza chegarasi xati: kassa, dorixona tuguni va panel, markaz va operator paneli, versiya raqami.
- Ekspert uchun alohida sinov stendi (namoyish ma'lumoti bilan) va har bir rol uchun vaqtinchalik hisoblar.
- Texnologiyalar va arxitektura tavsifi (ARCHITECTURE.md asosida), tarmoq sxemasi va portlar.
- Shu hujjatning 1-bo'limi va 6.1-jadvalning bajarilish holati.
- Topshirishdan oldin o'z stendimizda OWASP ZAP bilan skan va 6.1 bo'yicha qo'lda tekshiruv; `pnpm audit --prod` toza.
- Fiskal qism o'zgarsa qayta xulosa kerak: ekspertiza vaqtini fiskal modul ulanishiga moslash.

## Kassada server manzilini almashtirish (2026-12-19)

`POST /api/server` (kassa lokal API, kassir kirgan bo'lishi shart) → `engine.changeServer`. `server_url` — muhrlangan sozlama
(`SEALED_META`), shuning uchun faqat `Store` orqali o'zgaradi. Himoya:

- manzil faqat `https://` yoki ichki tarmoqdagi `http://` (faollashtirishdagi qoida bilan bir xil) — token internetga ochiq ketmaydi;
- yangi manzil **o'sha tugun** ekani mavjud token bilan sinxron o'tishi orqali tasdiqlanadi; o'tmasa avvalgi manzil qaytariladi;
- qoldiq xavf: kassir aldab ichki tarmoqdagi begona qurilma manzilini kiritsa, token o'sha qurilmaga bir marta yuboriladi
  (faollashtirish kodi bilan ham shunday xavf bor). Ishchi muhitda HTTPS va tugun sertifikatini tekshirish buni yopadi.

Namoyish tuguni (`demo.ts`) standart holatda faqat `127.0.0.1` da tinglaydi; `--lan` — ataylab yoqiladigan rejim, ishchi tugunga
(`node-main.ts`) aloqasi yo'q.
