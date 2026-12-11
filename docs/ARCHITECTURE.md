# Arxitektura

## Umumiy ko'rinish

Tizim ikki tomonga bo'linadi: **dorixona tomoni** (hamma ish shu yerda bajariladi va internetga bog'liq emas) va
**operator tomoni** (xizmat ko'rsatuvchi: obuna, litsenziya, kuzatuv, ma'lumot nusxasi).

```
        DORIXONA (lokal tarmoq, internetsiz ham ishlaydi)                    OPERATOR (xizmat ko'rsatuvchi)
 ┌─────────────────────────────────────────────────────────────┐        ┌──────────────────────────────────────┐
 │  Kassa kompyuteri                 Dorixona tuguni (apps/server)      │  Markaziy server (apps/hub)          │
 │ ┌───────────────────────┐        ┌─────────────────────────────┐    │   ├ dorixonalar, tariflar, to'lovlar │
 │ │ Kassir ekrani (React) │        │ Ombor va kassa API si        │    │   ├ litsenziya berish (Ed25519 imzo) │
 │ │ Kassa yadrosi (Node)  │◄──────►│ Boshqaruv paneli (statik)    │◄──►│   ├ tugunlar holati (kuzatuv)        │
 │ │  SQLite, navbat       │  LAN   │ Litsenziya nazorati          │HTTPS│   └ ma'lumot nusxasi (replica_rows)  │
 │ │  FiscalModule → fiskal│        │ Markaz bilan fon aloqasi     │    │  PostgreSQL                          │
 │ │  modul (HOZIR YO'Q)   │        │ PostgreSQL yoki PGlite       │    │  Operator paneli (apps/operator)     │
 │ └───────────────────────┘        └──────────────▲──────────────┘    └──────────────────────────────────────┘
 │        Panel foydalanuvchilari (brauzer) ───────┘ LAN        │
 └─────────────────────────────────────────────────────────────┘
```

- **Dorixona tuguni** — avvalgi "markaziy server"ning o'zi, endi dorixonaning ichida ishlaydi. U dorixona uchun yagona
  "haqiqat manbai": ombor, hujjatlar, cheklar shu yerda. Boshqaruv panelini ham o'zi beradi (brauzer tugun manzilini ochadi).
- **Kassa** tugunga lokal tarmoq orqali ulanadi; tugun bilan aloqa uzilsa ham o'z lokal bazasi bilan sotadi (48 soat chegarasi, 943-son qaror).
- **Markaziy server** dorixonaning ish ma'lumotini yuritmaydi. U litsenziya beradi, holatni kuzatadi va nusxa saqlaydi.
  Shuning uchun markaziy server yoki internet ishlamay qolsa, dorixonada hech narsa to'xtamaydi.

Uzilishlarga chidamlilik:

| Nima uzildi | Nima ishlaydi |
|---|---|
| Internet (dorixona ↔ markaz) | Hammasi: panel, kassalar, ombor. Litsenziya muddati tugun soatiga qarab hisoblanadi. Aloqa tiklangach holat va nusxa yuboriladi. |
| Lokal tarmoq (kassa ↔ tugun) | Kassa o'z bazasi bilan sotadi, cheklar navbatda. Panel shu kompyuterda ishlamaydi (u tugunga ulanadi). |
| Tugun kompyuteri | Kassalar sotishda davom etadi (48 soatgacha). Panel va ombor amallari tugun qayta ishga tushguncha to'xtaydi. |

