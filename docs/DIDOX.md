# Didox (EHF) integratsiyasi

Manba: https://api-docs.didox.uz/ru/ («01. Работа с E-IMZO», «02. Регистрация», «03. Логин», «04. Аккаунт», «06. Документы»,
«07. JSON документов»), o'qilgan sana: 2026-11-30. E-IMZO protokoli — Aziz kompyuteridagi E-IMZO 6.4.7 ning o'z API sahifasi
(`https://127.0.0.1:64443/apidoc.html`, `e-imzo.js`) bilan solishtirilgan.

**Holati (2026-11-30): yozilgan va soxta Didox bilan butun zanjir sinalgan; haqiqiy Didox bilan SINALMAGAN** — hamkorlik tokeni va
sinov muhitiga kirish hali yo'q. Pastdagi «Haqiqiy tekshiruvda nima ko'riladi» bo'limiga qarang.

## Arxitektura: token markaziy serverda (Aziz qarori, 2026-11-30)

```
 Brauzer (panel)                Dorixona tuguni (apps/server)          Markaziy server (apps/hub)            Didox
 ─ E-IMZO (ws 127.0.0.1)  ──►   /edo/login, /edo/fetch, ...      ──►   POST /api/node/didox/:op       ──►   api-partners / testapi3
   imzo shu yerda                user-key (shifrlangan, 350 daq)         + Partner-Authorization               (IP ga bog'langan)
                                 Node tokeni bilan                       ro'yxatdagi amallar, STIR tekshiruvi
```

- **Hamkorlik tokeni (`Partner-Authorization`) faqat markazda** (`didox_settings.partner_token_enc`, AES-256-GCM). Operator paneli →
  «Didox (EHF)» bo'limida kiritiladi (faqat administrator), hech qachon qayta ko'rsatilmaydi va jurnalga yozilmaydi.
  Sabab: Didox API arizasi sinov va ishchi muhit uchun IP manzil so'raydi → kirish IP ga bog'lanadi; token bizning (integrator) sirimiz.
- **Dorixonada faqat foydalanuvchi seansi** (`user-key`, Didox 360 daqiqa beradi, biz 350 daqiqa deb hisoblaymiz) —
  `edo_connections.user_token_enc` da shifrlangan. Dorixona panelida hamkorlik tokeni so'ralmaydi (eski `PUT /edo/connection` olib tashlangan,
  `006_edo_hub.sql` ustunni o'chiradi).
- **Imzo faqat brauzerda** (E-IMZO). Tugun va markaz tayyor imzoni uzatadi, kalit va uning paroli dasturga umuman tushmaydi.
- **Markaz umumiy proksi EMAS.** `apps/hub/src/didox.ts` dagi `DIDOX_OPS` — ruxsat etilgan amallar ro'yxati, har birining yo'li va
  parametrlari qotirilgan: `timestamp`, `login`, `list` (`owner=0` majburan — faqat kiruvchi), `get`, `documentBase64`, `toSign`,
  `joinSignatures`, `sign`, `reject`, `pdf`. Chiquvchi hujjat yaratish va jo'natish yo'q.
- **Kirish faqat shartnomadagi STIR nomidan.** Tashkilot kaliti STIR i markazdagi dorixona STIR iga teng bo'lishi shart; jismoniy shaxs
  (JShShIR) kaliti bilan kirilsa, markaz darhol `POST /v1/auth/company/{dorixona STIR}/login` qiladi va tugunga faqat kompaniya tokenini beradi.
  Boshqa tashkilot kaliti → `TIN_MISMATCH`.
- **Markaz ham obunani tekshiradi** (tugun litsenziyasi eskirgan bo'lsa ham): EHF moduli va faol obuna bo'lmasa — 402.
- **Chegaralar:** bitta tugundan daqiqasiga 120 so'rov (`DIDOX_NODE_RATE`); oylik foydalanish `didox_usage` da (dorixona × oy: so'rovlar,
  xatolar, oxirgi xato) — operator panelida ko'rinadi. Didox tarifida oylik so'rovlar chegarasi bor.
