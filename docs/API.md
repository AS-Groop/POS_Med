# API ma'lumotnomasi

Ikki server bor: **dorixona tuguni** (`apps/server`, quyida "Tugun") va **markaziy server** (`apps/hub`, oxirgi bo'lim).
Ikkalasi ham yo'llarni `/api` prefiksi bilan ham qabul qiladi (panel shu serverdan berilganda).

Shartnoma manbasi — kod: har bir yo'lning kirish sxemasi (zod) `apps/server/src/modules/*.ts` da, kassa↔server formatlari
`packages/domain/src/wire.ts` da. Yo'l qo'shilganda yoki o'zgarganda bu fayl ham yangilanadi; xatti-harakat
`apps/server/test/server.test.ts` bilan tekshiriladi.

## Umumiy

- JSON. Summalar tiyinda (butun son), miqdor baza birlikda, sana `yyyy-MM-dd`, vaqt ISO 8601.
- Foydalanuvchi: `Authorization: Bearer <token>`. Kassa: `Authorization: Register <token>`.
- Xato: `{ "error": { "code", "message", "details"? } }`. 400 tekshiruv, 401 kirilmagan, 403 huquq yo'q, 404 topilmadi,
  409 holat ziddiyati, 422 hujjatni o'tkazib bo'lmadi (`details.errors[]`), 429 `TOO_MANY_REQUESTS` (bitta IP dan 10/daqiqa yoki 50/soat; `retry-after` sarlavhasi).
- Sessiya serverda: token har so'rovda tekshiriladi; chiqish, parol/rol o'zgarishi yoki harakatsizlikdan (panel 30, operator 15 daqiqa; umumiy
  8 soat) keyin 401. Odam harakatisiz fon so'rovi `x-background: 1` bilan yuboriladi — u sessiyani uzaytirmaydi.
- Yo'l × rol jadvali (avtomatik): `docs/XAVFSIZLIK-ROLLAR.md`. Har bir javobda xavfsizlik sarlavhalari (CSP va b.), JSON javobda `cache-control: no-store`.
- Veb-panel ishlab chiqishda `/api/...` orqali murojaat qiladi (Vite proksi prefiksni olib tashlaydi).

## Tugun (dorixonadagi server)

| Yo'l | Huquq | Vazifa |
|---|---|---|
| `GET /health` | — | Holat (`ok`, `time`; versiyasiz) |
| `POST /setup` | `SETUP_TOKEN` berilgan bo'lsa `x-setup-token`; aks holda faqat birinchi marta va faqat shu kompyuterdan (403 `SETUP_CLOSED`) | Tashkilot, filial, 3 ta joy va egasini yaratadi |
| `POST /auth/login` | — | Token. Login yo'q, parol xato, hisob o'chirilgan yoki bloklangan (5 xato → 15 daqiqa) — bir xil 401 `INVALID_CREDENTIALS`. IP cheklovi (429) `/setup`, `/pos/activate`, `/auth/change-password` da ham |
| `POST /auth/logout` | kirgan | Sessiyani serverda yopadi |
| `GET /auth/me` | kirgan | Foydalanuvchi, tashkilot, sozlamalar |
| `POST /auth/change-password` | kirgan | Parolni almashtirish; boshqa sessiyalar yopiladi. Qisqa, loginli yoki oddiy parol — 400 `WEAK_PASSWORD` (foydalanuvchi yaratishda ham) |
| `PATCH /org/settings` | `org.manage` | Qoidalar (narx, kassa, oflayn, kirim) |
| `GET /branches` · `POST /branches` · `POST /locations` | kirgan · `org.manage` | Filiallar va joylar |
| `GET/POST /users` · `PATCH /users/:id` | `org.manage` | Foydalanuvchilar |
| `GET/POST /registers` · `PATCH /registers/:id` | `org.manage` | Kassalar (ro'yxatda `serial` — virtual kassa seriya raqami `PM-XXXX-XXXX-XXXX`) |
| `POST /registers/:id/activation-code` | `org.manage` | Bir martalik kod (30 daqiqa); eski token bekor bo'ladi |
| `GET /products?q=&rx=&active=` · `GET /products/:id` | `catalog.read` | Tovarlar (nom, MNN, MXIK, shtrix-kod bo'yicha qidiruv; `q` ga markirovka kodi berilsa undagi GTIN bo'yicha — tovar shtrix-kodi yoki ma'lumotnomada shu GTIN ga tegishli MXIK; `gtinFromScan`) |
| `GET /products/unit-names` | `catalog.read` | Dorixonada ishlatilgan birlik nomlari (kartochkadagi «Birlik nomi» tanlovi uchun; standart ro'yxat — domen `STANDARD_UNIT_NAMES`) |
| `POST /products` · `PUT /products/:id` | `catalog.write` | Tovar kartochkasi (shtrix-kodlar bilan) |
| `GET /drug-catalog?q=&limit=` · `GET /drug-catalog/status` | `catalog.read` | Dorilar ma'lumotnomasi (umumiy, faqat o'qiladi): nom/MNN/ishlab chiqaruvchi so'zlari, MXIK yoki shtrix-kod bo'yicha qidiruv; `productId` — tashkilotda shu MXIK/shtrix-kodli kartochka bor bo'lsa. Kassa uchun: `GET /pos/drug-catalog?gtin=` va `GET /pos/drug-catalog/search?q=` (kassa tokeni; faqat kartochkasi yo'q dorilar) |
| `GET/POST /partners` · `PUT /partners/:id` | `catalog.read` / `catalog.write` | Kontragentlar |
| `GET /documents?kind=&status=&branchId=` · `GET /documents/:id` | `stock.read` | Ombor hujjatlari |
| `POST /documents` · `PUT /documents/:id` | turiga qarab | Qoralama yaratish / tahrirlash |
| `POST /documents/:id/post` | turiga qarab | O'tkazish (barcha xatolar ro'yxati bilan 422) |
| `POST /documents/:id/cancel` | turiga qarab | Qoralamani bekor qilish; o'tkazilgan kirimni — tovarga tegilmagan bo'lsa |
| `POST /inventory/start` | `stock.inventory` | Qoldiq "surati" bilan inventarizatsiya qoralamasi |
| `GET /stock?branchId=&locationId=&productId=&q=&expiringInDays=` | `stock.read` | Partiya darajasidagi qoldiq |
| `GET /batches/:id/movements` | `stock.read` | Partiya harakatlari |
| `PATCH /batches/:id/price` | `price.write` | Sotuv narxi (chegara tekshiruvi, tarix) |
| `POST /recalls` | `recall.manage` | Seriyani bloklash / blokni olish |
| `GET /sales?from=&to=` · `GET /sales/:id` | `sales.read` | Cheklar |
| `GET /reports/sales-summary` · `/profit` · `/low-stock` · `/controlled-journal` | `reports.read` | Hisobotlar |
| `GET /dashboard` | `stock.read` | Qisqa ko'rsatkichlar (eski; panel endi `/dashboard/overview` ni ishlatadi); `sales.read` bo'lmasa `today: null` |
| `GET /dashboard/overview?days=7\|14\|30\|90&branchId=` | `stock.read` | Bosh sahifa: `stock`, `alerts`, `draftDocuments` har doim; `sales` (kunlar, jami va oldingi davr, bugun/kecha, to'lov turlari, hafta kuni×soat, kassirlar, top tovarlar, retseptli ulush, ochiq smenalar) — `sales.read` bo'lmasa `null`; `profit` va `stock.costValue` — `reports.read` + tarifda `reports` bo'lmasa `null`. Kunlar Toshkent vaqti bo'yicha |
| `GET /alerts?open=` · `POST /alerts/:id/resolve` | `stock.read` / `stock.move` | Ogohlantirishlar |
| `GET /audit?entity=&entityId=` | `audit.read` | Harakatlar jurnali |
| `GET /edo/connection` | `edo.use` | Didox seansi holati (markazga ulanganmi, kirilganmi, kim, qachongacha) va E-IMZO API kalitlari. Tokenlar qaytarilmaydi |
| `POST /edo/login` `{ method: 'eimzo', tin, pkcs7, signatureHex }` yoki `{ method: 'password', tin, password }` | `edo.use` | Didox'ga kirish markaz orqali; seans 350 daqiqa |
| `POST /edo/logout` | `edo.use` | Seansni o'chirish |
| `POST /edo/fetch` `{ from, to }` | `edo.use` | Didox'dan kiruvchi 002/008 hujjatlar → `{ listed, fetched, unchanged, otherTypes }` |
| `POST /edo/documents/:id/refresh` · `GET /edo/documents/:id/pdf` | `edo.use` | Holatni yangilash · bosma shakl (base64) |
| `POST /edo/documents/:id/accept/prepare` `{ withoutReceipt? }` → `{ data64 }`; `POST .../accept` `{ pkcs7, signatureHex, withoutReceipt? }` | `edo.sign` | Didox'da qabul qilish (holat 2 va o'tkazilgan kirim shart) |
| `POST /edo/documents/:id/reject/prepare` `{ comment }` → `{ data64 }`; `POST .../reject` `{ comment, pkcs7, signatureHex }` | `edo.sign` | Didox'da rad etish |
Didox xatolari: `EDO_LOGIN_REQUIRED` (409), `DIDOX_NOT_CONFIGURED`/`HUB_UNREACHABLE` (503), `DIDOX_PARTNER` (502), `TIN_MISMATCH` (403), `DIDOX_LOGIN_FAILED` (422). Batafsil: `docs/DIDOX.md`.
| `POST /edo/import-json` | `edo.use` | Hujjat JSON ini qo'lda yuklash |
| `GET /edo/documents` · `GET /edo/documents/:id` | `edo.use` | Hujjatlar; qatorlar va tovarga moslik |
| `POST /edo/links` | `edo.use` | Qatorni tovar kartochkasiga bog'lash (eslab qolinadi) |
| `POST /edo/documents/:id/create-receipt` | `stock.receive` | EHFdan kirim qoralamasi |
| `GET /asl/connection` | `stock.read` | Asl Belgisi ulanishi: muhit, STIR, kalit muddati (`keyDaysLeft`), oxirgi tekshiruv, qoidalar. Kalit qaytarilmaydi |
| `PUT /asl/connection` `{ env: 'stage'\|'prod', apiKey?, tin?: string\|null }` · `DELETE /asl/connection` | `org.manage` | Kalitni saqlash (shifrlangan) va darhol tekshirish (§2.1.4) / o'chirish. `tin` — Asl Belgisidagi STIR tashkilot STIRidan farq qilsa (null — tashkilot STIRi) |
| `POST /asl/connection/check` | `org.manage` | Kalitni qayta tekshirish |
| `POST /asl/codes/check` `{ codes }` | `stock.receive` | Ixtiyoriy kodlarni tekshirish (keshsiz) |
| `POST /asl/expand` `{ code }` | `stock.receive` | Quti (SSCC/AIC) kodidan ichidagi qadoq kodlari: `{ codes, forbidden, missing }` |
| `GET /asl/product-file/:id` | `stock.read` | Asl Belgisi kartochkasidagi fayl (mahsulot fotosurati, §10.4) rasm sifatida (`image/*`). `id` — `details.card.attributes[].files` dagi fayl nomi; Asl Belgisiga avval kengaytma bilan, 404 bo'lsa kengaytmasiz so'raladi. Rasm bo'lmagan javob uzatilmaydi |
| `POST /asl/inspect` `{ code }` | `stock.read` | «Kodni sinash»: koddan o'qilgani (`decoded`), bizning baza va dorilar ma'lumotnomasi (`local.product`, `local.marking`, `local.reference` — shtrix-kod, bo'lmasa kartochka MXIK i bo'yicha; Asl Belgisi ulanmagan bo'lsa ham), Asl Belgisi xulosasi (`evaluation`), odam o'qiydigan tafsilot (`details.code` — §9.1+§9.2, `details.history`, `details.card` — §10.2+§10.3 atributlar bilan; nomsiz STIRlar §12.1 dan), qisqa tavsif (`product`) va §9.3/§9.1/§9.2/§9.4/§10.2/§10.3 ning ishlovsiz javoblari (`raw`). Hech narsa yaratmaydi |
| `GET /asl/product?gtin=` · `GET /asl/party/:tin` | `catalog.read` · `stock.read` | Asl Belgisidagi tovar tavsifi (§10.2) · kontragent holati (§12.1) |
| `POST /documents/:id/asl-check` | `stock.receive` | Kirim kodlarini tekshirish: `{ lines[{ lineNo, results[{ code, verdict, issues }] }], summary, policy, error? }`; natija keshga yoziladi va o'tkazishda ishlatiladi |

| `GET /node/status` | kirgan | Markazga ulanish va obuna holati |
| `POST /node/enroll` `{ hubUrl, code }` | `org.manage` | Tugunni markaziy serverga ulash (bir martalik kod) |
| `POST /node/sync` | `org.manage` | Markaz bilan hozir aloqa qilish |
| `GET /export/products.csv` · `/export/stock.csv` · `/export/sales.csv?from=&to=` | o'qish huquqi | Ma'lumotni yuklab olish; obuna holatidan qat'i nazar ochiq |

Obuna sababli yopilgan amal `402 { error: { code: "SUBSCRIPTION", message, details: { stage, paidUntil } } }` qaytaradi.
Nazoratdan tashqari yo'llar: `/auth/*`, `/setup`, `/node/*`, `/pos/*`, `/export/*`, barcha `GET` (hisobotlardan tashqari).

Hujjat turlari (`kind`): `receipt` (huquq `stock.receive`), `transfer`, `write_off`, `supplier_return` (`stock.move`), `inventory` (`stock.inventory`).

### Distribyutorlarga buyurtma (`orders.use`; docs/BUYURTMA.md)

| Yo'l | Vazifa |
|---|---|
| `GET /orders/distributors` | Markazdan: dorixonaga ko'rinadigan distribyutorlar, prays sanasi, minimal summa, Telegram ulanganmi |
| `POST /orders/offers {productIds[] \| q}` | Markazdan takliflar (kartochkalar MXIK/shtrix-kodi bo'yicha yoki matn) + dorixonadagi `productId` |
| `GET /orders/needs?branchId&days=30&cover=14&onlyLow` | Dorixonaning barcha tovarlari + buyurtma taklifi (sotuv tezligi, minimal qoldiq, yo'ldagi), `low` belgisi — internetsiz |
| `POST /orders/catalog {branchId, q, page}` | Barcha prayslar dori bo'yicha guruhlangan (eng arzon/qimmat, takliflar); `q` — nom, shtrix-kod yoki markirovka kodi |
| `GET /orders` · `GET /orders/:id` · `POST /orders` · `PUT /orders/:id` · `DELETE /orders/:id` | Buyurtmalar; qoralama (bitta distribyutor — bitta buyurtma) |
| `POST /orders/:id/send` · `POST /orders/:id/cancel` · `POST /orders/refresh` | Markazga yuborish, bekor qilish, holatni olish (kirim o'tkazilgan bo'lsa «qabul qilib olindi» yuboriladi) |
| `POST /orders/:id/create-receipt {locationId, docDate}` | `stock.receive`: buyurtmadan kirim qoralamasi |
| `GET /orders/:id/compare` · `POST /orders/:id/link-edo {edoDocumentId\|null}` | Buyurtma / EHF / kirim solishtiruvi; EHF nomzodlari (shu distribyutor STIR i) |

`GET /orders/needs` javobida `askedCount` (defektura) va `requested` (kartochkasiz so'ralgan dorilar). Kassa: `POST /pos/push` dagi `defectura` hodisasi; kassa lokal API `POST /api/defectura {productId? | mxikCode?, name}`.

### Kassa uchun

| Yo'l | Vazifa |
|---|---|
| `POST /pos/activate` `{ code, appVersion? }` | Faollashtirish kodini doimiy tokenga almashtiradi (ochiq) |
| `GET /pos/sync?cursor=&appVersion=` | `SyncPullResponse`: sozlamalar, tovarlar, shtrix-kodlar, partiyalar, qoldiq, kodlar, kassirlar, yangi kursor |
| `POST /pos/push` `{ events: PosEvent[] }` | `PosPushResult`: har bir hodisa uchun `accepted` / `duplicate` / `retry` / `rejected` va ogohlantirishlar. Hodisa turlari: `shift_opened`, `shift_closed`, `cash_operation`, `sale`, `security` (`code`: `TAMPERED` / `LOGIN_LOCKED` → `POS_SECURITY` ogohlantirishi va audit). `serverTime` — kassa soatini moslash uchun (sinxron javobida ham) |
| `POST /pos/asl-check` `{ codes }` | `PosAslCheckResponse`: har bir kod uchun `verdict` (`ok`/`negative`/`unknown`), sabablar, `source` (`api`/`cache`/`none`). Tugun Asl Belgisini `saleTimeoutMs` dan ortiq kutmaydi |

Ogohlantirish turlari: `NEGATIVE_STOCK`, `MARKING_DOUBLE_SALE`, `MARKING_MISSING`, `MARKING_UNKNOWN`, `MARKING_UNREADABLE`, `TOTAL_MISMATCH`,
`EXPIRED_SOLD`, `BLOCKED_SOLD`, `PRICE_OVER_LIMIT`, `RX_WITHOUT_PRESCRIPTION`, `REFUND_EXCEEDS_SALE`, `REFUND_LINE_UNKNOWN`,
`CASH_DISCREPANCY`, `POS_EVENT_REJECTED`, `SHORT_EXPIRY_RECEIVED`, `ASL_SOLD_NEGATIVE` (Asl Belgisida salbiy kod sotilgan),
`ASL_RECEIPT_NEGATIVE` (salbiy kod "ogohlantirish" rejimida kirim qilingan). O'tkazish xatosi: `ASL_NEGATIVE` ("to'xtatish" rejimida).
943-son qaror (2026-12-02): `sale` hodisasida ixtiyoriy `correction` (tuzatuvchi chek) va `refundBuyer` (qaytarishda xaridor F.I.O.) —
`sales.correction` (jsonb), `sales.refund_buyer` ustunlariga (migratsiya `010_vm943.sql`). `RX_WITHOUT_PRESCRIPTION` — elektron retsept ID siz
Rx sotuv kelganda (`rxPolicy` `off` bo'lmasa); `MARKING_MISSING` — markirovkali tovar kodsiz sotilganda (sozlamadan qat'i nazar).

## Kassaning lokal API si (`127.0.0.1:4310`, faqat kassir ekrani uchun)

`GET /api/bootstrap` (sessiya cookie sini beradi), `GET /api/status`, `POST /api/activate`, `POST /api/sync`, `POST /api/login`, `POST /api/logout`,
`POST /api/shift/open`, `POST /api/shift/close`, `GET /api/shift/report`, `POST /api/cash`, `GET /api/search?q=`, `GET /api/analogs/:id`,
`POST /api/scan` (markirovka kodida javobga `asl` qo'shiladi), `POST /api/asl-check`, `POST /api/quote`, `POST /api/checkout`, `GET /api/sales`, `GET /api/sales/by-number/:n`, `POST /api/refund`,
`GET/POST /api/held`, `POST /api/held/:id/resume`. Sxemalar: `apps/pos/src/core/routes.ts`.

943-son qaror talablari (2026-12-02, `docs/VM-943.md`):

| Yo'l | Talab |
|---|---|
| `POST /api/shift/open` `{ openingCash, timeConfirmed: true }` | `timeConfirmed` majburiy (1-ilova 29-band: kassir sana/vaqt va kassa sozligini tasdiqlaydi). Fiskal modul smenani ochmasa — xavfsizlik hodisasi, smena ochiladi |
| `POST /api/shift/close` `{ countedCash }` | Avval fiskal modulda Z-hisobot (`closeShiftWithZ`); modul rad etsa `FISCAL_Z_FAILED`, smena ochiq qoladi. Hisobotda `zReport` (modul qaytargan bo'lsa) va `correctionCount` |
| `POST /api/checkout` `{ cart, payments, correction? }` | `rrn` (tranzaksiya raqami) vaqtincha ixtiyoriy, berilsa formati tekshiriladi (DECISIONS 50). `correction: { reason: 'no_register' \| 'violation', basis, settledOn }` — tuzatuvchi chek (38¹-band), faqat `pos.refund` huquqi bilan. Rx qatorda `prescription: { kind: 'electronic', number }` majburiy |
| `POST /api/refund` `{ saleId, items, method, cardType?, rrn?, buyerName }` | `buyerName` — xaridor F.I.O., 3–150 belgi, majburiy (37-band); `rrn` ixtiyoriy (berilsa formati tekshiriladi) |
| `GET /api/status` | `lock` da `FISCAL_MODULE_MISMATCH` bo'lishi mumkin; `fiscalModuleSerial` (bog'langan modul), `payments: { card, qr, notice }` (terminal/QR ulanganmi) |

## Markaziy server (`apps/hub`, standart port 3100)

Operator: `Authorization: Bearer <token>`. Tugun: `Authorization: Node <token>`. Rollar: `admin` (hammasi), `billing`
(dorixona, tarif, to'lov), `support` (kuzatuv, ulash kodi, ma'lumotni ko'rish). Sxemalar: `apps/hub/src/app.ts`;
xatti-harakat: `apps/hub/test/hub.test.ts`.

| Yo'l | Kim | Vazifa |
|---|---|---|
| `POST /setup` | `HUB_SETUP_TOKEN` berilgan bo'lsa `x-setup-token`; aks holda faqat shu kompyuterdan; bir marta | Birinchi administrator |
| `POST /auth/login` · `POST /auth/logout` · `GET /auth/me` | — · operator · operator | Kirish (tugundagi kabi bir xil 401 va 429; `/setup`, `/node/enroll` ham cheklangan), chiqish; operator, litsenziya ochiq kaliti va markaz versiyasi |
| `GET/POST /operators` · `PATCH /operators/:id` | admin | Operatorlar |
| `GET /plans` · `POST /plans` · `PUT /plans/:id` | operator · billing | Tariflar (narx, modullar, kassa/filial chegarasi) |
| `GET /overview` | operator | Yig'ma holat va e'tibor talab qiladigan dorixonalar |
| `GET /tenants` · `GET /tenants/:id` | operator | Dorixonalar: obuna bosqichi, aloqa, tugunlar, to'lovlar, litsenziyalar |
| `POST /tenants` | billing | Yangi dorixona (sinov muddati bilan) va uning birinchi tuguni |
| `PATCH /tenants/:id` | billing | Ma'lumot, tarif, cheklash kunlari, obunani to'xtatish/tiklash (sabab majburiy); muddatni qo'lda — faqat admin |
| `POST /tenants/:id/payments` | billing | To'lovni qayd qilish va muddatni uzaytirish |
| `POST /tenants/:id/nodes` · `PATCH /nodes/:id` | support, billing | Tugun qo'shish, nomlash, o'chirish |
| `POST /nodes/:id/enroll-code` | support, billing | Bir martalik ulash kodi (60 daqiqa) |
| `GET /nodes/:id/telemetry` | operator | Holat tarixi |
| `GET /tenants/:id/data` | operator | Nusxadagi jadvallar va qatorlar soni |
| `GET /tenants/:id/data/:table?reason=` | support | Nusxani ko'rish — sabab majburiy, jurnalga yoziladi |
| `GET /audit` | admin | Operatorlar amallari jurnali |
| `POST /node/enroll` `{ code, tin, appVersion }` | ochiq | Kod → tugun tokeni, litsenziya, ochiq kalit. STIR shartnomadagi bilan mos bo'lishi shart |
| `POST /node/heartbeat` `{ appVersion, telemetry }` | tugun | Holatni qabul qiladi, joriy litsenziyani qaytaradi |
| `POST /node/replicate` `{ batches: [{ table, rows: [{ pk, data }] }] }` | tugun | Ma'lumot nusxasi (kalit bo'yicha ustidan yoziladi) |
| `POST /node/didox/:op` | tugun | Didox shlyuzi: `timestamp`, `login`, `list`, `get`, `documentBase64`, `toSign`, `joinSignatures`, `sign`, `reject`, `pdf` → `{ data, environment }`. Hamkorlik tokeni markazda qo'shiladi; kirish faqat dorixona STIR i nomidan; obuna (EHF moduli) tekshiriladi; tugunga 120 so'rov/daqiqa |
| `POST /node/orders/:op` | tugun | Buyurtma (docs/BUYURTMA.md): `distributors`, `offers {mxik[], gtin[]}`, `search {q}`, `catalog {q, gtin, page, pageSize}` (dori bo'yicha guruhlangan), `submit {clientOrderId, number, distributorId, lines[{priceItemId, qty}], ...}`, `status {clientOrderIds}`, `cancel`, `received`. Obuna (`orders` moduli) tekshiriladi (`status`, `cancel`, `received` dan tashqari); 120 so'rov/daqiqa |
| `GET/POST /distributors` · `GET/PUT /distributors/:id` · `PUT /distributors/:id/clients` | operator · support | Distribyutorlar, ko'rinish (`all`/`clients`), minimal buyurtma, javob muddati |
| `POST /distributors/:id/contacts` · `PATCH /contacts/:id` · `POST /contacts/:id/link-code` | support | Buyurtma oladigan xodimlar; bir martalik Telegram havolasi (48 soat, kod faqat javobda) |
| `POST /distributors/:id/price-lists/preview` · `POST /distributors/:id/price-lists` `{ fileBase64, fileName?, validDate?, mapping }` | support | Prays (.xlsx/.csv): ustunlar taklifi → import, ma'lumotnomaga bog'lash |
| `GET /price-lists/:id/items?filter=unmatched` · `GET /price-items/:id/candidates` · `POST /price-items/:id/link {mxikCode\|null}` | operator · support | Bog'lanmagan qatorlar, nomzodlar, bog'lash (eslab qolinadi) |
| `GET /orders` · `GET /orders/:id` · `GET /orders/:id/file` · `POST /orders/:id/resend` | operator · support | Barcha buyurtmalar, tarix, .xlsx, Telegram'ga qayta yuborish |
| `GET/PUT /telegram/settings` · `GET /telegram/messages` · `POST /telegram/webhook` · `POST /telegram/demo/press` · `POST /telegram/demo/message` | operator · admin · Telegram · namoyish | Bot sozlamasi (token tekshiriladi, qaytarilmaydi), xabarlar lentasi, webhook (`X-Telegram-Bot-Api-Secret-Token`), namoyishda tugma bosish |
| `GET /didox/settings` · `PUT /didox/settings` `{ environment: 'demo'\|'test'\|'prod', partnerToken? (null — o'chirish) }` | operator · admin | Didox ulanishi va oylik foydalanish; token qaytarilmaydi |

## Kassa lokal API: jurnal, kassa, smena, ro'yxat

| Yo'l | Vazifasi |
|---|---|
| `GET /api/catalog?offset=&limit=` | Dorilar ro'yxati: `{ total, items: ProductView[] }`; sotuvga yaroqli qoldig'i borlar birinchi, keyin nom bo'yicha |
| `GET /api/sales?scope=shift\|all&type=sale\|refund&number=&offset=&limit=` | Cheklar jurnali: `{ total, saleTotal, refundTotal, items }` (har bir chekda kassir, to'lov turlari, `refundedTotal`, `originalNumber`, `synced`) |
| `GET /api/sales/:id` | Chek tafsiloti: `{ sale, cashierName, refunds, refundable, canRefund, originalNumber, receiptText }` |
| `GET /api/cash?shiftId=` | Smenadagi naqd pul amallari (standart: joriy smena) |
| `GET /api/shifts` | Oxirgi 30 smena, har biri yig'ma hisobot bilan |
| `GET /api/shift/report?shiftId=` | Smena hisoboti (standart: joriy). Javobda `cashierName`, `closedAt`, `countedCash`, `difference` ham bor |
| `POST /api/shift/report/print` `{ shiftId? }` | Hisobotni chek printerida chop etish (ichki hisobot, fiskal emas) |
| `POST /api/shift/close` | Javob — yopilgan smena hisoboti + `print` (yakuniy hisobot avtomatik chop etiladi) |

## Kassa lokal API: chek printeri

| Yo'l | Vazifasi |
|---|---|
| `GET /api/printer` | Printer holati: `{ configured, autoPrint, description, lastError }` |
| `POST /api/diagnostics/scanner` `{ events, decoded }` | "Skaner sinovi" oynasi: xom tugma hodisalarini `scanner-diag.jsonl` ga yozadi |
| `POST /api/server` `{ serverUrl }` | Tugun manzilini almashtirish (qayta faollashtirishsiz); `https://` yoki ichki tarmoqdagi `http://`; token bilan sinxron o'tmasa avvalgi manzil qoladi (`BAD_SERVER_URL`, `SERVER_UNREACHABLE`). `GET /api/status` da `serverUrl` |
| `GET /api/printers` | Printer sozlamalari bo'limi: barcha mavjud printerlar, joriy tanlov va holat (`{ items, error, settings, status, platform }`) |
| `POST /api/printer/settings` `{ printerId?, printerName?, paper?, autoPrint? }` | Printerni belgilash; faqat ro'yxatdagi printer, ichki tarmoqdagi `tcp:` manzil, `none` yoki (kompyuterda) `auto`. Xato — 422 `BAD_PRINTER` |
| `POST /api/printer/test` | Sinov cheki (FISKAL CHEK EMAS) |
| `POST /api/print` `{ saleId }` | Chekni qayta chop etish |
| `POST /api/checkout`, `POST /api/refund` | Javobga `print: { ok, error? } \| null` qo'shildi (null — avtomatik chop etish o'chiq) |

Batafsil: `docs/QURILMALAR.md`.
