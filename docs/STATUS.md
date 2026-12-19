# Holat: nima tayyor, nima qoralama, nima yo'q

Oxirgi yangilanish: 2026-12-11 (telefondagi kassa qayta tuzildi — `docs/DESIGN.md` 8.1; panelda telefon uchun pastki qator; shu kuni kassa va boshqaruv paneli telefon va planshetga moslandi — `docs/DESIGN.md` 8-bo'lim, `feat/mobil` shoxi; undan oldin 2026-12-04: tanishtiruv sayti qoralamasi — `site/`; undan oldin 2026-12-03: uchala interfeysning ko'rinishi yagona dizayn tizimiga keltirildi — `docs/DESIGN.md`, faqat CSS; undan oldin 2026-12-02: kassa VM 943-son qaror talablariga moslandi, `docs/VM-943.md`; «Kodni sinash» oynasida kod haqida to'liq ma'lumot; `feat/vm943-kassa` shoxi). Bu fayl har bir mazmunli o'zgarishda yangilanadi.

Belgilar: **Tayyor** — yozilgan va avtomatik test bilan tekshirilgan. **Sinalgan (qo'lda)** — brauzerda asosiy oqim
ochib ko'rilgan, avtomatik UI testi yo'q. **Qoralama** — yozilgan, lekin haqiqiy tashqi tizim yoki jihoz bilan sinalmagan.
**Yo'q** — hali boshlanmagan.

Umumiy xulosa: tizim namoyish va ishlab chiqish uchun ishlaydi; **haqiqiy savdoda ishlatishga tayyor emas** (fiskal integratsiya yo'q).

## Avtomatik tekshiruv

`pnpm check` → typecheck (10 paket), 282 ta test (28 fayl; 2026-12-11 holatida hammasi o'tadi), uchala veb-interfeys yig'iladi.
Testlar PGlite (jarayon ichidagi haqiqiy PostgreSQL) ustida; kassa testlari haqiqiy tugun ilovasi bilan, markaz testlari haqiqiy tugun
bilan birga ishlaydi (tarmoq va vaqt test tomonidan boshqariladi). Haqiqiy PostgreSQL serverida hali ishga tushirilmagan.

## Qo'llanmalar va namoyish ma'lumotlari

| Narsa | Holat |
|---|---|
| Foydalanuvchi qo'llanmalari: kassa, boshqaruv paneli, operator paneli (`docs/qollanma/`) | Tayyor — 108 ta surat, har bir sahifa va oyna qamralgan |
| Suratlarni qayta olish skripti (`scripts/screenshots.mjs`, tizimdagi Edge orqali) | Tayyor |
| Dorixona namoyish ma'lumotlari: 52 dori, 4 joy, barcha hujjat turlari va holatlari, 14 kunlik savdo, EHF, barcha rollar | Tayyor (test bilan) |
| Markaz namoyish ma'lumotlari: har xil obuna bosqichidagi 10 dorixona, to'lovlar, onlayn/oflayn tugunlar | Tayyor |
| Dizayn tizimi (`docs/DESIGN.md`, `packages/ui/src/base.css`): yagona rang tokenlari, komponentlar, panel qobig'i, tor ekranda menyu | Sinalgan (qo'lda) — 2026-12-03, uchala interfeys brauzerda ko'rib chiqildi; biznes mantiq va chek formati o'zgarmagan |
| Telefon va planshet: kassa va boshqaruv panelining barcha sahifa va oynalari (tortma menyu, jadval → kartochka, butun ekranli oyna, kassada telefon uchun alohida tartib — dori → savat → to'lov → tayyor, planshetda pastki jami yo'lagi; panelda telefonda pastki bo'limlar qatori) | Sinalgan (2026-12-11): `scripts/mobil-tekshiruv.mjs` 5 xil ekranda toza o'tdi (Edge, telefon emulyatsiyasi). Haqiqiy telefon/planshetda, iPhone Safari'da va haqiqiy ekran klaviaturasi bilan **hali ko'rilmagan**. Kassa ekrani faqat yadro ishlayotgan qurilmada ochiladi (Android/iOS kassa yo'q — DECISIONS 52); operator paneli moslanmagan (so'ralmagan) |
| Android kassa (`docs/ANDROID.md`) | **Qoralama** — SINOV APK yig'iladi; yadro, interfeys va kamera o'qishi kompyuterda sinalgan (`android.test.ts` + brauzerda to'liq sotuv). bitta haqiqiy telefonda (Android 13) faollashtirish, sotuv, aloqasiz sotuv, qayta ochish va kamera sinalgan, qolgani — hujjatdagi ro'yxatda; chek printeri va ishchi imzo kaliti yo'q |
| Qo'llanma suratlari | **Ortda** — telefon/planshet ko'rinishi qo'llanmada yo'q; suratlar 2026-12-03 dagi ko'rinish yangilanishidan oldingi holatda (ranglar, yon menyu, tugmalar boshqacha); Aziz so'raganda qayta olinadi |
| Tanishtiruv (marketing) sayti — `site/`, POS Med + M Med, o'zbekcha, bir sahifali, statik | **Qoralama** (2026-12-04): brauzerda 1440 va 390 px kenglikda ko'rilgan; kompaniya nomi, aloqa, narxlar va «biz haqimizda» matni Azizdan kutilmoqda (sariq belgili joylar); joylashtirilmagan. Saytdagi «Holat» bo'limi shu faylga mos yuritiladi (`site/README.md`) |
| Dorixona serveri va markaziy serverni o'rnatish bo'yicha foydalanuvchi qo'llanmasi | **Yo'q** — faqat RUNBOOK.md (dasturchi uchun); o'rnatuvchi paydo bo'lgach yoziladi |

Suratga olish skripti interfeysning 100 dan ortiq holatini haqiqiy brauzerda bosib o'tadi; shu jarayonda barcha sahifa va oynalar ochilib
tekshirildi (avval "qo'lda sinalmagan" deb belgilangan operator paneli va boshqaruv paneli sahifalari ham).

## 1. Umumiy domen (`packages/domain`) — Tayyor

| Narsa | Holat |
|---|---|
| Pul (tiyin), yaxlitlash, taqsimlash | Tayyor |
| GS1 DataMatrix tahlili (01, 21, 17, 10, 11, 91, 92), GTIN nazorat raqami, MXIK/STIR formati | Tayyor. Haqiqiy "Asl Belgisi" kodlari namunasi bilan solishtirilmagan |
| Narx chegarasi: Rx chakana ustama 20%, referent narx, tannarxdan past narx | Tayyor. Hisoblash asosi bo'yicha ochiq savollar bor (DOMAIN.md) |
| FEFO, yaroqlilik muddati holati | Tayyor |
| Chek hisobi (chegirma taqsimoti, QQS), to'lov (naqd/karta/QR/aralash, karta turi), qisman qaytarish | Tayyor |
| Sotuv tekshiruvlari (muddat, blok, qoldiq, markirovka, retsept, narx, chegirma) | Tayyor |
| Oflayn siyosat (48 soat — 943-son qaror, oshirib bo'lmaydi; ogohlantirish, soat orqaga surilishi) | Tayyor |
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
| Ekspertizaga tayyorgarlik (tugun, markaz, kassa): server sessiyasi va chiqish, harakatsizlik, IP cheklovi, bir xil 401, oddiy parollar, CSP va sarlavhalar, CORS, `/setup` kaliti, yo'l × rol jadvali | Tayyor (test bilan, 2026-12-11; panellar va kassa CSP bilan brauzerda ochib ko'rilgan). Holat jadvali: `docs/XAVFSIZLIK.md` 6.1. Haqiqiy HTTPS/proksi ortida va OWASP ZAP bilan hali tekshirilmagan |
| Tovar, shtrix-kod, kontragent ma'lumotnomalari | Tayyor. Kartochkalar har tashkilotniki. Kartochkada «Birlik nomi» ro'yxatdan tanlanadi (2026-11-29, Aziz so'rovi): 25 ta standart birlik (`packages/domain/src/units.ts`, dorilar ma'lumotnomasida eng ko'p uchraydiganlari) + dorixonada avval qo'lda kiritilganlar; ro'yxatda yo'q birlik «Boshqa (qo'lda yozish)…» orqali yoziladi. Bazada birlik erkin matn bo'lib qoldi (1–30 belgi) — eski qiymatlar o'zgarmaydi. Kassa va hujjatlar birlikni faqat ko'rsatadi |
| Dorilar ma'lumotnomasi (umumiy, `drug_catalog`): 42 796 MXIK, shundan 16 527 tasi Davlat reyestri bilan tasdiqlangan, 19 380 tasida shtrix-kod | Tayyor (2026-11-29, haqiqiy fayl bilan test). Ishga tushishda fayldan yuklanadi; qidiruv `GET /drug-catalog` (lotin/kirill farqsiz); «Tovarlar» sahifasi qidiruvida kartochkasi yo'q dorilar ham chiqadi; qidiruvga qadoqdagi markirovka kodini skanerlash ham mumkin (undagi GTIN bo'yicha, `gtinFromScan`). Manbalar 2026-10-22 / 2026-11-29 holatida; narx, qadoq kodi va tibbiy buyumlar yo'q. Batafsil: `docs/DORILAR-MALUMOTNOMASI.md` |
| Kirim: qo'lda, narx va markirovka tekshiruvi, o'tkazish, bekor qilish | Tayyor |
| Ko'chirish, hisobdan chiqarish, yetkazib beruvchiga qaytarish | Tayyor. O'tkazilgan hujjatni bekor qilish faqat kirim uchun |
| Inventarizatsiya (surat, to'liq / nazoratdagi dorilar) | Tayyor. Kod (DataMatrix) darajasida sanoq va telefon ilovasi yo'q |
| Narxni o'zgartirish (chegara, tarix), seriyani bloklash | Tayyor |
| Kassa sinxroni (`/pos/sync`), qabul (`/pos/push`), idempotentlik, ogohlantirishlar | Tayyor. Katta bazada sahifalash yo'q (birinchi sinxron bitta javobda) |
| Hisobotlar: savdo, yalpi foyda, minimal qoldiq, predmet-miqdoriy hisob jurnali, bosh sahifa | Tayyor (asosiy). Bosma shakllar, eksport yo'q |
| Audit jurnali | Tayyor |
| EHF: JSON import, tovarga bog'lash (xotira bilan), kirim qoralamasi | Tayyor (o'ylab topilgan namuna bilan) |
| EHF: Didox — markaziy server orqali (hamkorlik tokeni faqat markazda), E-IMZO yoki parol bilan kirish, kiruvchi 002/008 hisob-fakturalarni olish, PDF, holatni yangilash, qabul qilish (kirimdan keyin) va rad etish (E-IMZO imzosi), operator panelida token va foydalanish | **Yozilgan, haqiqiy Didox bilan SINALMAGAN** (2026-11-30). Soxta Didox bilan butun zanjir sinalgan (`apps/hub/test/didox.test.ts`, 11 test); panel brauzerda ko'rilgan, E-IMZO ulanishi va kalitlar ro'yxati Aziz kompyuteridagi haqiqiy E-IMZO 6.4.7 bilan ishladi (imzo qo'yilmadi). Hujjatda ko'rsatilmagan javob shakllari va haqiqiy tekshiruv ro'yxati — `docs/DIDOX.md` |
| Didox namoyish rejimi (markaz ichidagi soxta Didox, namunaviy hisob-fakturalar, «NAMOYISH» belgisi) | Tayyor (2026-11-30, test bilan). `pnpm demo:hub` da standart; operator panelida tanlanadi |
| E-IMZO: panel boshqa kompyuterdan (LAN manzil) ochilganda | Domen uchun E-IMZO API kaliti kerak (`EIMZO_API_KEYS`), hozir faqat localhost/127.0.0.1 |
| Chiquvchi EHF, Didox webhook, avtomatik fon yangilash | **Yo'q** |
| Asl Belgisi API: kalit sozlamasi, kassada sotuvdan oldin kod tekshiruvi (egalik, holat), kirimda tekshiruv (egalik, holat, muddat, seriya), quti (SSCC) kodini ochish, chek uchun `label` (31 belgi) | **Qoralama** (2026-11-28) — kod va testlar bor (soxta API bilan, 21 test), panel brauzerda soxta API bilan ko'rilgan; 2026-11-29 da **ishchi muhitda Azizning kaliti bilan qisman sinaldi**: kalit tekshiruvi, kirimdagi egalik/holat/muddat/seriya tekshiruvi haqiqiy javob bilan to'g'ri ishladi (13.2a-bo'lim); kassadagi tekshiruv, §9.4, quti kodini ochish hali sinalmagan. Kalit bo'lmasa hammasi avvalgidek ichki tekshiruv bilan ishlaydi. Tafsilot va sinov ro'yxati: `docs/ASL-BELGISI.md` 13-bo'lim |
| Asl Belgisi: «Kodni sinash» oynasida kod haqida ma'lumot (Sozlamalar → Asl Belgisi) | **Qoralama** (2026-12-02). 2026-12-03 Aziz qarori bilan oyna qisqartirildi: ko'rinadigani faqat ikki jadval — «Dori» (nomi, rasmi, ishlab chiqaruvchi, mamlakat, shakl/doza, qadoqdagi soni, MNN, retsept sharti, guvohnoma, GTIN) va «Kod» (holat, egasi, muddat, seriya, ishlab chiqarilgan sana, kripto, sotilgan sana/sabab, qisman qolgan) + bizning baza; kod tarixi, TN VED, bojxona, toifa va h.k. oynada ko'rsatilmaydi (server baribir qaytaradi, «ishlovsiz javoblar» da bor). Server tomoni — koddan o'qilgani va bizning bazadan tashqari: §9.1 (emitent, ishlab chiqarilgan/yaratilgan/muomalaga chiqarilgan sana, toifa, shablon, quti ichidagi soni), §9.2 (faqat egasi bo'lsak: egasi nomi, mamlakat, kiritish usuli, bojxona deklaratsiyasi, ota quti, sotilgan sana va sabab, qisman sotuvdan qolgan miqdor), kod tarixi (faqat o'z amallarimiz — API cheklovi), §10.2 + §10.3 to'liq tovar kartochkasi (nomi uz/ru, kartochka egasi, guruh, toifa, TN VED, holat, barcha atributlar), mahsulot fotosurati rasm qilib (§10.4, 2026-12-02 qo'shildi), §12.1 dan nomi kelmagan STIRlar nomi; Asl Belgisi ulanmagan bo'lsa ham dorilar ma'lumotnomasi (ishlab chiqaruvchi, mamlakat, shakl/doza, qadoqdagi soni, MNN, ATX, MXIK, guvohnoma va muddati, retsept sharti, bekor qilinganlik). Soxta API bilan test va brauzerda ko'rilgan; §9.2, §10.3 va atribut kodlari haqiqiy tizimda **sinalmagan** (`docs/ASL-BELGISI.md` 13.1, 13.3) |
| Asl Belgisi: sotilgan kodni chiqarish | Fiskal chek orqali (`label`) — fiskal integratsiyaga bog'liq, **yo'q**. Cheklar qayta ishlanishini kuzatish (§11), kalitni avtomatik yangilash — **yo'q** |
| Elektron retsept API | **Yo'q** — ochiq hujjat topilmagan. Kassa retsept dorisini faqat elektron retsept ID bilan sotadi (943-son qaror, PF-191), ID chekda; platformada tekshirilmaydi |
| Distribyutorlarga buyurtma: buyurtma taklifi (sotuv tezligi, minimal qoldiq, yo'ldagi), markazdagi prays-listlardan takliflar, savat, qoralama (internetsiz), markaz orqali yuborish, holat, bekor qilish, buyurtmadan kirim | **Yozilgan, testlar bilan** (2026-12-01; `docs/BUYURTMA.md`). Panelda ajratilgan sinov muhitida (`scripts/sandbox-orders.mts`) brauzerda sinalgan: takliflar → savat → yuborish → operator panelida «Qabul qilish». Narxlar ekrani (2026-12-01, Aziz talabi): bitta dori — bitta qator, eng arzon/qimmat narx, akkordeonda distribyutorlar; «Barcha prays-listlar» nom va skaner bilan — sinov muhitida brauzerda ko'rilgan. Qo'shimcha (testlar bilan, brauzerda ko'rilmagan): savatni minimal summa bilan bo'lish, defektura (kassada «So'raldi»), buyurtma / EHF / kirim solishtiruvi |
| Buxgalteriya eksporti, Excel/1C dan tovar importi | **Yo'q** |
| Litsenziya nazorati (bosqichlar, modullar, kassa/filial chegarasi), oflayn tekshiruv | Tayyor |
| Markaziy serverga ulanish, holat yuborish, ma'lumot nusxasini yuborish | Tayyor |
| Boshqaruv panelini tugunning o'zidan berish; CSV eksport (tovar, qoldiq, cheklar) | Tayyor |
| Tugunni dorixonada ishga tushirish (`node-main.ts`: PostgreSQL yoki o'rnatilgan PGlite) | **Qoralama** — o'rnatuvchi, Windows xizmati, avtoyangilanish yo'q; PGlite rejimi yuk ostida sinalmagan. HTTPS (`TLS_CERT_FILE`/`TLS_KEY_FILE`) va kalitlarni Windows DPAPI da saqlash bor — o'z-o'zidan imzolangan sertifikat bilan sinalgan (2026-11-29) |
| Xavfsizlik (tugun): markazga faqat `https://`, kassa xavfsizlik hodisasi → `POS_SECURITY` ogohlantirishi, «Kassalar» jadvalida seriya raqami | Tayyor (test bilan). Talablar jadvali: `docs/XAVFSIZLIK.md` |
| Bir tashkilotda bir nechta tugun (har filialda o'z oflayn tuguni) | **Yo'q** — hozir bitta tashkilot = bitta tugun |
| Ishchi muhit: zaxira nusxa, monitoring, deploy skriptlari, markaz uchun domen va sertifikat | **Yo'q** (RUNBOOK.md da talablar yozilgan; HTTPS ni dastur qo'llaydi) |

## 4. Kassa (`apps/pos`)

| Narsa | Holat |
|---|---|
| Lokal baza (SQLite), faollashtirish, sinxron, oflayn kassir kirishi | Tayyor |
| Qidiruv (lotin/kirill), analoglar, skaner (DataMatrix / shtrix-kod) | Tayyor. Skaner (klaviatura rejimi) kursor qayerda bo'lmasin va klaviatura kirillda bo'lsa ham ushlanadi (`ui/scanner.ts`); skaner Windowsda HID klaviatura sifatida ishlashi tasdiqlangan; haqiqiy qadoqdan o'qilgan DataMatrix GS ajratuvchisiz keladi — tahlilchi buni tiklaydi (testda shu haqiqiy kod bor); skaner ketma-ketligi ichidagi Alt/Ctrl/F-tugmalar brauzerga o'tkazilmaydi (kod seriyadan keyin uzilib qolishi tuzatildi: Azizning skaneri GS ni F8 qilib yuboradi, u GS ga aylantiriladi; «Skaner sinovi» oynasida haqiqiy skaner bilan 83 belgili kod to'liq o'qilgani jurnalda tasdiqlangan, 2026-11-29); «Kassa → Skaner sinovi» oynasi xom hodisalarni `scanner-diag.jsonl` ga yozadi. COM rejimidagi skaner yo'q |
| Kassa qidiruvida ma'lumotnomadagi, lekin kirim qilinmagan dorilarni ko'rsatish (`referenceSearch`, faqat ma'lumot) | Tayyor (test bilan); ajratilgan sinov muhitida brauzerda ko'rilgan (2026-11-29). Tugundan so'raladi, aloqa bo'lmasa chiqmaydi |
| Noma'lum shtrix-kod skanerlanganda dori nomini ma'lumotnomadan ko'rsatish (`scanWithHint`) | Tayyor (test bilan). Tugundan so'raladi (1,5 s); aloqa bo'lmasa oddiy xabar. Kassir ekranida haqiqiy skaner bilan ko'rilmagan |
| Guvohnomasi bekor qilingan dorini sotishni to'xtatish (`REG_ANNULLED`, ro'yxat sinxron bilan keladi, oflayn ishlaydi) | Tayyor (test bilan, 2026-11-29). Sozlama: to'xtatish / ogohlantirish / o'chirish. Manba 2026-10-22 holatidagi reyestr |
| Savat hisobi, FEFO, barcha sotuv tekshiruvlari, qisman (bo'lib) sotuv | Tayyor |
| Chek: fiskal modul orqali ikki bosqichli yakunlash, uzilishdan keyin tiklash | Tayyor (sinov moduli bilan) |
| Qaytarish (shu kassa cheki bo'yicha, qisman, karantinga) | Tayyor. Boshqa kassa cheki bo'yicha qaytarish yo'q |
| Kechiktirilgan chek, smena, X-hisobot, naqd pul kiritish/chiqarish | Tayyor |
| Cheklar jurnali (smena / hammasi, tur va raqam bo'yicha, chek tafsiloti, nusxa chop etish, jurnaldan qaytarish) | Tayyor (`engine.listSales`, `saleDetails`) |
| Kassa amallari tarixi, smenalar tarixi, smena hisobotini chek printerida chop etish (yopilganda avtomatik) | Tayyor. Hisobot — ichki hujjat, "FISKAL HUJJAT EMAS" deb belgilanadi. Z-hisobot: smena yopilishida fiskal modulda shakllanadi (`closeShiftWithZ`), modul rekvizitlari `z_reports` da saqlanadi va hisobotga chiqadi — interfeys tayyor, haqiqiy modul yo'q |
| Dorilar ro'yxati kassir ekranida (bo'sh savat o'rnida, sahifalab) | Tayyor (`engine.catalog`, `/api/catalog`) |
| Savdo zalidan boshqa joydagi qoldiq (zaxira ombor, sovutgich) kassada ko'rinadi | Tayyor: `/pos/sync` → `elsewhere`, kassada `stock_elsewhere`. Kassa uni sotmaydi; ro'yxatda "Zaxira ombor: N" deb, savatga qo'shishda va kod skanerlanganda "savdo zalida emas — ko'chirish kerak" deb aytadi (2026-11-29, Azizda Furatsilin bilan chiqqan chalkashlikdan keyin) |
| Navbat, takroriy yuborish, 48 soat bloklash, soat orqaga surilishi | Tayyor |
| Yaxlitlik jurnali (HMAC zanjiri, tashqi "bosh") va bloklash | Tayyor. 2026-11-29 dan: imzoli sozlamalar (oflayn muddat, oxirgi aloqa, soat farqi, chek raqami...), ma'lumotnoma muhri (narx, kassirlar parol xeshi), imzoli navbat, shifrlangan token; buzilsa sotuv va kirish yopiladi, tugunga `POS_SECURITY` ketadi. Qurilma kaliti Windowsda DPAPI da (`device.key.dpapi`, eski ochiq kalit xavfsiz ko'chiriladi). **Qoldiq xavf:** baza faylining o'zi shifrlanmagan (BitLocker talab), shu Windows foydalanuvchisi huquqidagi hujumchi kalitni ocha oladi — `docs/XAVFSIZLIK.md` 3-bo'lim |
| Virtual kassa texnik talablari: seriya raqami (`PM-XXXX-XXXX-XXXX`, chekda va ekranda), versiya, 5 xato paroldan keyin kirish 15 daqiqaga yopiladi, tugunda o'chirilgan/qayta faollashtirilgan kassa bloklanadi, vaqt tugundan olinadi | Tayyor (test bilan, `apps/pos/test/security.test.ts`) |
| Fiskal modul nosoz / xotirasi to'lgan / 48 soat operatorga yubora olmagan holatda blok (`fiscalLock`) | Interfeys tayyor (soxta modul bilan test). Haqiqiy modul holatni shu kodlarda berishi kerak — OFD protokolidan keyin |
| Kassir ekrani (React) | Sinalgan (qo'lda): faollashtirish, kirish, smena, qidiruv, skaner, to'lov, chek. 2026-11-28: yuqori menyular (Cheklar / Kassa / Smena), dorilar ro'yxati, jurnal, naqd pul chiqarish, X-hisobot, smenani yopish, smenalar tarixi ajratilgan sinov muhitida (`scripts/sandbox.mts`) brauzerda ochib ko'rilgan. Qo'llanma suratlari 2026-11-28 da yangi ko'rinishda qayta olingan (115 ta, xatosiz); shundan keyin savat va dorilar ro'yxati ranglari o'zgardi, «Sinxronlash» tugmasi yuqori yo'lakka qaytdi — kassa qo'llanmasi shu ikki o'zgarish va 943-son qaror o'zgarishlari (faqat elektron retsept, tuzatuvchi chek, qaytarishda F.I.O., tranzaksiya raqami, smena ochishda vaqt tasdig'i, 32 belgili chek) bo'yicha ortda. Aziz qarori bilan qo'llanma faqat u so'raganda yangilanadi |
| Chek matni (rekvizitlar, sinov belgisi) | Tayyor. 943-son qaror rekvizitlari (to'lov shakli, tranzaksiya raqami, MXIK o'lchov birligi, shtrix-kod, retsept ID, tuzatuvchi chek, qaytarishda xaridor): `docs/VM-943.md` 2-bo'lim. 58 mm da 32 belgi (A shrift), 80 mm da 48 |
| VM 943-son qaror talablari (48 soat, elektron retsept, takror/muddati o'tgan markirovka, rekvizitsiz tovar to'sig'i, tuzatuvchi chek, qaytarishda F.I.O., smena ochishda sana/vaqt tasdig'i, bitta fiskal modul) | Tayyor (test bilan, `apps/pos/test/vm943.test.ts`), 2026-12-02. Bandma-band jadval va tashqi bog'liqliklar: `docs/VM-943.md`. Kassir ekrani ajratilgan sinov muhitida brauzerda ko'rilgan (2026-12-02): smena ochishda vaqt tasdig'i, karta to'lovida tranzaksiya raqami, tuzatuvchi chek, karta bilan qaytarish (xaridor F.I.O., RRN) — cheklar to'g'ri chiqdi. Retsept dorisini elektron ID bilan sotish ekranda sinalmagan (markirovka kodini skanerlash kerak), testlarda bor |
| Chek printeri (ESC/POS, USB, Windows) | Tayyor: chek to'lov va qaytarishdan keyin avtomatik chiqadi, qayta chop etish, sinov cheki. Drayversiz (usbprint.sys ga to'g'ridan-to'g'ri) yoki Windows printer navbati (RAW). Haqiqiy POS58 (58 mm) printerda sinalgan: chek chiqadi (2026-11-28, Aziz tasdiqlagan; o'shanda B shrift, 42 belgi). 2026-12-02 dan 943-son qaror (harf ≥ 2 mm) uchun standart A shrift, 32 belgi; QR printer buyrug'i bilan ≥ 30 mm — haqiqiy printerda hali ko'rilmagan. Kirill harfli chek rasm qilib chop etiladi (rasm 24 qatorli bo'laklarda tanaffus bilan yuboriladi; POS58 da `GS v 0` va `ESC * 33` usullari sinalgan, 2026-11-28 Aziz tasdiqlagan; to'liq sotuv cheki bilan tasdiq kutilmoqda). Tarmoq/Bluetooth printer, pul qutisi, logotip yo'q. Batafsil: `docs/QURILMALAR.md` |
| Printer sozlamalari bo'limi (kassa: kompyuter va Android) | Tayyor (2026-12-19): barcha printerlar ro'yxati, kassir bittasini belgilaydi, cheklar faqat shundan chiqadi; qog'oz 58/80 mm, avtomatik chop etish; tanlov bazada saqlanadi. Kompyuterda USB, Windows printerlari va tarmoq printeri (9100) — brauzerda ochib ko'rilgan, tarmoq yo'li testda haqiqiy TCP bilan. **Android'da Bluetooth / USB / tarmoq uzatish haqiqiy printerda sinalmagan** (APK yig'iladi, yangilangan ilova telefonda ochiladi). `docs/QURILMALAR.md` |
| Kassada server manzilini almashtirish (Kassa → Server manzili) va namoyish tugunini ichki tarmoqda ochish (`pnpm demo:server:lan`) | Tayyor (2026-12-19), yadro testlangan; haqiqiy telefon/planshetda Wi-Fi orqali hali sinalmagan. Planshetda ekran klaviaturasi bilan bog'liq ikki xato tuzatilgan (o'zicha chiqishi; ochilganda telefon ko'rinishiga o'tib yopilishi) — Azizning tasdig'i kutilmoqda |
| Desktop qobig'i (o'rnatuvchi, avtoyangilanish, OS kalit ombori), pul qutisi, xaridor ekrani | **Yo'q** — hozir lokal xizmat + brauzer oynasi |
| Bank terminali / QR-to'lov integratsiyasi | **Interfeys tayyor** (`core/payments.ts`: `CardTerminal`, `QrPaymentProvider`), haqiqiy drayver **yo'q** — summa va tranzaksiya raqami qo'lda kiritiladi (raqam vaqtincha ixtiyoriy — Aziz qarori 2026-12-02, DECISIONS 50) |
| Chegirma kiritish ekrani, bonus/ijtimoiy karta | Yadroda chegirma bor, ekranda kiritish yo'q; bonus/ijtimoiy karta yo'q |
| Analoglar | Yadroda bor (`/api/analogs/:id`), ekranda alohida tugma yo'q — MNN bo'yicha qidiruvda ko'rinadi |

## 5. Veb-panel (`apps/web`)

Barcha sahifalar va oynalar yozilgan, yig'iladi va suratga olish skripti orqali haqiqiy brauzerda ochib ko'rilgan (58 ta surat).
Skript sahifani ochadi va asosiy amallarni bajaradi, lekin natijani tekshirmaydi: tasdiqlovchi avtomatik UI testlari hali yo'q.

**Bosh sahifa (dashboard), 2026-11-30:** grafik va infografikali yig'ma sahifa — `GET /dashboard/overview?days=7|14|30|90&branchId=`
(`apps/server/src/modules/dashboard.ts`), panelda `pages/Dashboard.tsx` + kutubxonasiz SVG grafiklar `pages/charts.tsx`.
Ko'rsatkichlar: sof tushum, cheklar soni, o'rtacha chek, yalpi foyda (oldingi shunday davrga nisbatan o'zgarish va kichik trend bilan);
kunlik tushum va foyda grafigi, kunlik cheklar ustunlari, to'lov turlari ulushi, eng ko'p sotilgan / eng foydali tovarlar,
hafta kuni × soat bo'yicha savdo xaritasi, kassirlar reytingi, ochiq smenalar; ombor: qoldiq qiymati (sotuv va kirim narxida, ustama),
yaroqlilik muddati bo'yicha qoldiq ulushi va eng yaqin muddatli partiyalar, minimal qoldiqdan past tovarlar, ogohlantirishlar.
Rolga qarab: savdo bo'limi — `sales.read`, foyda va kirim narxidagi qiymat — `reports.read` + tarifda `reports` moduli; omborchiga faqat
ombor qismi ko'rinadi. Raqamlar Hisobotlar sahifasidagi bilan bir xil hisoblanadi (`apps/server/test/seed.test.ts` solishtiradi).
Ajratilgan sinov muhitida brauzerda ko'rilgan (egasi va omborchi, 1440 va 768 px kenglik). Qorong'i mavzu yo'q (panelning o'zida ham yo'q).
Eski `GET /dashboard` qoldirilgan (testlar va moslik uchun), panel uni endi ishlatmaydi. Qo'llanmadagi «Bosh sahifa» surati ortda.

**Sozlamalar → Qoidalar, 2026-12-02 (943-son qaror):** «Retsept siyosati» tanlovi avval olib tashlangan edi, Aziz so'rovi bilan qaytarildi (standart «Taqiqlash», izohda «faqat Taqiqlash qarorga mos»),
oflayn chegara maydonida «ko'pi bilan 48 soat» izohi va 48 dan katta qiymat rad etiladi, sozlab bo'lmaydigan qaror qoidalari ro'yxati
ko'rsatiladi. Typecheck va yig'ishdan o'tgan, brauzerda ochib ko'rilmagan; qo'llanmadagi shu sahifa surati ortda.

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
| Distribyutorlar, prays-list (.xlsx/.csv, ustunlarni moslash, ma'lumotnomaga bog'lash), buyurtmalarni kuzatish | **Tayyor (test bilan)**, 2026-12-01. Prays hozircha operator yuklaydi; distribyutor o'zi yuklashi (bot/kabinet) — 2-bosqich |
| Telegram bot: xodimni bir martalik havola bilan bog'lash, buyurtma xabari + .xlsx, «Qabul / Rad / Jo'natildi», javob izohi, navbat va qayta urinish, webhook/polling | **Yozilgan, soxta Bot API va namoyish rejimi bilan sinalgan; haqiqiy bot bilan SINALMAGAN** (token yo'q). Tekshiruv ro'yxati: `docs/BUYURTMA.md` 10-bo'lim |
| Tugunlarga masofadan buyruq (yangilash, sozlama yuborish) | **Yo'q** |
| Ikki bosqichli kirish (operatorlar uchun) | **Yo'q** |

## 7. Operator paneli (`apps/operator`)

Barcha sahifalar va oynalar yozilgan, yig'iladi va suratga olish skripti orqali haqiqiy brauzerda, haqiqiy tugun ulangan holda ochib
ko'rilgan (23 ta surat). To'lovni saqlash, obunani to'xtatish va dorixona yaratish oynalari ochilgan va to'ldirilgan, lekin ekrandan
yakuniy «Saqlash» bosilmagan — bu amallar server testlarida tekshirilgan.

## Ma'lum cheklovlar va texnik qarz

- Litsenziya ochiq kaliti tugunga birinchi ulanishda qabul qilinadi (trust-on-first-use); o'rnatuvchi paydo bo'lgach dastur bilan birga beriladi.
- HTTPS dasturda bor, lekin sertifikat berilmasa tugun HTTP da ishlaydi (ogohlantiradi); markaz uchun domen va sertifikat, dorixona LAN sertifikatini chiqarish — o'rnatuvchi/joylashtirish bosqichida. Tugun ishchi rejimda markazga faqat `https://` bilan ulanadi.
- Nusxada o'chirilgan qatorlar (masalan bekor qilingan kirimning markirovka kodlari) o'chirilmaydi.
- Obuna cheklovi dasturiy: tugun kompyuteriga to'liq kirish huquqi bor odam uni aylanib o'tishi mumkin (kod ochiq ishlaydi). Haqiqiy himoya shartnoma va yangilanishlar orqali.

- Kassa va tugun bazasi fayllarining o'zi shifrlanmagan (kalitlar DPAPI da, token shifrlangan); o'rnatishda BitLocker talab qilinadi. To'liq baza shifrlash — SQLCipher qo'llaydigan drayver bilan, desktop qobig'i bosqichida (DECISIONS.md 31).
- Kassa ma'lumotlar papkasi yangi versiyada ochilgach (u bazani imzolaydi) eski versiya bilan ishlatilsa, keyingi yangi versiya `TAMPERED` beradi.
- Fiskal modul bekor qilgan chekda bazada bo'lmagan (noma'lum) markirovka kodi "omborda" holatiga qaytishi mumkin (`revertCodes`).
- Veb-panel tokeni `sessionStorage` da (sessiya serverda yopiladi); ikki bosqichli kirish yo'q.
- `pnpm demo:server` faqat namoyish uchun: PGlite bitta ulanishli, ishchi yuk uchun emas.
- Ishga tushirish `tsx` orqali (manba koddan); ishchi muhit uchun yig'ilgan to'plam tayyorlanmagan.

## Keyingi qadamlar (tavsiya etilgan tartib)

1. Operatorga integratsiya xati, parallel ravishda reyestrdagi kassa egasi bilan muzokara → `FiscalModule` ning haqiqiy amalga oshirilishi.
2. Dorixona uchun o'rnatuvchi: tugun (Windows xizmati) + kassa (desktop qobiq), LAN sertifikatini yaratish va kassaga ishonchli qilib o'rnatish, BitLocker tekshiruvi, SQLCipher.
   Ekspertiza uchun hujjatlar (texnik pasport, o'rnatish qo'llanmasi, soliq inspektori yo'riqnomasi) — `docs/XAVFSIZLIK.md` ga tayanib.
3. Markaziy serverni joylashtirish: haqiqiy PostgreSQL, HTTPS, zaxira nusxa, xabarnomalar (muddat, oflayn tugun).
4. Didox: API arizasi (markaziy server statik IP manzili bilan) → hamkorlik tokeni → operator panelida «Didox (EHF)» → sinov muhitida `docs/DIDOX.md` dagi tekshiruv ro'yxati (1–9).
5. Bitta dorixonada sinov: tovar bazasini import qilish (Excel/1C), boshlang'ich qoldiq.
6. Asl Belgisi: sinov muhitida tekshirish (`docs/ASL-BELGISI.md` 13.3 ro'yxati; dorixona API kaliti va CRPT Turon dan sinov muhiti kerak), keyin `block` rejimi haqida qaror. Elektron retsept integratsiyasi (hujjat olingach).
7. Distribyutorlarga buyurtma: BotFather tokeni → `docs/BUYURTMA.md` 10-bo'limdagi sinov; keyin 2-bosqich (11-bo'lim).