- **Maxfiylik:** markaz `user-key`, parol, imzo va hujjat mazmunini saqlamaydi; `hub_audit` ga faqat `didox_login|sign|reject`, hujjat
  identifikatori va natija yoziladi. Tugunda `audit_log` ga kirish (usul, STIR), qabul qilish va rad etish yoziladi.
- **8-qoida:** Didox internet talab qiladi va markaz orqali ishlaydi; markaz yoki internet bo'lmasa qo'lda kirim va JSON yuklash
  ishlayveradi. Tarmoq so'rovlari baza tranzaksiyasidan tashqarida.

## Namoyish rejimi (soxta Didox) — token olinguncha (Aziz so'rovi, 2026-11-30)

Markaziy serverda uchinchi muhit — `demo` (`apps/hub/src/didox-demo.ts`): markaz ichidagi soxta Didox. Tashqariga hech qanday so'rov
yuborilmaydi, hamkorlik tokeni kerak emas, imzo va parol tekshirilmaydi va saqlanmaydi. Butun oqim ishlaydi: kirish (haqiqiy E-IMZO
kaliti bilan ham — imzo qo'yiladi, lekin hech qayerga ketmaydi), ro'yxat, ko'rish, PDF («NAMOYISH - HAQIQIY HUJJAT EMAS»), kirim,
qabul qilish, rad etish.

- **Qanday yoqiladi:** operator paneli → «Didox (EHF)» → «Ulanishni sozlash» → «Namoyish». `pnpm demo:hub` da sozlama hali
  saqlanmagan bo'lsa avtomatik namoyish (`didoxDemoFallback`); ishchi markazda (`main.ts`) bunday standart YO'Q — u yerda sozlanmagan
  Didox `DIDOX_NOT_CONFIGURED` beradi, dorixonalarga soxta hujjat bormaydi.
- **Namunalar** (har bir dorixona STIR i uchun alohida, xotirada; markaz qayta ishga tushsa boshlang'ich holatga qaytadi):
  NAMOYISH-001 va -002 — imzo kutmoqda (farm HF, namoyish tugunidagi tovarlarga MXIK/shtrix-kod bo'yicha avtomatik bog'lanadi),
  -003 — imzolangan, -004 — rad etilgan, -005 — xizmat uchun HF (tovarsiz, «Tovarsiz hujjat» bilan qabul qilinadi), bitta TTN
  (ro'yxatda bor, tugun uni o'tkazib yuboradi). Yetkazib beruvchilar — namoyish tugunidagi hamkorlar (STIR 300000002–5).
- **Belgilash:** tugun kirishda markazdan muhitni oladi (`edo_connections.environment`), har bir olingan hujjatga yozadi
  (`edo_documents.environment`, migratsiya `007_edo_environment.sql`). Panelda: qizil «NAMOYISH REJIMI» banneri, ro'yxatda va hujjatda
  «NAMOYISH» belgisi; operator panelida ham qizil banner.
- **Haqiqiy muhitga o'tish:** operator «Sinov muhiti»/«Ishchi muhit» ni tanlaydi (saqlangan token o'chmaydi). Namoyish seansi haqiqiy
  Didox'da yaroqsiz → dorixonadan qayta kirish so'raladi. Namoyish hujjatlari bazada qoladi va «NAMOYISH» belgisi bilan ko'rinadi.
- **Diqqat:** namoyish hujjatidan kirim qilinsa, tovar omborga haqiqatan qo'shiladi — faqat sinov/namoyish bazasida.

## Dorixona tomonidagi oqim (panel → «EHF (Didox)»)

1. **Kirish** — «Didox'ga kirish»: E-IMZO kaliti (.pfx yoki USB token) yoki Didox paroli.
   - E-IMZO: `apikey` → `pfx.list_all_certificates` (+ `ckc.list_ckc`) → foydalanuvchi kalitni tanlaydi → `pfx.load_key` (parolni E-IMZO
     o'z oynasida so'raydi) → `pkcs7.create_pkcs7(base64(STIR yoki JShShIR), keyId, 'no')` → tugun: markaz orqali `/v1/dsvs/timestamp`
     → `/v1/auth/{tin}/token/uz` (jismoniy shaxs bo'lsa + `/v1/auth/company/{STIR}/login/uz`).
   - Parol: `/v1/auth/{tin}/password/uz`. Parol saqlanmaydi.
2. **Didox'dan yangilash (30 kun)** — `GET /v2/documents?owner=0&doctype=002,008&dateFromCreated..&dateToCreated..&page&limit=100`,
   har bir yangi yoki o'zgargan hujjat uchun `GET /v1/documents/{id}?owner=0`. O'zgarmagani (`updated_unix` va holat bir xil) qayta
   yuklanmaydi. Boshqa turlar (TTN 041 va h.k.) o'tkazib yuboriladi. Didox identifikatori (`doc_id`) ustuvor — hujjat ichidagi
   `FacturaId` emas.
3. **Kirim** — mavjud oqim: qatorlar tovar kartochkasiga bog'lanadi (shtrix-kod / MXIK+qadoq / eslab qolingan), kirim qoralamasi,
   o'tkazish.
4. **Qabul qilish (imzolash)** — faqat hujjat holati `2` («imzongizni kutmoqda») va **kirim o'tkazilgandan keyin**
   (`EDO_RECEIPT_REQUIRED`); tovarsiz hujjat (xizmat, ijara) uchun «Tovarsiz hujjat» belgisi bilan. Hujjat bo'yicha (6-bo'lim, 10-band):
   `GET /v1/documents/{id}/documentBase64` → brauzerda imzo → `/v1/dsvs/timestamp` → `GET /v1/documents/{id}?owner=0` dan `toSign`
   → `POST /v1/dsvs/signature/join {signature1: toSign, signature2: bizning imzo}` → `POST /v1/documents/{id}/sign {signature: pkcs7B64}`.
   Huquq: yangi `edo.sign` (egasi, mudir, buxgalter). Omborchida yo'q.
5. **Rad etish** — sabab bilan: `POST /v1/documents/{id}/tosign {action: reject, comment}` → `data` imzolanadi (obyekt bo'lsa uning JSON
   matni base64 qilinadi) → timestamp → `POST /v1/documents/{id}/reject {signature, comment}` (izoh 1-qadamdagi bilan bir xil).
6. **Asl nusxa (PDF)** — `GET /v1/documents/view/{id}/pdf/uz`; **Holatni yangilash** — `GET /v1/documents/{id}`.

Xatolar: Didox seansi tugasa (`401` `user-key`) tugun tokenni o'chiradi va `EDO_LOGIN_REQUIRED` qaytaradi. Didox xatolari panelga
hech qachon 401 bo'lib bormaydi (panel uni o'z seansining tugashi deb tushunadi): noto'g'ri imzo/parol → 422 `DIDOX_LOGIN_FAILED`.
Hamkorlik tokeni rad etilsa → 502 `DIDOX_PARTNER` («xizmat ko'rsatuvchiga murojaat qiling»). Markazda token yo'q → 503
`DIDOX_NOT_CONFIGURED`. Markaz bilan aloqa yo'q → 503 `HUB_UNREACHABLE`.

## E-IMZO va panel manzili (hisobga olinishi kerak bo'lgan cheklov)

E-IMZO har bir sahifa domeni uchun API kalit talab qiladi (`apikey`). E-IMZO o'zi faqat `localhost` va `127.0.0.1` uchun ochiq kalit beradi
(ular `EIMZO_PUBLIC_KEYS` da, E-IMZO 6.4.7 ning API sahifasidan olingan). Demak:
- panel **tugun o'rnatilgan kompyuterning o'zida** `http://127.0.0.1:3000` orqali ochilsa — ishlaydi;
- panel **boshqa kompyuterdan** lokal tarmoq orqali (`http://192.168.x.x:3000` yoki nom bilan) ochilsa — E-IMZO ishlamaydi, panel buni
  aniq aytadi. Yechim: domen uchun kalitni E-IMZO ishlab chiquvchisidan (e-imzo.uz) olib, tugunga `EIMZO_API_KEYS="domen=kalit;..."`
  berish; yoki imzolovchi xodim panelni tugun kompyuterida ochishi.
- Sahifa `http` da bo'lsa E-IMZO `ws://127.0.0.1:64646`, `https` da `wss://127.0.0.1:64443` orqali ulanadi (e-imzo.js dagi kabi).
- Qabul qilish uchun E-IMZO 6.3.5 yoki yangisi kerak (Didox talabi). Azizdagi versiya 6.4.7.

## Hujjat mazmuni («07. JSON документов») va `parseInvoice`

Farm hisob-faktura (008) namunasi `parseInvoice` dan o'zgarishsiz to'g'ri o'tadi — `apps/server/test/edo-parse.test.ts`
(yuborish ko'rinishi PascalCase va saqlangan ko'rinish — kichik harfli kalitlar, `data.json` ichida).

- 008 = 002 tuzilmasi + `ProductList.HasMedical = true` + har qatorda `Serial`, `BaseSumma`, `ProfitRate`, `DispenseType` (1 — retsept bilan, 2 — retseptsiz).
- Qator: `Name`, `CatalogCode` (MXIK), `PackageCode`, `PackageName`, `Barcode`, `Count` (6 xonagacha), `Summa` (birlik narxi, QQSsiz),
  `DeliverySum`, `VatRate`, `VatSum`, `DeliverySumWithVat`, `Marks` (`HasMarking = false` bo'lsa `null`), `Origin`.
- Sarlavha: `FacturaDoc.FacturaNo/FacturaDate` (yyyy-MM-dd), `SellerTin`, `Seller.Name`, `BuyerTin`, `FacturaType` (0 — standart, 4 — tuzatilgan...).
- `Marks` ning ichki tuzilishi (KIZ va h.k.) hujjatda ko'rsatilmagan.

## Didox holat kodlari (`doc_status`)

0 qoralama · 1 kontragent imzosini kutmoqda · 2 **sizning imzongizni kutmoqda** · 3 imzolangan · 4 rad etilgan · 5 o'chirilgan ·
6 agent imzosini kutmoqda · 8 agent imzolagan · 40 haqiqiy emas · 60 ishonchli shaxs imzosini kutmoqda. `status` filtri berilmasa
ro'yxat 1, 2, 3, 4, 6, 8, 40 ni qaytaradi. (5 va 60 — hujjatdagi boshqa bo'limlardan; tekshirish kerak.)

## Haqiqiy tekshiruvda nima ko'riladi (sinov muhitida, `testapi3.didox.uz`)

Soxta Didox (`apps/hub/test/didox.test.ts`) hujjatdagi yo'llar va namunalarga ko'ra yozilgan; quyidagilar hujjatda to'liq ko'rsatilmagan:
1. `GET /v1/documents/{id}` javobida holat qaysi maydonda (`data.document.doc_status`?) — `documentMeta()`; `toSign` satrmi.
2. `GET /v1/documents/{id}/documentBase64` javob shakli (`{data: "..."}` deb olingan) — `base64ToSign()`.
3. `POST /v1/dsvs/signature/join` javobi (`pkcs7B64` deb olingan).
4. `tosign` (reject) `data` — obyektmi yoki satrmi; obyektni imzolashda aynan qaysi matn (bizda `JSON.stringify`).
5. Hamkorlik tokeni rad etilganda 401 matnida "partner" so'zi bormi (`DIDOX_PARTNER` shunga qarab ajratiladi).
6. `doctype=002,008` vergul bilan qabul qilinadimi (hujjatdagi 22-band misolida bor).
7. Markirovkali hujjatda `Marks` tuzilishi; `parseInvoice` markirovka kodlarini to'g'ri olishi.
8. Kirish yo'lidagi `locale` — biz `uz` ishlatamiz (hujjat `ru` yoki `uz` deydi).
9. `updated_unix` ro'yxatda har doim bormi (bo'lmasa har safar hujjat qayta yuklanadi — xato emas, faqat sekinroq).

