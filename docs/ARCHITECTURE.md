# Arxitektura

## Umumiy ko'rinish

```
   Dorixona kompyuteri                                   Bulut (yoki O'zbekistondagi data-markaz)
 ┌──────────────────────────────────────┐              ┌───────────────────────────────────────┐
 │  Kassir ekrani (React)               │              │  Markaziy server (Fastify)            │
 │        │ lokal API, 127.0.0.1:4310   │   HTTPS      │   ├ kirish, rollar, audit              │
 │  Kassa yadrosi (Node)                │◄────────────►│   ├ ma'lumotnomalar, ombor hujjatlari  │
 │   ├ SQLite: tovar, partiya, kodlar,  │  /pos/sync   │   ├ kassa sinxroni va qabul            │
 │   │  cheklar, navbat, jurnal         │  /pos/push   │   └ EHF moduli ── Didox API            │
 │   └ FiscalModule ──► fiskal modul    │              │  PostgreSQL (har jadvalda org_id, RLS) │
 │        (USB-token / virtual; HOZIR   │              └───────────────▲───────────────────────┘
 │         YO'Q — interfeys ortida)     │                              │ HTTPS
 └──────────────────────────────────────┘              ┌───────────────┴───────────────────────┐
                                                       │  Boshqaruv veb-paneli (React)         │
                                                       └───────────────────────────────────────┘
```

Uch qism — bitta platforma: ombor (server) yagona "haqiqat manbai", kassa shu ombordan sotadi.
Qoldiq ikki joyda mustaqil yuritilmaydi: kassa serverdagi qoldiqning nusxasini ko'radi va undan faqat
hali serverga yetib bormagan o'z sotuvlarini ayiradi.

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
- `edo_connections` (tokenlar AES-256-GCM bilan shifrlangan), `edo_documents`, `edo_product_links`.

Miqdorlar baza birlikda: qadoq = `pack_size` ta birlik. 1 qadoq va 3 tabletka = 13 birlik (pack_size = 10). Kasr son hech qayerda yo'q.

## Ko'p tashkilot (multi-tenant) va xavfsizlik

- Har bir so'rov `db.tenant(orgId, fn)` ichida: tranzaksiya ochiladi, `SET LOCAL ROLE pos_app`, `app.org_id` o'rnatiladi. Barcha jadvalda `org_id = app_org()` siyosati.
- `pos_app` roli jurnallarni (`stock_movements`, `audit_log`, `price_history`, `pos_events`) o'zgartira yoki o'chira olmaydi; cheklarni o'chira olmaydi.
- Foydalanuvchi: HS256 token (12 soat), har so'rovda foydalanuvchi faolligi va roli bazadan qayta o'qiladi. 5 ta xato urinishdan keyin 15 daqiqa blok.
- Kassa: bir martalik faollashtirish kodi (30 daqiqa) → doimiy token; bazada faqat xeshi. Yangi kod berilsa eski token bekor bo'ladi.
- Parollar: scrypt. Tashqi tokenlar: AES-256-GCM (`SECRETS_KEY`).
- Kassaning lokal API si: faqat 127.0.0.1, `Host` tekshiruvi, `SameSite=Strict` sessiya cookie si — boshqa sayt brauzer orqali kassaga buyruq bera olmaydi.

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

- Oflayn ish chegarasi sozlanadi, standart 24 soat (operator talabi); 4 soat qolganda ogohlantirish.
- "Oxirgi aloqa" = server bilan oxirgi muvaffaqiyatli sinxron. Fiskal modul o'z navbatini o'zi yuritadi — haqiqiy modul ulangach uning holati ham hisobga olinadi.
- Kompyuter soati orqaga surilsa kassa bloklanadi (chegarani aylanib o'tishga qarshi).
- Lokal baza yaxlitligi buzilsa (jurnal zanjiri, o'zgartirilgan yoki o'chirilgan chek) kassa bloklanadi.
