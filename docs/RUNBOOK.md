# Ishga tushirish va ekspluatatsiya

## Talablar

- Node.js 22.13 yoki yangiroq (kassa `node:sqlite` dan foydalanadi), pnpm 11.
- Ishchi server uchun PostgreSQL 15+. Namoyish va testlar uchun kerak emas.

## Namoyish (PostgreSQL siz)

Uchta terminalda:

```
pnpm install
pnpm demo:server     # http://127.0.0.1:3000 — birinchi ishga tushishda namoyish ma'lumotlari yuklanadi
pnpm dev:web         # http://127.0.0.1:5173 — boshqaruv paneli
pnpm demo:pos        # http://127.0.0.1:4310 — kassa (sinov fiskal rejimi)
```

- Panelga kirish: login va parol `apps/server/src/seed.ts` dagi `DEMO.owner` da (shuningdek `DEMO.cashier`, `DEMO.storekeeper`).
- Kassani faollashtirish: `pnpm demo:server` chiqishidagi 8 belgili kod (30 daqiqa amal qiladi). Muddati o'tsa — panelda
  Sozlamalar → Kassalar → «Faollashtirish kodi», yoki serverni qayta ishga tushiring.
- Namoyish tovarlari, MXIK va markirovka kodlari o'ylab topilgan. Markirovka kodini skaner o'rniga klaviaturadan kiritish mumkin:
  `<GS>` yozuvi ajratuvchi belgi sifatida qabul qilinadi. Kod namunasi (Panadol, 93-qadoq):
  `01047800010000441728083121DEMO000000093<GS>91EE06<GS>92bmFtb3lpc2g=`
- Ma'lumotlar: `apps/server/data/` (PGlite, namoyish kalitlari) va `apps/pos/data/` (kassa bazasi, qurilma kaliti). Ikkalasi git'ga tushmaydi.
  Noldan boshlash uchun ikkala papkani o'chiring (kassa bazasi bilan birga faollashtirish ham o'chadi).

## Ishchi server

1. Baza va rollar (superuser sifatida, bir marta):
   ```sql
   CREATE ROLE posmed LOGIN PASSWORD '...';
   CREATE DATABASE posmed OWNER posmed;
   -- migratsiya pos_app rolini yaratadi; ulanish foydalanuvchisi unga o'ta olishi kerak:
   ALTER ROLE posmed CREATEROLE;      -- yoki pos_app ni oldindan yarating va: GRANT pos_app TO posmed;
   ```
   Migratsiyadan keyin: `GRANT pos_app TO posmed;` (rolni `posmed` o'zi yaratgan bo'lsa bu avtomatik).
   Ulanish foydalanuvchisi jadvallar egasi bo'ladi; RLS tashkilot so'rovlarida `SET LOCAL ROLE pos_app` orqali ishlaydi.
2. `.env.example` dan `.env` yarating: `DATABASE_URL`, `JWT_SECRET` (≥32 belgi), `SECRETS_KEY` (64 hex), `CORS_ORIGINS`.
   Muhit o'zgaruvchilarini jarayonga o'zingiz yuklaysiz (server `.env` ni o'zi o'qimaydi), masalan: `node --env-file=.env ...`.
3. `pnpm --filter @pos-med/server start` — migratsiyalar avtomatik qo'llanadi. Faqat migratsiya: `pnpm --filter @pos-med/server migrate`.
4. Birinchi tashkilot: `POST /setup`. Keyingilari uchun `SETUP_TOKEN` o'rnating va `x-setup-token` sarlavhasini yuboring.
5. Server oldiga HTTPS teskari proksi qo'ying; veb-panelni `pnpm --filter @pos-med/web build` → `apps/web/dist` statik fayllar sifatida bering va
   `/api/*` ni serverga yo'naltiring (prefiksni olib tashlab).

HOLAT: haqiqiy PostgreSQL da hali sinalmagan (testlar PGlite da). Birinchi ishga tushirishda `pnpm test` dagi oqimlarni qo'lda takrorlab ko'ring.

## Kassa (dorixona kompyuteri)

```
pnpm --filter @pos-med/pos start          # yig'adi va yadroni ishga tushiradi (fiskal: unconfigured — chek urilmaydi)
pnpm --filter @pos-med/pos demo           # sinov rejimi (--fiscal=test)
```

Muhit: `POS_DATA_DIR` (standart `./data`), `POS_PORT` (4310), `POS_FISCAL_MODE` (`unconfigured` | `test`).
Hozircha kassa lokal xizmat + brauzer oynasi sifatida ishlaydi (masalan Edge'ning ilova rejimi: `msedge --app=http://127.0.0.1:4310`).
O'rnatuvchi va desktop qobig'i hali yo'q (STATUS.md).

Kassa bloklansa:
- **Oflayn chegara** — internetni tiklang; sinxron muvaffaqiyatli bo'lgach blok o'zi ochiladi.
- **Soat orqaga surilgan** — kompyuter vaqtini to'g'rilang va sinxronlang.
- **Yaxlitlik buzilgan** — blok o'zi ochilmaydi. Navbatdagi yuborilmagan cheklarni saqlab qolish uchun `data/` papkasidan nusxa oling, sababini aniqlang,
  keyin kassani qayta faollashtiring. (Tiklash tartibi hali avtomatlashtirilmagan.)

## Zaxira nusxa va tiklash (ishchi muhit uchun talab — hali sozlanmagan)

- PostgreSQL: kunlik `pg_dump` + WAL arxivi; tiklashni muntazam sinab ko'ring.
- **Tiklashdan keyin** kassalar to'liq qayta sinxronlanishi shart, chunki tranzaksiya raqamlari o'zgaradi:
  ```sql
  UPDATE app_meta SET value = gen_random_uuid()::text WHERE key = 'sync_epoch';
  ```
- Tiklangan nusxadan keyin kassalarda urilgan, lekin serverga yetib bormagan cheklar kassa navbatida qoladi va qayta yuboriladi (idempotent).

## Tekshiruv

`pnpm check` — typecheck, barcha testlar va yig'ish. Har bir o'zgarishdan keyin va push oldidan.
