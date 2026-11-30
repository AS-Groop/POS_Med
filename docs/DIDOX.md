# Didox (EHF) integratsiyasi — hujjat bo'yicha xulosa

Manba: https://api-docs.didox.uz/ru/ («01. Работа с E-IMZO», «03. Логин», «06. Документы»), o'qilgan sana: 2026-11-30.
Kod: `apps/server/src/edo/didox.ts` (mijoz), `apps/server/src/edo/provider.ts` (`parseInvoice`), `apps/server/src/modules/edo.ts`.

## Asosiy xulosa: hamkorlik tokenisiz bo'lmaydi

Hujjatning har bir bo'limi shu gap bilan boshlanadi: «Чтобы использовать API необходимо получить партнерский токен».

- Kirish (foydalanuvchi tokeni): «Во всех запросах обязателен заголовок партнёрской авторизации: `Partner-Authorization: <PARTNER_TOKEN>`».
- Hujjatlar (ro'yxat va mazmun ham): «Все методы раздела требуют двух заголовков: `Partner-Authorization`, `user-key`».
- Tokenni Didox akkaunt menejeri beradi: https://t.me/Didox_account, +998 50 122 05 18. O'zgarishlar kanali: https://t.me/didoxapiupdates.
- Muhitlar: sinov `https://testapi3.didox.uz/`, ishchi `https://api-partners.didox.uz/`.

Ya'ni "faqat ko'rish" uchun alohida, hamkorsiz ochiq API hujjatda YO'Q. Shu sababli faqat-ko'rish qismi yozilmadi (2026-11-30).

### Serverning amaldagi xatti-harakati (kalitsiz kuzatuv, 2026-11-30)

Hech qanday tokensiz yuborilgan so'rovlar:

| So'rov | Javob |
|---|---|
| `GET /v2/documents` (sarlavhasiz) | 401 `Unauthorized. No user key passed` |
| `GET /v2/documents` (soxta `user-key`) | 401 `Unauthorized. Invalid user key` |
| `POST /v1/auth/{stir}/token/ru` (hamkorlik tokenisiz, yaroqsiz imzo) | 422 `Eimzo fail...` — imzo tekshiruvigacha yetib bordi |
| `POST /v1/dsvs/timestamp` (hamkorlik tokenisiz) | 422 `Eimzo fail...` |

Server hamkorlik tokeni yo'qligini birinchi bo'lib tekshirmaydi, lekin bu "tokensiz ishlaydi" degani EMAS: haqiqiy E-IMZO kaliti va
foydalanuvchi tokeni bilan tekshirilmagan. Ishlagan taqdirda ham bu hujjatga zid, Didox istalgan payt yopishi mumkin bo'lgan yo'l —
mahsulotni bunga qurmaymiz. Qaror Azizda (`docs/DECISIONS.md`, kutilayotgan qarorlar).

## Token olingach nima kerak bo'ladi

Dorixona tomonidan: Didox'da ro'yxatdan o'tgan STIR, E-IMZO kaliti (.pfx yoki USB token) va kompyuterda ishlab turgan E-IMZO dasturi
(yoki ro'yxatdan o'tishda qo'yilgan parol — `POST /v1/auth/{taxId}/password/{locale}`). Bizdan: hamkorlik tokeni.

Kirish (E-IMZO, faqat brauzerda — `wss://127.0.0.1:64443/service/cryptapi`):
1. `pfx/list_all_certificates` → `pfx/load_key` → `keyId` (USB token: `ckc/list_ckc`, keyId o'rniga `"ckc"`).
2. `pkcs7/create_pkcs7` — argumentlar: STIR base64 da, `keyId`, `"no"` → `pkcs7_64`, `signature_hex`.
3. `POST /v1/dsvs/timestamp` `{pkcs7, signatureHex}` → `timeStampTokenB64`.
4. `POST /v1/auth/{STIR}/token/ru` `{signature: timeStampTokenB64}` → `{token}` (UUID, 360 daqiqa).
   Jismoniy shaxs kaliti bilan kirilsa: `POST /v1/auth/company/{companyTaxId}/login/ru` (`user-key` bilan) → kompaniya tokeni.

O'qish:
- `GET /v2/documents?page=1&limit=100&owner=0&doctype=008` — `page` va `limit` majburiy (limit 1–100); `owner=0` kiruvchi;
  sana filtrlari: `dateFromCreated/dateToCreated`, `docDateFromCreated/docDateToCreated`, `dateFromUpdated/dateToUpdated`, `signDateFrom/signDateTo`;
  yana `status`, `partner` (STIR), `name`, `hasMarks`. Javob: `{data: [...], total, next_page_url}`; qator maydonlari: `doc_id`, `name` (raqam),
  `doc_date`, `doc_status`, `doctype`, `partnerTin`, `partnerCompany`, `total_delivery_sum_with_vat`, `has_marks`, `roaming_id`.
  `status` berilmasa 1, 2, 3, 4, 6, 8, 40 holatlar qaytadi (2 — bizning imzoni kutmoqda, 3 — imzolangan).
- `GET /v1/documents/{id}?owner=0` → `data.json` (mazmun), `data.document` (holat, imzolar), `data.toSign`.
- Bosma shakl: `GET /v1/documents/view/{id}/html|pdf/{locale}`; arxiv: `GET /v1/documents/{id}/archive`.
- Hujjat turlari: 002 — hisob-faktura, 008 — farm hisob-faktura, 023 — gibrid, 041 — TTN.

## Hujjat mazmuni («07. JSON документов») va `parseInvoice`

2026-11-30 da solishtirildi: farm hisob-faktura (008) namunasi `parseInvoice` dan o'zgarishsiz to'g'ri o'tadi — test
`apps/server/test/edo-parse.test.ts` (yuborish ko'rinishi PascalCase va saqlangan ko'rinish — kichik harfli kalitlar, `data.json` ichida).

- 008 = 002 tuzilmasi + `ProductList.HasMedical = true` + har qatorda `Serial`, `BaseSumma`, `ProfitRate`, `DispenseType` (1 — retsept bilan, 2 — retseptsiz).
- Qator: `Name`, `CatalogCode` (MXIK), `PackageCode`, `PackageName`, `Barcode`, `Count` (6 xonagacha), `Summa` (birlik narxi, QQSsiz),
  `DeliverySum`, `VatRate`, `VatSum`, `DeliverySumWithVat`, `Marks` (`HasMarking = false` bo'lsa `null`), `Origin`.
- Sarlavha: `FacturaDoc.FacturaNo/FacturaDate` (yyyy-MM-dd), `SellerTin`, `Seller.Name`, `BuyerTin`, `FacturaType` (0 — standart, 4 — tuzatilgan...).
- `Marks` ning ichki tuzilishi (KIZ va h.k.) bu sahifada ko'rsatilmagan — markirovkali haqiqiy hujjatda tekshirish kerak.
- Bu sahifa faqat JSON formatini tasvirlaydi; alohida ochiq (tokensiz) o'qish metodi unda ham yo'q.

## Hamkorlik tokeni qayerda turadi (2026-11-30, qaror kutilmoqda)

Hujjatda bu haqda alohida ko'rsatma YO'Q. Undan faqat model ko'rinadi: `Partner-Authorization` — integratorni (bizni) taniydi, bitta;
`user-key` — aniq soliq to'lovchini (dorixonani) taniydi, har biriniki alohida va 360 daqiqa yashaydi. Demak hamkorlik tokeni bizning
sirimiz, dorixonaga tegishli emas.

Hozirgi qoralama bunga mos EMAS: panel («Ulanish sozlamalari») har bir dorixonadan hamkorlik tokenini so'raydi va uni tugunda
`edo_connections.partner_token_enc` da saqlaydi. Token olingach bu o'zgartiriladi.

Tavsiya — **token faqat markaziy serverda (`apps/hub`), tugun Didox so'rovlarini markaz orqali yuboradi**:
- token dorixona kompyuteriga umuman tushmaydi; sizib chiqsa hamma dorixona uchun bekor qilinishi kerak bo'ladigan yagona kalit;
- Didox tokenni IP manzilga bog'lasa (hujjatda yozilmagan, so'rash kerak) boshqa yo'l qolmaydi;
- obuna nazorati va so'rovlar chegarasi bir joyda; token almashsa dorixonalarda hech narsa o'zgarmaydi;
- 8-qoidaga zid emas: EHF almashinuvi baribir internet talab qiladi, qo'lda kirim va JSON yuklash markazsiz ishlayveradi.
Markaz hujjatlarni saqlamaydi, faqat o'tkazadi (`user-key` va hujjat mazmuni jurnalga yozilmaydi). E-IMZO imzosi dorixona brauzerida qoladi.

Muqobil — markaz tokenni litsenziya bilan birga tugunga tarqatadi (DPAPI da saqlanadi, tugun Didox'ga to'g'ridan-to'g'ri murojaat qiladi):
sodda va markazga yuk tushmaydi, lekin token har bir dorixona kompyuterida turadi.

Didox akkaunt menejeridan so'raladigan savollar: token bitta integratorgami yoki har bir mijozga alohidami; IP ga bog'lanadimi;
so'rovlar chegarasi; to'lov kimdan olinadi (bizdanmi, dorixonaning Didox tarifidanmi); mijoz kompyuterida saqlashga ruxsat bormi.

## Didox vakilidan olingan hujjatlar (2026-11-30)

Aziz Didox vakilidan ikki fayl oldi (repoda saqlanmaydi): API ga kirish arizasi shakli va 2026-yilgi tijorat taklifi.

**Ariza shakli.** Tashkilot rekvizitlari, integratsiya maqsadi, hujjat turlari, oyiga taxminiy hujjatlar soni, hisob tizimi, mas'ul shaxs
va alohida sinov hamda ishchi muhit uchun IP manzil so'raladi. Xulosa (shakldan chiqarilgan, Didox matnida to'g'ridan-to'g'ri aytilmagan):
kirish IP manzilga bog'lanadi → token faqat markaziy serverda turishi kerak, tugunlar markaz orqali so'raydi. Yuqoridagi tavsiya shu bilan
tasdiqlanadi; markaziy serverga o'zgarmas (statik) IP kerak.

**Tijorat taklifi.** Narxlar bu yerga ATAYLAB yozilmagan (Aziz qarori, 2026-11-30: Didox'ning shaxsiy taklifi repoga chiqarilmaydi) —
fayl Azizda. Taklif muddati 30.09.2026 da tugagan, narxlarni qayta tasdiqlatish kerak. Tuzilishi: API ga kirish uchun oylik to'lov
(«bitta tashkilotga», so'rovlar chegarasi bilan, sinov muhiti kiradi), webhook alohida xizmat, chiquvchi hujjatlar hujjat boshiga.
Bizga hozir faqat API ga kirish kerak (kiruvchi hisob-fakturalarni o'qish); kiruvchi hujjat uchun hujjat boshiga to'lov taklifda yo'q;
webhook shart emas — ro'yxatni vaqti-vaqti bilan so'rash yetadi.

**Didox'dan aniqlanishi kerak:** «bitta tashkilot» — biz (integrator)mi yoki har bir dorixona STIRimi (ikkinchisi bo'lsa to'lov har bir
dorixonaga alohida — obuna narxiga ta'sir qiladi); so'rovlar chegarasi tokengami yoki tashkilotgami; joriy narxlar.

## Hozir ishlaydigan yo'l

Didox kabinetidan yuklab olingan hisob-faktura JSON faylini panelda «EHF (Didox)» bo'limiga qo'lda yuklash va undan kirim qoralamasi
yaratish — tokensiz ishlaydi (`docs/DECISIONS.md`, 10-qaror).
