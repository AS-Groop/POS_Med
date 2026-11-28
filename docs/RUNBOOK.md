# Ishga tushirish va ekspluatatsiya

## Talablar

- Node.js 22.13 yoki yangiroq (kassa `node:sqlite` dan foydalanadi), pnpm 11.
- Ishchi server uchun PostgreSQL 15+. Namoyish va testlar uchun kerak emas.

## Namoyish (PostgreSQL siz)

To'rtta terminalda (markaziy server ixtiyoriy — usiz ham dorixona tomoni ishlaydi):

```
pnpm install
pnpm demo:hub        # http://127.0.0.1:3100 — markaziy server + operator paneli (siz uchun)
pnpm demo:server     # http://127.0.0.1:3000 — dorixona tuguni + boshqaruv paneli
pnpm demo:pos        # http://127.0.0.1:4310 — kassa (sinov fiskal rejimi)
                     # chek printeri: USB printer o'zi topiladi (POS_PRINTER), skaner — sozlashsiz. Batafsil: docs/QURILMALAR.md
```

- **Operator paneli** (3100): kirish ma'lumotlari `apps/hub/src/seed.ts` dagi `HUB_DEMO` da (administrator, hisob-kitob, qo'llab-quvvatlash).
- **Boshqaruv paneli** (3000): `apps/server/src/seed.ts` dagi `DEMO` (egasi, mudir, kassir, omborchi, buxgalter, kuzatuvchi).
- **Nima ko'rinadi:** dorixonada 52 ta dori, turli muddatli partiyalar, barcha hujjat turlari, 14 kunlik savdo va ogohlantirishlar;
  markazda har xil obuna bosqichidagi 10 ta dorixona. Foydalanish tartibi: `docs/qollanma/`.
- **Tugunni markazga ulash:** `pnpm demo:hub` chiqishidagi 8 belgili ulash kodini boshqaruv panelida «Sozlamalar → Obuna va ulanish» ga
  kiriting (manzil: `http://127.0.0.1:3100`). Shundan keyin operator panelida dorixona «Onlayn» bo'ladi, obuna nazorati yoqiladi.
  Kod muddati o'tsa: operator panelida dorixona → «Ulash kodi».
- **Kassani faollashtirish:** `pnpm demo:server` chiqishidagi kod (30 daqiqa). Muddati o'tsa — boshqaruv panelida
  Sozlamalar → Kassalar → «Faollashtirish kodi», yoki tugunni qayta ishga tushiring.
- Obuna cheklovlarini ko'rish: operator panelida dorixonani oching → «Tahrirlash» → to'langan muddatni o'tmishdagi sanaga qo'ying
  (yoki «Obunani to'xtatish»), so'ng boshqaruv panelida «Hozir sinxronlash».
- Namoyish tovarlari, MXIK va markirovka kodlari o'ylab topilgan. **Skanersiz sinash:** markirovkasiz tovarlar (Tibbiy niqob, Askorbin
  kislotasi, Shprits, Vitamin D3) kodsiz sotiladi. Markirovkali dorini sotish uchun boshqaruv panelida Kirim → o'tkazilgan hujjat →
  qatordagi «Kodlar» tugmasini bosing, ro'yxat OXIRIDAGI kodlardan birini nusxalab (ular hali sotilmagan), kassaning qidiruv maydoniga
  joylang va Enter bosing. Kodni qo'lda terishda ajratuvchi belgi o'rniga `<GS>` yozish mumkin.
- Ma'lumotlar: `apps/hub/data/`, `apps/server/data/`, `apps/pos/data/` — uchalasi git'ga tushmaydi.
  Noldan boshlash uchun shu papkalarni o'chiring (kassa bazasi bilan birga faollashtirish, tugun bazasi bilan birga ulanish ham o'chadi).
- Qo'llanmalarni PDF qilish: `node scripts/qollanma-pdf.mjs` → `docs/qollanma/pdf/` (git'ga kiritilmaydi, istalgan payt qayta yaratiladi).
- Ishlab chiqishda interfeyslarni alohida (issiq qayta yuklash bilan) ochish: `pnpm dev:web` (5173), `pnpm dev:operator` (5175), `pnpm dev:pos` (5174).

## Dorixona tugunini o'rnatish (qoralama)

```
pnpm --filter @pos-med/web build
pnpm --filter @pos-med/server node     # NODE_DATA_DIR, PORT (3000), HOST (0.0.0.0), DATABASE_URL (ixtiyoriy), LICENSE_MODE (enforce)
```

1. Tugun dorixonadagi doim yoniq turadigan kompyuterda ishlaydi. Panel: `http://<tugun-manzili>:3000`. Kassalar faollashtirishda shu manzilni kiritadi.
2. Brauzerda birinchi marta: `POST /setup` (hozircha ekran yo'q — so'rov qo'lda yoki skript bilan), keyin kirish.
3. `enforce` rejimida ulanmagan tugun faqat ko'rish rejimida: «Sozlamalar → Obuna va ulanish» da markaz manzili va ulash kodini kiriting.
   Tugundagi tashkilot STIR i markazdagi dorixona STIR i bilan bir xil bo'lishi shart.
4. Baza: `DATABASE_URL` berilsa PostgreSQL (tavsiya), berilmasa o'rnatilgan PGlite (`NODE_DATA_DIR/pglite`).
5. Zaxira: `NODE_DATA_DIR` ni muntazam nusxalang. Markazdagi nusxa hozircha faqat ko'rish uchun (avtomatik tiklash yo'q).

Hali yo'q: o'rnatuvchi, Windows xizmati sifatida ishga tushirish, HTTPS, birinchi sozlash ekrani, avtoyangilanish.

## Markaziy serverni joylashtirish (operator)

`.env`: `DATABASE_URL`, `JWT_SECRET` (≥32 belgi), `SECRETS_KEY` (64 hex — litsenziya imzosining maxfiy kaliti shu bilan shifrlanadi; yo'qotilsa
barcha tugunlarni qayta ulash kerak), `PORT` (3100), `CORS_ORIGINS`.

```
pnpm --filter @pos-med/operator build
pnpm --filter @pos-med/hub start       # migratsiyalar avtomatik; operator paneli shu manzilda
```

Birinchi administrator: `POST /setup`. Server oldiga HTTPS qo'ying — tugunlar internet orqali ulanadi. Bazani kunlik zaxiralang:
unda to'lovlar tarixi, litsenziya kaliti va barcha dorixonalar nusxasi bor.

## Tugunni PostgreSQL bilan ishga tushirish (ilgari "ishchi server")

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