CHEKLOV: hozir bitta tashkilot uchun bitta tugun. Bir nechta binodagi filiallar o'sha tugunga tarmoq orqali ulanadi, ya'ni
ular uchun oflayn ishlash faqat kassa darajasida. Har bir filialga alohida tugun (o'zaro sinxron bilan) — keyingi bosqich (DECISIONS.md).

## Texnologiyalar va nega

| Tanlov | Sabab |
|---|---|
| TypeScript, bitta monorepo (pnpm) | Narx, QQS, markirovka va chek qoidalari bitta paketda (`packages/domain`) yoziladi va kassada (oflayn) ham, serverda (qayta tekshirish) ham AYNAN shu kod ishlaydi. Summalar tiyingacha mos keladi, qoida ikki joyda ikki xil yozilmaydi. |
| PostgreSQL + RLS | Ko'p dorixona (SaaS) uchun tashkilotlarni baza darajasida ajratish: kodda `WHERE org_id` unutilsa ham boshqa tashkilot ma'lumoti ko'rinmaydi. Tranzaksiyalar va aniq butun sonli hisob. |
| Fastify + zod, ORM yo'q | Kichik va tez; har bir kirish ma'lumoti sxema bilan tekshiriladi; SQL ochiq ko'rinadi (ombor hisobida bu muhim). |
| Kassa: lokal Node yadro + SQLite (`node:sqlite`) | Internet uzilganda sotuv to'xtamaydi; fiskal modul, printer va skaner lokal qurilmalar. `node:sqlite` Node'ga o'rnatilgan — native kutubxona yig'ish kerak emas. |
| Kassir ekrani — yadroning lokal API si ustidagi React | Yadro interfeysdan mustaqil va to'liq avtomatik testlanadi. Ekran keyin desktop qobig'iga (Electron/Tauri) o'zgarishsiz o'raladi. |
| PGlite (testlar va namoyish) | Haqiqiy PostgreSQL jarayon ichida: testlar RLS bilan birga, alohida server o'rnatmasdan ishlaydi. |
| React + Vite | Ikkala interfeys uchun bir xil; `packages/ui` umumiy. |

## Paketlar orasidagi bog'liqlik

```
domain  ◄── fiscal ◄── pos(core)
   ▲            
   ├── server
   ├── ui ◄── pos(ui), web
   └── web
```

`domain` hech narsaga bog'liq emas va brauzerda ham ishlaydi. Node'ga xos kod alohida kirish nuqtasida: `@pos-med/domain/node`.

## Ma'lumotlar modeli (server)

Asosiy g'oya: **hisob birligi — partiya** (tovar + seriya + yaroqlilik muddati + narxlar), qoldiq esa (joy, partiya) juftligi bo'yicha.

- `organizations → branches → locations` (joy turi: savdo zali, zaxira ombor, karantin, sovutgich); `registers` (kassa) bitta savdo joyi va bitta karantin joyiga bog'langan.
- `products` (+ `product_barcodes`): MNN, MXIK, qadoq kodi, `pack_size`, `divisible`, `rx`, `marked`, `controlled`, saqlash sharoiti, referent narx.
- `batches`: seriya, muddat, baza narx (QQSsiz), kirim narxi, sotuv narxi, blok belgisi.
- `documents` + `document_lines`: kirim, ko'chirish, hisobdan chiqarish, yetkazib beruvchiga qaytarish, inventarizatsiya. Holat: qoralama → o'tkazilgan → bekor qilingan.
- `stock_movements` — o'zgarmas jurnal; `stock_balances` — shu jurnalning tranzaksiya ichida yuritiladigan yig'indisi. Istalgan sanaga qoldiq jurnaldan tiklanadi.
- `marking_codes`: har bir qadoq kodi (kalit: GTIN + seriya raqami), holati, joyi, qolgan birliklar (ochilgan qadoq uchun).
- `sales` + `sale_lines`, `shifts`, `cash_operations`, `pos_events` (idempotentlik kaliti).
- `alerts`, `audit_log`, `price_history`.
- `edo_connections` (faqat dorixona foydalanuvchisining Didox seansi, AES-256-GCM; hamkorlik tokeni dorixonada YO'Q), `edo_documents` (Didox holati, `remote_updated`, bizning amal: `action`/`action_by`), `edo_product_links`.
- Didox faqat markaziy server orqali: tugun → `POST /api/node/didox/:op` → markaz hamkorlik tokenini qo'shadi → Didox (IP ga bog'langan). Imzo brauzerda E-IMZO bilan. Markazda `didox_settings`, `didox_usage`. Batafsil: `docs/DIDOX.md`.

Miqdorlar baza birlikda: qadoq = `pack_size` ta birlik. 1 qadoq va 3 tabletka = 13 birlik (pack_size = 10). Kasr son hech qayerda yo'q.

## Ko'p tashkilot (multi-tenant) va xavfsizlik

- Har bir so'rov `db.tenant(orgId, fn)` ichida: tranzaksiya ochiladi, `SET LOCAL ROLE pos_app`, `app.org_id` o'rnatiladi. Barcha jadvalda `org_id = app_org()` siyosati.
- `pos_app` roli jurnallarni (`stock_movements`, `audit_log`, `price_history`, `pos_events`) o'zgartira yoki o'chira olmaydi; cheklarni o'chira olmaydi.
- Foydalanuvchi: HS256 token + serverdagi sessiya (`packages/db/src/sessions.ts`); har so'rovda sessiya, foydalanuvchi faolligi va roli bazadan o'qiladi.
  Harakatsizlik: panel 30, operator 15 daqiqa; umumiy 8 soat. 5 ta xato urinishdan keyin 15 daqiqa blok, kirish va ulash yo'llarida IP bo'yicha cheklov.
- HTTP himoyasi (`packages/http`): CSP va boshqa sarlavhalar, urinishlar cheklovi, CORS — tugun, markaz va kassa lokal API uchun umumiy.
- Kassa: bir martalik faollashtirish kodi (30 daqiqa) → doimiy token; bazada faqat xeshi. Yangi kod berilsa eski token bekor bo'ladi.
- Parollar: scrypt. Tashqi tokenlar: AES-256-GCM (`SECRETS_KEY`).
- Kassaning lokal API si: faqat 127.0.0.1, `Host` tekshiruvi, `SameSite=Strict` sessiya cookie si — boshqa sayt brauzer orqali kassaga buyruq bera olmaydi.
- Kassa lokal bazasi: jurnal zanjiri, imzoli sozlamalar, ma'lumotnoma muhri, imzoli navbat, shifrlangan token; qurilma kaliti Windows DPAPI da.
  Buzilish → `TAMPERED` (sotuv va kirish yopiq) + tugunda `POS_SECURITY`. Kassada 5 xato paroldan keyin kirish 15 daqiqaga yopiladi.
- HTTPS: tugun (`TLS_CERT_FILE`/`TLS_KEY_FILE`) va markaz; tugun markazga faqat `https://` bilan ulanadi.
- Virtual kassaga qo'yiladigan texnik talablarning har biri qanday bajarilgani: `docs/XAVFSIZLIK.md`.

## Kassa ↔ server sinxroni

**Serverdan kassaga (`GET /pos/sync?cursor=`).** Har bir sinxronlanadigan qatorda `updated_xid` (o'zgartirgan tranzaksiya raqami).
Kursor = "shu raqamdan kichik barcha tranzaksiyalar yakunlangan" chegarasi (`pg_snapshot_xmin`). Oddiy ketma-ketlik raqamidan farqi:
parallel yozuvlar o'tkazib yuborilmaydi; ba'zi qatorlar ikki marta kelishi mumkin, bu zararsiz (upsert). Kursor `epoxa:xid` ko'rinishida:
baza zaxiradan tiklansa epoxa o'zgartiriladi va kassalar to'liq qayta sinxronlanadi.
Kassa faqat o'z savdo joyidagi partiyalar, qoldiq va kodlarni oladi.

**Kassadan serverga (`POST /pos/push`).** Hodisalar: smena ochildi/yopildi, kassa amali, chek. Har birining noyob `id` si bor;
`pos_events` ga `ON CONFLICT DO NOTHING` — takror yuborish xavfsiz. Har bir hodisa alohida tranzaksiyada.
Natija: `accepted` / `duplicate` (navbatdan olinadi), `retry` (keyinroq), `rejected` (server hodisani to'liq holda ogohlantirishga yozib qo'ygan).

**Qoldiq.** Kassa ko'rsatadigan qoldiq = serverdan kelgan qoldiq − serverga hali yetib bormagan o'z sotuvlari. Ikki kassa bitta partiyadan
oflayn sotsa, manfiy qoldiq serverda aniqlanadi va `NEGATIVE_STOCK` ogohlantirishi yaratiladi. Kod ikki marta sotilsa — `MARKING_DOUBLE_SALE`.

## Chekning yo'li (kassa)

1. Savat → `quote()`: partiya tanlash (skanerlangan kod partiyasi, bo'lmasa FEFO), barcha tekshiruvlar, summalar.
2. `checkout()`: kassir, smena, blok yo'qligi va fiskal modul tayyorligi tekshiriladi.
3. Chek `pending` holatida lokal bazaga yoziladi (kodlar band qilinadi, jurnalga yozuv).
4. `FiscalModule.registerReceipt()` — idempotentlik kaliti = chek id si.
   - muvaffaqiyat → `done`, navbatga qo'yiladi; - fiskal xato → `void`, kodlar qaytariladi, sotuv bo'lmagan hisoblanadi;
   - dastur shu orada to'xtab qolsa → keyingi ishga tushishda `recoverPending()` o'sha kalit bilan qayta uradi.
5. Navbat serverga yuboriladi (darhol, bo'lmasa keyingi sinxronda).

## Fiskal chegara

`packages/fiscal` — yagona kirish nuqtasi. Sabablari: protokol hozir yo'q; fiskal ma'lumot yoki yuborish tartibi o'zgarsa operator va
Kiberxavfsizlik markazidan qayta xulosa kerak, shuning uchun bu qism kichik va kam o'zgaradigan bo'lishi shart.
Haqiqiy integratsiya — shu interfeysning yangi amalga oshirilishi; kassaning qolgan kodi o'zgarmaydi.
`sales.fiscal_mode = 'test'` bo'lgan chek hech qayerda fiskal sifatida ko'rsatilmaydi (panelda, hisobotda va chekda alohida belgi).

## Oflayn va bloklash

- Oflayn ish chegarasi: 48 soat (943-son qaror, 2-ilova 6-band); sozlamada kamaytirish mumkin, oshirib bo'lmaydi; 4 soat qolganda ogohlantirish.
- "Oxirgi aloqa" = server bilan oxirgi muvaffaqiyatli sinxron. Fiskal modul o'z navbatini o'zi yuritadi — haqiqiy modul ulangach uning holati ham hisobga olinadi.
- Kompyuter soati orqaga surilsa kassa bloklanadi (chegarani aylanib o'tishga qarshi).
- Kassa vaqti tugundan olinadi: har sinxronda soat farqi saqlanadi, chek vaqti `kompyuter soati + farq` (Toshkent vaqti).
- Fiskal modul nosoz, xotirasi to'lgan yoki cheklarni 48 soatdan beri operatorga yubora olmayotgan bo'lsa — blok (`fiscalLock`, modul holatidan).
- Lokal baza yaxlitligi buzilsa (jurnal zanjiri, o'zgartirilgan yoki o'chirilgan chek) kassa bloklanadi.

## Obuna va litsenziya

- Markaziy server har bir tugunga **imzolangan litsenziya** beradi (`packages/domain/src/license.ts`, imzo: `domain/node.ts`, Ed25519):
  tashkilot, tarif, modullar, kassa/filial chegarasi, to'langan muddat, imtiyozli va cheklangan davr kunlari.
- Tugun litsenziyani ochiq kalit bilan tekshiradi va muddatni **o'zi** hisoblaydi — internet shart emas.
  Soatni orqaga surish yordam bermaydi: hisob tugun ko'rgan eng katta vaqtdan yuritiladi.
- Bosqichlar: `active` → `grace` (hammasi ishlaydi) → `restricted` (EHF, hisobotlar, yangi kirim yopiq; sotuv ishlaydi) → `suspended`
  (sotuv va o'zgartirishlar yopiq). **Ko'rish va eksport hech qachon yopilmaydi.** Kassadan kelgan chek har doim qabul qilinadi.
- Nazorat joylari: tugunda `http.ts` dagi `preHandler` (yo'l bo'yicha), `documents.ts` (kirim), `admin.ts` (kassa/filial soni);
  kassada `engine.lockReason()` — tugun bergan `salesBlockedAt` vaqti kelganda kassa aloqasiz ham sotuvni to'xtatadi.
- Litsenziya har "yurak urishi"da (60 soniya) yangilanadi: to'lov qayd qilinsa yoki obuna to'xtatilsa, tugun buni keyingi aloqada biladi.
- Markaz bilan `offlineLimitDays` (standart 30) kundan ortiq aloqa bo'lmasa, to'langan bo'lsa ham cheklangan rejim.
- Rejimlar (`LICENSE_MODE`): `enforce` (ishchi), `auto` (faqat ulangan bo'lsa — namoyish), `off` (testlar).

## Kuzatuv va ma'lumot nusxasi

- **Holat (telemetriya):** tugun har siklda yig'ma ko'rsatkichlarni yuboradi — versiya, kassalar va ularning oxirgi aloqasi,
  bugungi savdo, ochiq/kritik ogohlantirishlar, muddati o'tgan va manfiy qoldiqlar, tugundagi obuna bosqichi. Markazda oxirgi holat
  `nodes.telemetry` da, 30 kunlik tarix `telemetry_log` da.
- **Nusxa:** tugun o'zgargan qatorlarni (`updated_xid` bo'yicha, kalitli kursor) `POST /node/replicate` ga yuboradi; markazda
  `replica_rows (node_id, table_name, pk) → jsonb`. Hujjat va chek qatorlari ota yozuv ichida ketadi. Parol xeshlari va tokenlar yuborilmaydi.
- **Maxfiylik:** operator dorixona ma'lumotini faqat sabab ko'rsatib ko'radi; har bir ko'rish `hub_audit` ga yoziladi.
- Nusxa hozir faqat ko'rish va zaxira uchun: undan tugunni avtomatik tiklash vositasi hali yo'q.
