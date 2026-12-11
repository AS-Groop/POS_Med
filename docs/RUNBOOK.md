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
- **Distribyutorlarga buyurtma** (namoyish): operator panelida «Distribyutorlar», «Buyurtmalar», «Telegram bot» (namoyish rejimi —
  xabarlar shu yerda, menejer tugmalari shu yerdan bosiladi). Tugun markazga ulangach boshqaruv panelida «Buyurtma (distribyutor)».
  Eski `apps/hub/data` bazasi (buyurtma bo'limidan oldingi) birinchi ishga tushishda o'zi to'ldiriladi: 5 ta distribyutor, prays-listlar,
  «standart»/«tarmoq» tariflarida «Buyurtma» moduli (bir martalik, boshqa ma'lumotga tegmaydi; namunaviy buyurtmalar faqat yangi bazada).
  Ajratilgan muhit: `pnpm exec tsx scripts/sandbox-orders.mts` (tartibi fayl boshida; markaz 3119, tugun 3029, xotirada).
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

6. Maxfiy kalitlar (`jwtSecret`, `secretsKey`) Windowsda `NODE_DATA_DIR/secrets.dpapi` da (DPAPI, tugunni ishga tushirgan Windows
   foydalanuvchisi doirasi). Eski `secrets.json` birinchi ishga tushishda o'zi ko'chiriladi. Tugun boshqa foydalanuvchi nomidan (masalan Windows
   xizmati sifatida) ishga tushirilsa kalit ochilmaydi — oldindan `NODE_KEY_PROTECTION=dpapi-machine` tanlang yoki o'sha foydalanuvchi nomidan
   ko'chiring. Rejimlar: `auto` (standart), `dpapi`, `dpapi-machine`, `file`.
7. **HTTPS** (lokal tarmoq): `TLS_CERT_FILE` va `TLS_KEY_FILE` (PEM). Sertifikatda tugunning LAN manzili bo'lishi kerak (`subjectAltName=IP:...`).
   O'z-o'zidan imzolangan sertifikat namunasi:
   ```
   openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 825 -subj "/CN=posmed-tugun" -addext "subjectAltName=IP:192.168.1.10"
   ```
   Kassa kompyuterida kassa yadrosini `NODE_EXTRA_CA_CERTS=<cert.pem yo'li>` bilan ishga tushiring va faollashtirishda `https://192.168.1.10:3000`
   kiriting; panel brauzerida sertifikatni ishonchli deb o'rnating. Sertifikat berilmasa tugun HTTP da ishlaydi va ogohlantiradi.
8. Markazga ulanish manzili `https://` bo'lishi shart (sinov uchun `HUB_ALLOW_HTTP=1`; `127.0.0.1`/`localhost` har doim ruxsat).
9. Didox (EHF): `pnpm demo:hub` da Didox sozlanmagan bo'lsa NAMOYISH rejimi (soxta hisob-fakturalar, tashqariga so'rov yo'q). Hamkorlik tokeni dorixonada kiritilmaydi — markaziy serverda (operator paneli → «Didox (EHF)»). Dorixona panelida faqat «Didox'ga kirish» (E-IMZO yoki parol). E-IMZO panel shu kompyuterda `http://127.0.0.1:3000` orqali ochilganda ishlaydi; boshqa kompyuterdan LAN manzil orqali imzolash uchun `EIMZO_API_KEYS="domen=kalit;..."` (kalit E-IMZO ishlab chiquvchisidan). `docs/DIDOX.md`.
9. Kompyuter talablari: **BitLocker** yoqilgan (baza fayli shifrlanmagan — `docs/XAVFSIZLIK.md` 3-bo'lim), Windows vaqt sinxroni yoqilgan
   (kassalar vaqtni tugundan oladi), kassirlarning Windows hisobida administrator huquqi yo'q.

Hali yo'q: o'rnatuvchi, Windows xizmati sifatida ishga tushirish, sertifikatni avtomatik yaratish, birinchi sozlash ekrani, avtoyangilanish.

## Markaziy serverni joylashtirish (operator)

`.env`: `DATABASE_URL`, `JWT_SECRET` (≥32 belgi), `SECRETS_KEY` (64 hex — litsenziya imzosining maxfiy kaliti shu bilan shifrlanadi; yo'qotilsa
barcha tugunlarni qayta ulash kerak), `PORT` (3100), `HUB_SETUP_TOKEN` (birinchi sozlash kaliti). Ixtiyoriy: `SESSION_IDLE_MINUTES` (standart va eng ko'pi 15),
`TOKEN_TTL_SECONDS` (eng ko'pi 28800) — faqat kamaytiradi; `CORS_ORIGINS` — odatda bo'sh, faqat aniq `https://` manba (`*` yoki `http://` bo'lsa server ishga tushmaydi).

```
pnpm --filter @pos-med/operator build
pnpm --filter @pos-med/hub start       # migratsiyalar avtomatik; operator paneli shu manzilda
```

Birinchi administrator: `POST /setup` — `HUB_SETUP_TOKEN` berilgan bo'lsa `x-setup-token` sarlavhasi bilan, berilmagan bo'lsa faqat serverning o'zidan
(`curl http://127.0.0.1:3100/setup ...`, proksi orqali emas). Parol kamida 10 belgi, login qatnashmasin.

Teskari proksi **shu kompyuterda** tursin va `X-Forwarded-For`, `X-Forwarded-Proto` ni yuborsin (nginx: `proxy_set_header X-Forwarded-For
$proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto $scheme;`; Caddy o'zi yuboradi). Aks holda hamma mijoz bitta IP bo'lib
ko'rinadi va kirish cheklovi (10/daqiqa, 50/soat) hammaga birga tushadi.

HTTPS shart — tugunlar internet orqali ulanadi va `https://` dan boshqa manzilga ulanmaydi:
yoki `TLS_CERT_FILE` + `TLS_KEY_FILE` (PEM) bering (server o'zi HTTPS), yoki standart `HOST=127.0.0.1` da qoldirib oldiga teskari proksi
(nginx/Caddy, Let's Encrypt) qo'ying. HTTPS siz tashqi manzilda tinglasa server ogohlantiradi. Bazani kunlik zaxiralang:
unda to'lovlar tarixi, litsenziya kaliti va barcha dorixonalar nusxasi bor.

Telegram bot (buyurtmalar, docs/BUYURTMA.md): operator panelida «Telegram bot» → «Sozlash» (BotFather tokeni). Webhook uchun
`HUB_PUBLIC_URL=https://<markaz domeni>` muhit o'zgaruvchisi kerak; bo'lmasa «long-polling» (markaz Telegram'ga o'zi ulanadi).
Markazda dorilar ma'lumotnomasi `apps/server/reference/` dan ishga tushishda yuklanadi (prays qatorlarini bog'lash uchun).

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
4. Birinchi tashkilot: `POST /setup` — server turgan kompyuterning o'zidan. Boshqa joydan yoki keyingi tashkilotlar uchun `SETUP_TOKEN` o'rnating va
   `x-setup-token` sarlavhasini yuboring (berilgan bo'lsa birinchi marta ham talab qilinadi). Panel sessiyasi: `SESSION_IDLE_MINUTES` (eng ko'pi 30),
   `TOKEN_TTL_SECONDS` (eng ko'pi 28800).
5. Server oldiga HTTPS teskari proksi qo'ying; veb-panelni `pnpm --filter @pos-med/web build` → `apps/web/dist` statik fayllar sifatida bering va
   `/api/*` ni serverga yo'naltiring (prefiksni olib tashlab). Sahifani proksi o'zi bersa, xavfsizlik sarlavhalarini (CSP, X-Frame-Options...) ham
   proksida qo'shing — server ularni faqat o'z javobiga qo'yadi (`packages/http/src/headers.ts`).

HOLAT: haqiqiy PostgreSQL da hali sinalmagan (testlar PGlite da). Birinchi ishga tushirishda `pnpm test` dagi oqimlarni qo'lda takrorlab ko'ring.

## Kassa (dorixona kompyuteri)

```
pnpm --filter @pos-med/pos start          # yig'adi va yadroni ishga tushiradi (fiskal: unconfigured — chek urilmaydi)
pnpm --filter @pos-med/pos demo           # sinov rejimi (--fiscal=test)
```

Muhit: `POS_DATA_DIR` (standart `./data`), `POS_PORT` (4310), `POS_FISCAL_MODE` (`unconfigured` | `test`),
`POS_KEY_PROTECTION` (`auto` — Windowsda DPAPI | `dpapi` | `dpapi-machine` | `file`), tugun HTTPS bo'lsa `NODE_EXTRA_CA_CERTS`.
Qurilma kaliti `data/device.key.dpapi` da: kassa yadrosini doim bir xil Windows foydalanuvchisi nomidan ishga tushiring, aks holda kalit
ochilmaydi (kassa ishga tushmaydi, xabar aniq aytadi). `data/` papkasini boshqa kompyuterga ko'chirib bo'lmaydi — u yerda kassa qayta faollashtiriladi.
Hozircha kassa lokal xizmat + brauzer oynasi sifatida ishlaydi (masalan Edge'ning ilova rejimi: `msedge --app=http://127.0.0.1:4310`).
O'rnatuvchi va desktop qobig'i hali yo'q (STATUS.md).

Panelga kirib bo'lmasa: xabar ataylab umumiy («Login yoki parol noto'g'ri yoki hisob vaqtincha bloklangan»). 5 ta xatodan keyin hisob 15 daqiqaga
yopiladi — egasi buni audit jurnalida `login_locked` yozuvidan ko'radi; kutiladi yoki 15 daqiqadan keyin qayta uriniladi. «Juda ko'p urinish» (429) —
shu IP dan urinishlar ko'p; xabardagi daqiqa kutiladi.

Kassa bloklansa:
- **Oflayn chegara** — internetni tiklang; sinxron muvaffaqiyatli bo'lgach blok o'zi ochiladi.
- **Soat orqaga surilgan** — kompyuter vaqtini to'g'rilang va sinxronlang.
- **Yaxlitlik buzilgan** (`TAMPERED`: jurnal, imzoli sozlama, narx/kassir ma'lumotnomasi yoki navbat tashqaridan o'zgartirilgan) — blok o'zi
  ochilmaydi, kassir ham kira olmaydi. Bloklangan kassa imzosi to'g'ri navbatdagi cheklarni tugunga yuborishda davom etadi: «Kassa bloklangan»
  ekranidagi «Tugunga hali yuborilmagan hodisalar» 0 bo'lguncha tarmoqni uzmang. Tugunda `POS_SECURITY` ogohlantirishi va audit yozuvi bor — sababini aniqlang. Keyin `data/`
  papkasidan nusxa olib (tahlil uchun), panelda kassaga yangi faollashtirish kodi bering, kassa yadrosini to'xtatib `data/` ni boshqa nomga
  o'zgartiring va kassani qayta faollashtiring.
- **Kassa tugunda bekor qilingan** (`REGISTER_REVOKED`: kassa o'chirilgan yoki unga yangi faollashtirish kodi berilgan) — shu kompyuterni
  kassa sifatida ishlatish kerak bo'lsa, yuqoridagidek qayta faollashtiring.
- **Kirish yopilgan** (`LOGIN_LOCKED`: ketma-ket 5 ta xato parol) — 15 daqiqa kuting; tugunda `POS_SECURITY` ogohlantirishi paydo bo'ladi.
- **Fiskal modul** (`FISCAL_FAULT`, `FISCAL_MEMORY_FULL`, `FISCAL_OFFLINE_LIMIT`) — modul ulangandan keyin amal qiladi: modulni/internetni
  tekshiring; cheklar operatorga yetib borgach blok o'zi ochiladi.

## Zaxira nusxa va tiklash (ishchi muhit uchun talab — hali sozlanmagan)

- PostgreSQL: kunlik `pg_dump` + WAL arxivi; tiklashni muntazam sinab ko'ring.
- **Tiklashdan keyin** kassalar to'liq qayta sinxronlanishi shart, chunki tranzaksiya raqamlari o'zgaradi:
  ```sql
  UPDATE app_meta SET value = gen_random_uuid()::text WHERE key = 'sync_epoch';
  ```
- Tiklangan nusxadan keyin kassalarda urilgan, lekin serverga yetib bormagan cheklar kassa navbatida qoladi va qayta yuboriladi (idempotent).

## Telefon va planshetda ochish

- **Boshqaruv paneli**: ishchi tugun (`node-main.ts`) lokal tarmoqda tinglaydi — shu tarmoqdagi telefon/planshet brauzerida `http(s)://<tugun IP>:<port>`.
  Namoyish (`pnpm demo:server`) standart holatda faqat `127.0.0.1` da — telefondan ochilmaydi (`HOST=0.0.0.0` bilan ochiladi, faqat ishonchli tarmoqda). Haqiqiy foydalanishda HTTPS shart (docs/XAVFSIZLIK.md).
- **Kassa**: yadro xavfsizlik sababli faqat `127.0.0.1` da tinglaydi va `Host` ni tekshiradi, ya'ni ekran yadro ishlab turgan qurilmaning o'zida ochiladi
  (sensorli monoblok, Windows planshet). Android telefon va planshet uchun alohida ilova bor — yadro uning ichida (`docs/ANDROID.md`). iPhone uchun yo'q.
- E-IMZO telefonda ishlamaydi: Didox'ga telefondan parol bilan kiriladi, imzolash kompyuterda. Kamera bilan skanerlash faqat Android kassa ilovasida; Bluetooth skaner ishlaydi.

## Android kassa

Yig'ish, telefonga o'rnatish va namoyish tuguniga ulash: `docs/ANDROID.md`.

## Telefon va planshet tekshiruvi

`scripts/mobil-tekshiruv.mjs` besh ekranda (360×740, 390×844, 844×390, 768×1024, 1024×768) panelning 82 ta, kassaning 30 ga yaqin ko'rinishini Edge'da ochadi:
toshish, kesilish, yon tomonga suriladigan jadval va kichik nishonni topadi, hammasini suratga oladi. Faqat ajratilgan sinov muhitida (xotirada, 3029 / 4319):

```
pnpm --filter @pos-med/web exec vite build --outDir "$env:TEMP\posmed-sbx-web" --emptyOutDir
pnpm --filter @pos-med/operator exec vite build --outDir "$env:TEMP\posmed-sbx-op" --emptyOutDir
pnpm exec tsx scripts/sandbox-orders.mts                       # 1-terminal: markaz + tugun
# 2-terminal (apps/pos papkasida; oldin `pnpm --filter @pos-med/pos build`):
$env:POS_DATA_DIR="$env:TEMP\posmed-sandbox-mobil"; $env:POS_PORT="4319"; $env:POS_PRINTER="none"; pnpm exec tsx src/core/main.ts --fiscal=test
# 3-terminal:
node scripts/mobil-tekshiruv.mjs <suratlar papkasi> [web|pos] [telefon-360|telefon-390|telefon-yotiq|planshet-tik|planshet-yotiq]
```

- Tugun fayllar ro'yxatini ishga tushishda oladi: panel qayta yig'ilsa tugunni ham qayta ishga tushiring, aks holda sahifa oq bo'lib qoladi.
- Tugun qayta ishga tushsa (xotiradagi baza yangilanadi) `posmed-sandbox-mobil` papkasini o'chiring — kassa qaytadan faollashtiriladi.
- Skript kassada haqiqiy sinov cheki uradi va qoldiqni kamaytiradi — namoyish bazasiga qarshi ishlatmang.

## Tekshiruv

`pnpm check` — typecheck, barcha testlar va yig'ish. Har bir o'zgarishdan keyin va push oldidan.
