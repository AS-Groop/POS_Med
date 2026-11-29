# Dorilar ma'lumotnomasi (umumiy baza)

Oxirgi yangilanish: 2026-11-29. Aziz so'rovi: Milliy katalog va Davlat reyestrini xatosiz birlashtirib, dasturga (kassa va ombor) yuklash.

## Bu nima

`drug_catalog` — tugun bazasidagi **umumiy, faqat o'qiladigan** jadval: har bir MXIK (Milliy katalogdagi farm mahsulot) uchun bitta qator,
jami **42 796** ta. U tovar kartochkasini (`products`) ALMASHTIRMAYDI. Vazifasi — kartochkani tez va xatosiz to'ldirish:

- **Qidiruvda o'zi chiqadi (Aziz qarori, 2026-11-29):** «Tovarlar» sahifasida qidiruvga nom/MNN/shtrix-kod yozilsa yoki qadoqdagi markirovka kodi skanerlansa (undagi GTIN olinadi, `gtinFromScan`, `packages/domain/src/gs1.ts`), dorixona kartochkalari
  ostida «Dorilar ma'lumotnomasidan» bo'limi chiqadi (kartochkasi yo'q dorilar, «Kartochka yaratish» tugmasi bilan). Kassada qidiruv natijalari
  ostida «Dorilar ma'lumotnomasida bor · dorixonada kirim qilinmagan» bo'limi chiqadi (bosilmaydi, sotilmaydi). Qidiruv lotin/kirill farqsiz:
  «plaviks» ham «Плавикс» ni topadi (`normalizeSearch`, `packages/domain/src/search.ts`).
- **Ombor (boshqaruv paneli):** «Tovarlar → Ma'lumotnomadan qo'shish» va kirim hujjatidagi «Ma'lumotnomadan qo'shish» tugmasi.
  Nom, MNN, ishlab chiqaruvchi, MXIK yoki shtrix-kod (skaner) bo'yicha qidiriladi; tanlangan qator «Yangi tovar» formasini to'ldiradi.
  Foydalanuvchi ko'rib chiqib saqlaydi; kirimda kartochka saqlangach qator hujjatga qo'shiladi.
- **Kassa:** kartochkasi yo'q shtrix-kod skanerlanganda kassir dori nomini ko'radi: «Bu dori ma'lumotnomada bor: … Lekin dorixonada kirim
  qilinmagan…». Bu faqat xabar: kassa faqat kirim qilingan (partiyasi va narxi bor) tovarni sotadi — bu o'zgarmagan.

### Nega 42 796 dori to'g'ridan-to'g'ri `products` ga yozilmadi

1. Kartochkada ma'lumotnomada YO'Q narsalar bor: QQS stavkasi, markirovka belgisi, saqlash sharoiti, predmet-miqdoriy hisob, qadoq kodi,
   referent narx. Ularni taxmin bilan to'ldirish — xato chek va xato hisobga olib keladi.
2. Qadoqdagi birliklar soni (`pack_size`) harakatdan keyin o'zgarmaydi; katalogdan u faqat 29 104 qatorda ishonchli aniqlanadi.
3. Kassa sinxroni sahifalanmagan; 42 796 ta qoldiqsiz kartochka kassa ro'yxati va qidiruvini keraksiz yozuvlar bilan to'ldiradi.
4. `products` har tashkilotniki (RLS); ma'lumotnoma esa hamma uchun bitta.

Shuning uchun: ma'lumotnoma alohida, kartochka undan bir bosishda yaratiladi va odam tasdiqlaydi.

## Manbalar va tayyorlash

| Manba | Holat sanasi | Mazmun |
|---|---|---|
| Milliy katalog (tasnif.soliq.uz), 030 «Farmatsevtika mahsuloti» guruhi — `classifier.xlsx` | 2026-11-29 | 42 796 MXIK: brend, shakl/doza/qadoq matni, shtrix-kod (19 544 tasida), o'lchov birligi, qadoq, imtiyoz ID |
| Davlat reyestri N30 (uzpharm-control) — `N30-22_10_2026.zip` | 2026-10-22 | 8 181 dori guvohnomasi: savdo nomi, MNN, ATX, doza, ishlab chiqaruvchi, mamlakat, retsept sharti, amal muddati; 29 bekor qilingan |

Ikki manbada umumiy ustun yo'q. Bog'lash kaliti: tasnif.soliq.uz ning `dv-cert-number` qidiruvi (guvohnoma raqami → MXIK), **har bir juftlik
savdo nomi bilan tasdiqlanadi** (qidiruvning o'zi boshqa brendlarni ham qaytaradi). Qoidalar:

- `aniq` — nom transliteratsiyadan keyin teng yoki biri ikkinchisini to'liq o'z ichiga oladi; yoki faqat harf shakli (lotin/kirill «egizak»
  harflar: С/C, В/B, Н/H) va ®/™ belgisi bilan farq qiladi. Faqat shular bazaga kiradi.
- `oxshash` (≥85% o'xshash, teng emas) va `mos_emas` — **bazaga kirmaydi**, alohida fayllarda saqlanadi (yo'qotilmagan).
- Ishlab chiqaruvchi katalog va reyestrda farq qilsa, qator `regCheck = 'maker'` bilan belgilanadi (panelda eslatma chiqadi).
- Taxminiy (kalitsiz, faqat nom bo'yicha) moslashtirish qilinmaydi.

Natija (v2): reyestr bilan bog'langan MXIK — **16 527** (shundan 349 tasida ishlab chiqaruvchi yozuvi farqli), bog'lanmagan — 26 269.
Bog'lanmaganlar ham ma'lumotnomada bor, lekin faqat katalog ma'lumoti bilan (panelda «Reyestrsiz» belgisi).

To'liq hisobot, oraliq fayllar va tekshirish ro'yxatlari loyiha umumiy papkasida (repoda emas — hajmi katta):
`dorilar-bazasi/v2-2026-11-29/` (`HISOBOT.md`, `dorilar_bazasi.csv/.xlsx`, `tekshirish_kerak_oxshash_nomlar.csv`, `rad_etilgan_boglanishlar.csv`,
`reestr_guvohnomalar_holati.csv`, `dastur_uchun_malumotnoma.csv`).

## Dasturga olingan ustunlar (faqat kerakli)

Fayl: `apps/server/reference/drug-catalog.jsonl.gz` (1,7 MB, har qatorda bitta JSON) + `drug-catalog.meta.json` (versiya, qatorlar soni).

| Fayl kaliti → jadval ustuni | Manba | To'ldirilgan | Izoh |
|---|---|---|---|
| `mxik` → `mxik_code` | katalog | 42 796 | 17 raqam, asosiy kalit |
| `name` → `name` | katalog brendi | 42 796 | savdo nomi (kod va qavsdagi kompaniyasiz) |
| `maker` → `maker` | katalog brendi qavsi | 42 059 | |
| `form` → `form` | katalog `atribut` | 42 796 | shakl, doza, qadoq tavsifi — MXIK darajasida aniq |
| `inn`, `atc` | katalog subpozitsiyasi | 42 792 / 38 116 | o'zbek kirillida |
| `gtin` | katalog shtrix-kodi | 19 380 | 14 xonaga to'ldirilgan; **nazorat raqami xato 164 ta kod olinmadi** |
| `unit` → `unit_name` | katalog o'lchov birligi | 41 931 | lotinga o'girilgan (tabletka, ampula…) — TAKLIF |
| `pack` → `pack_size` | katalog qadoq yozuvi | 29 104 | faqat qat'iy andoza (`қадоқ * N блистер * M дона`) va `№N` bilan mos kelsa — TAKLIF |
| `packText`, `benefit` | katalog | 31 121 / 36 696 | asl qadoq matni; soliq imtiyozi ID |
| `reg`, `regCheck` | reyestr | 16 527 | guvohnoma raqami; `ok` / `maker` |
| `regName`, `regInn`, `regAtc`, `regDosage`, `regMaker`, `regCountry` | reyestr | — | «Отсутствует утверждённое МНН» yozuvi bo'sh deb olinadi |
| `rx` | reyestr | 16 498 | `rx` 12 565, `otc` 3 933; «ikkalasi»/«qo'llanilmaydi» — bo'sh (qo'lda belgilanadi) |
| `regUntil` → `reg_valid_until` | reyestr | 16 525 | guvohnoma amal muddati |
| `annulled` | reyestr «bekor qilinganlar» | 33 | panelda qizil belgi va eslatma |

Olinmagan (dasturga kerak emas): katalog guruh/pozitsiya matnlari, reyestr farm guruhi, substansiya, berilgan sana va h.k.

## Kodda qayerda

| Narsa | Joy |
|---|---|
| Jadval | `apps/server/migrations/005_drug_catalog.sql` (org_id yo'q; `pos_app` faqat `select`) |
| Yuklash | `apps/server/src/drug-catalog.ts` → `loadDrugCatalog(db)`; `demo.ts`, `node-main.ts`, `main.ts` ishga tushishda chaqiradi |
| Qidiruv API | `GET /drug-catalog?q=&limit=`, `GET /drug-catalog/status` (`catalog.read`); kassa uchun `GET /pos/drug-catalog?gtin=` va `GET /pos/drug-catalog/search?q=` (faqat kartochkasi yo'qlar) — `modules/catalog.ts`, `modules/pos.ts`; umumiy so'rov `searchDrugCatalog()` (`drug-catalog.ts`) |
| Kartochka qoralamasi va eslatmalar | `packages/domain/src/drugcatalog.ts` (`productDraftFromCatalog`, `catalogItemWarnings`) |
| Panel | `apps/web/src/pages/Catalog.tsx` (`DrugCatalogDialog`, `productFromCatalog`), `Documents.tsx` (kirim) |
| Kassa | `apps/pos/src/core/engine.ts` → `scanWithHint()` va `referenceSearch()` (1,5 s kutadi; javobsiz oddiy xabar / bo'sh ro'yxat); lokal API `/api/reference?q=`; ekran `ui/App.tsx` |
| Testlar | `packages/domain/test/drugcatalog.test.ts`, `apps/server/test/drug-catalog.test.ts` (haqiqiy fayl bilan), `apps/pos/test/pos.test.ts` |

Yuklash qoidalari: bazadagi belgi `app_meta.drug_catalog_version` = fayl versiyasi + qidiruv ustuni formati (`+s2`; `SEARCH_FORMAT`,
qidiruv qoidasi o'zgarsa oshiriladi). Belgi bir xil bo'lsa hech narsa qilinmaydi; farq qilsa jadval **bitta
tranzaksiyada** to'liq almashtiriladi (PGlite da ~2 soniya). Fayl avval tekshiriladi (qatorlar soni, MXIK formati va takrori, GTIN nazorat
raqami); buzilgan fayl rad etiladi va eski ma'lumotnoma qoladi. Tovar kartochkalari, qoldiq va hujjatlarga tegilmaydi.

## Yangilash (yangi katalog yoki reyestr kelganda)

Skriptlar: `scripts/dorilar-malumotnomasi/` (`norm.py`, `build_v2.py`, `app_export.py`; Python 3 + pandas, openpyxl, xlrd).

1. Manbalarni oling: tasnif.soliq.uz dan 030 guruhi (`classifier.xlsx`) va reyestr Excel nusxasi. Ikkala sayt bulutdan ochilmaydi —
   Azizning kompyuteridagi brauzer orqali olinadi.
2. Kalitni qayta yig'ing: har bir guvohnoma raqami uchun `https://tasnif.soliq.uz/api/cls-api/mxik/search/dv-cert-number?dvCertNumber=…`
   → `cert2mxik.json` (~5 daqiqa, brauzerda).
3. `cls.pkl` (classifier, 3-qatordan, `dtype=str`) va `reg.pkl` (guvohnomalar, `dtype=str`) ni tayyorlang, so'ng
   `python3 build_v2.py <chiqish>` (ichki tekshiruvlar: 42 796 qator, MXIK takrorlanmaydi, shtrix-kodlar manba bilan bir xil).
4. `python3 app_export.py <chiqish> <chiqish>` → `drug-catalog.jsonl.gz` va `.meta.json` ni `apps/server/reference/` ga ko'chiring.
5. `pnpm check` (server testi fayldagi qatorlar sonini 42 796 deb kutadi — son o'zgarsa testni ham yangilang), tugunni qayta ishga tushiring.

## Cheklovlar va ochiq savollar

- Reyestr nusxasi 2026-10-22 holatida: undan keyin berilgan yoki bekor qilingan guvohnomalar yo'q. Narx (referent/ro'yxatga olingan) bu
  fayllarda yo'q — onlayn reyestr API'sida bor (keyingi bosqich).
- Qadoq kodi (`package_code`, fiskal chek uchun) ma'lumotnomada yo'q: tasnif `/mxik/get/by-mxik` dan MXIK bo'yicha olinadi (keyingi bosqich).
- 23 416 MXIK da ishonchli shtrix-kod yo'q: kirimda qadoqdan skanerlab qo'shiladi yoki Asl Belgisi mahsulot reyestridan (§10.1) to'ldiriladi.
- Tibbiy buyumlar (reyestrda 5 492) va in vitro (1 119) bog'lanmagan — ularda boshqa yondashuv kerak.
- `imtiyoz ID` (102870) saqlangan, lekin QQS stavkasi undan avtomatik chiqarilmaydi — soliq maslahatchisi tasdig'i kerak.
- Ma'lumotnoma kassaga sinxronlanmaydi (kassa tugundan so'raydi): tugun bilan aloqa yo'q paytda kassir oddiy «topilmadi» xabarini ko'radi.
- Bog'lanish MXIK orqali: kartochkada MXIK kodi yo'q yoki boshqacha bo'lsa, bekor qilingan dori tanilmaydi.

## Guvohnomasi bekor qilingan dorilar (33 MXIK) — kassada sotilmaydi

Aziz qarori (2026-11-29). Tovar kartochkasidagi MXIK ma'lumotnomada `annulled` bo'lsa:

- **Kassa:** savatda to'siq — «Davlat reyestrida bu dorining ro'yxatdan o'tkazish guvohnomasi bekor qilingan: sotib bo'lmaydi» (`REG_ANNULLED`,
  `checkSaleLine`). Ro'yxat `/pos/sync` javobida `annulledMxik` bo'lib har safar to'liq keladi, kassada `reg_annulled` jadvalida saqlanadi —
  oflayn ham ishlaydi. Ma'lumotnoma yangilanib dori ro'yxatdan chiqsa, keyingi sinxronda to'siq olinadi.
- **Sozlama:** `salePolicy.annulledRegPolicy` — `block` (standart), `warn`, `off`; panelda «Sozlamalar → Guvohnomasi bekor qilingan dori».
- **Tugun:** sotuvni rad etmaydi; shunday sotuv kelsa `REG_ANNULLED_SOLD` (critical) ogohlantirishi.
- **Panel:** ma'lumotnoma qidiruvida «Bekor qilingan» belgisi va kartochka formasida eslatma. Kirimni to'xtatmaydi.
- Manba: reyestr N30 dagi «bekor qilinganlar» ro'yxati (2026-10-22). Xato bog'lanish sotuvni to'xtatib qo'ysa — sozlamani `warn` ga o'tkazing
  va `tekshirish` uchun `reestr_bekor_qilingan = ha` qatorlarini bazadan ko'ring.