## Real sinov uchun Azizdan kerak bo'ladi

1. Didox'ga API arizasi (shakl Azizda): tashkilot rekvizitlari, maqsad — «dorixona hisob tizimi: kiruvchi hisob-fakturalarni olish va
   qabul qilish», hujjat turlari 002/008, **sinov va ishchi muhit uchun markaziy serverning tashqi statik IP manzili**.
2. Markaziy server statik IP bilan joylashtirilgan bo'lishi (hozir yo'q — `docs/STATUS.md`). Sinovni Aziz kompyuteridan qilish uchun
   arizada shu kompyuterning tashqi IP manzili yozilishi mumkin (u o'zgarmas bo'lsa).
3. Hamkorlik tokeni → operator paneli → «Didox (EHF)» → «Sinov muhiti» → token.
4. Sinov uchun Didox'da ro'yxatdan o'tgan STIR va uning E-IMZO kaliti (yoki Didox sinov muhitining test kaliti), hamda sinov
   yetkazib beruvchisidan shu STIR ga yuborilgan 008 hisob-faktura (Didox sinov muhitida o'zingiz ikkinchi STIR dan yuborishingiz mumkin).
5. Didox'dan aniqlanadigan savollar: «bitta tashkilot» — biz (integrator)mi yoki har bir dorixona STIR imi; so'rovlar chegarasi tokengami
   yoki tashkilotgami; joriy narxlar (taklif muddati o'tgan; narxlar repoga yozilmaydi — Aziz qarori).

Sinov tartibi: dorixona kompyuterida (yoki namoyishda) panel `http://127.0.0.1:3000` → «EHF (Didox)» → «Didox'ga kirish» → kalit →
«Didox'dan yangilash» → hujjatni ochish → «Asl nusxa (PDF)» → bog'lash → kirim → o'tkazish → «Qabul qilish (imzolash)». Har qadamdagi
xato matni va Didox javobi (markaz jurnali `didox_usage.last_error`) yuqoridagi 1–9 bandlarni tasdiqlaydi yoki tuzatadi.

## Kalitsiz kuzatuv (2026-11-30)

Tokensiz so'rovlar: `GET /v2/documents` → 401 `No user key passed` / `Invalid user key`; `POST /v1/auth/{stir}/token/ru` va
`POST /v1/dsvs/timestamp` hamkorlik tokenisiz → 422 `Eimzo fail...` (imzo tekshiruvigacha boradi). Bu tokensiz ishlaydi degani emas
va bunga qurilmaydi.

## Didox vakilidan olingan hujjatlar (2026-11-30)

Aziz ikki fayl oldi (repoda saqlanmaydi): API ga kirish arizasi shakli va 2026-yilgi tijorat taklifi.
- **Ariza** sinov va ishchi muhit uchun alohida IP manzil so'raydi → token markazda (yuqoridagi arxitektura).
- **Tijorat taklifi** narxlari bu yerga ATAYLAB yozilmagan (Aziz qarori: shaxsiy taklif repoga chiqarilmaydi). Tuzilishi: API ga kirish
  uchun oylik to'lov («bitta tashkilotga», so'rovlar chegarasi bilan, sinov muhiti kiradi), webhook alohida xizmat, chiquvchi hujjatlar
  hujjat boshiga. Bizga faqat API ga kirish kerak; webhook shart emas — ro'yxat qo'lda yoki vaqti-vaqti bilan so'raladi.

## Keyin qilinishi mumkin (hozir yo'q)

- Avtomatik fon yangilash (masalan, har soatda) — hozir faqat tugma bilan; seans 6 soatda tugaydi va qayta kirish imzo talab qiladi,
  shuning uchun fon yangilash faqat seans ochiq paytda ma'noli.
- Webhook (Didox pullik xizmati) — markazga keladi, tugunga yetkazish kerak bo'ladi.
- Ishonchli shaxs (status 60) va TTN (041) bilan ishlash.
- Seans tokenini kassa/boshqa foydalanuvchilar uchun alohida yuritish (hozir bitta tashkilot — bitta seans).
- Didox kontragentlar ma'lumoti (STIR bo'yicha rekvizitlar) — yetkazib beruvchi kartochkasini to'ldirish.

## Qo'lda yo'l (doim ishlaydi)

Didox kabinetidan yuklab olingan hisob-faktura JSON faylini panelda «EHF (Didox)» → «JSON faylni yuklash» va undan kirim qoralamasi —
markaz va internetsiz ishlaydi (`docs/DECISIONS.md`, 10-qaror). Bunday hujjatni Didox kabinetida imzolash kerak.
