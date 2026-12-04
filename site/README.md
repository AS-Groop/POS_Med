# Tanishtiruv sayti — POS Med + M Med

Ommaga mo'ljallangan bir sahifali tanishtiruv (marketing) sayti. O'zbek tilida (lotin). Yaratilgan: 2026-12-04 (Aziz so'rovi).
**Holat: qoralama** — kompaniya ma'lumotlari va narxlar hali kiritilmagan, hech qayerga joylashtirilmagan.

## Fayllar

```
site/index.html     butun sahifa (matn shu yerda)
site/styles.css     ko'rinish; ranglar dastur dizayn tizimidan (packages/ui/src/base.css, docs/DESIGN.md)
site/script.js      mobil menyu, M Med suratlarini almashtirish, paydo bo'lish effekti (kutubxonasiz)
site/img/           ekran suratlari va favicon
site/tools/capture.mjs   M Med suratlarini qayta oladi (pnpm demo:server ishlab turganda; faqat o'qiydi)
site/tools/preview.mjs   saytni kompyuter va telefon kengligida suratga oladi (tekshirish uchun)
```

Yig'ish bosqichi yo'q, bog'liqlik yo'q: `index.html` ni brauzerda ochish kifoya. pnpm ish maydoniga kirmaydi (`package.json` yo'q),
shuning uchun `pnpm check` ga ta'sir qilmaydi. Joylashtirish uchun `site/` ichidagi `index.html`, `styles.css`, `script.js`, `img/`
har qanday statik xostingga ko'chiriladi (`tools/` va `README.md` kerak emas).

## Nomlar (Aziz qarori, 2026-12-03)

Kassa — **POS Med**, boshqaruv paneli — **M Med** (aynan shu yozilishda). Panel kodida brend hali «POS Med»; `capture.mjs` suratga
olish paytida uni brauzerda «M Med» ga almashtiradi (kod o'zgarmaydi).

## To'ldirilishi kerak bo'lgan joylar (Azizdan kutilmoqda)

Sahifada sariq punktir bilan belgilangan (`<span class="ph">…</span>`); `index.html` da `class="ph"` bo'yicha qidiring:

| Joy | Nima kerak |
|---|---|
| «Narxlar» | tarif nomlari va oylik narxlar (yoki «narx kelishuv asosida») |
| «Biz haqimizda» | kompaniya haqida 2–3 jumla |
| «Aloqa» | telefon, Telegram, e-pochta, manzil |
| Pastki qism | kompaniyaning rasmiy nomi |

Hammasi to'ldirilgach: `index.html` boshidagi `<div class="draft-note">` blokini o'chiring.

## Mazmun qoidalari (o'zgartirganda amal qiling)

- **Tayyor bo'lmagan narsa tayyor deb yozilmaydi.** Manba — `docs/STATUS.md`. «Holat» bo'limi (Tayyor / Sinovda / Navbatda) shu fayl
  bilan mos bo'lishi kerak: STATUS.md da biror narsa holati o'zgarsa (masalan fiskal modul ulansa, reyestrga kiritilsa, Asl Belgisi
  to'liq sinalsa), saytdagi shu bo'lim, «Uch talab» kartalaridagi belgilar va «Savollar» dagi javoblarni ham yangilang.
- Hozir saytda ochiq aytilgan: fiskal modul ulanmagan, dastur davlat reyestriga kiritilmagan, tizim haqiqiy savdoda ishlatilmaydi.
  Bu jumlalar fiskal integratsiya tugamaguncha olib tashlanmaydi (CLAUDE.md 2-qoida ruhida).
- Mijozlar soni, sertifikat, litsenziya, hamkorlar, mijoz fikrlari kabi faktlar faqat Aziz bergan haqiqiy ma'lumot bilan qo'shiladi.
- Raqamlar manbasi: 42 796 MXIK — `docs/DORILAR-MALUMOTNOMASI.md`; 48 soat — `MAX_OFFLINE_HOURS` (VM 943); 6 rol —
  `packages/domain/src/roles.ts`; 58/80 mm — `docs/QURILMALAR.md` (haqiqiy printerda faqat 58 mm sinalgan).
- Ekran suratlari namoyish ma'lumotlari bilan olingan (pastki qismda yozilgan); suratlardagi «SINOV REJIMI» qatori kesilmaydi.
- Operator paneli va markaziy server ichki vosita — saytda ko'rsatilmaydi (faqat «Markaz» degan umumiy tushuntirish).
- Tashqi shrift, CDN, kuzatuv skripti yo'q. Matndagi tutuq belgilari tipografik: oʻ, gʻ (U+02BB) va ʼ (U+02BC).
- `https://auditapteka.uz/` faqat bo'limlar tarkibi uchun namuna bo'lgan; matn, dizayn va brend o'zimizniki.

## O'xshash saytlar tahlili (2026-12-04, Aziz so'rovi)

Ko'rilgan: auditapteka.uz (dorixona dasturi, UZ), billz.io (chakana savdo kassasi, UZ), pioneerrx.com va primerx.io (dorixona
dasturlari, AQSh), fom.uz (dorixonalar uchun prays-list platformasi, UZ). squareup.com dan faqat sarlavha o'qildi; efarma.ru va
poster ochilmadi. Sahifalar matn sifatida o'qilgan — rang va rasmlar ko'rilmagan, xulosalar tuzilish va ishontirish usullari haqida.

| Kuzatuv | Kimda | Bizda |
|---|---|---|
| Bosh qismda aniq va'da + ikki tugma (namoyish / ko'rish) | hammasida | bor |
| Bosh qismda mahsulotning haqiqiy ekrani | kamchilikda (ko'pi bezak yoki foto) | bor — ustunligimiz |
| Raqamlar qatori | auditapteka, billz, fom | bor, faqat tekshiriladigan raqamlar (mijozlar soni yo'q) |
| Sahifa bo'ylab takrorlanadigan «namoyish» chaqirig'i | pioneerrx, primerx, billz | qo'shildi: mahsulotlardan keyingi oraliq blok |
| Ulanishlar (integratsiyalar) ro'yxati | primerx, auditapteka | qo'shildi: «Ulanishlar va jihozlar», har birida haqiqiy holat belgisi |
| Boshlang'ich holatga qarab ikki yo'l (daftardan / boshqa dasturdan) | billz | qo'shildi: «Qayerdan boshlaysiz?» |
| Taqqoslash jadvali | auditapteka | bor (daftar/Excel bilan, raqobatchilar bilan emas) |
| Savol-javob, joriy etish bosqichlari | auditapteka, primerx | bor |
| Mijoz fikrlari, logotiplar, matbuot, sertifikatlar, mukofotlar | deyarli hammasida — eng kuchli ishontirish vositasi | **yo'q** — haqiqiy ma'lumot bo'lmaguncha qo'shilmaydi |
| Ochiq narxlar yoki bepul sinov | billz, auditapteka | narxlar Azizdan kutilmoqda |
| Video | billz, auditapteka, pioneerrx | tanishtiruv videosi bor (loyiha fayllarida), saytga qo'yilmagan — xosting hal bo'lgach |
| «Tayyor / sinovda / navbatda» ochiq holat bo'limi | hech kimda | bor — bizning farqimiz; ishonch uchun mijoz fikrlari o'rnini qisman bosadi |

Keyin qo'shishga arziydiganlar (ma'lumot paydo bo'lgach): birinchi sinov dorixonasi fikri, video, narx jadvali, hujjatlar (reyestr,
guvohnoma) bo'limi.

## Suratlarni yangilash

```
pnpm demo:server                 # 3000-port, namoyish ma'lumotlari
node site/tools/capture.mjs      # site/img/mmed-*.jpg (4 ta)
node site/tools/preview.mjs      # site/.preview/ ga tekshiruv suratlari (git'da yo'q)
```

`site/img/pos-savat.png` — kassa ekrani (2026-12-03, yangi ko'rinish), loyiha umumiy fayllaridagi `pos-cart.png` nusxasi.
Bu suratlar foydalanuvchi qo'llanmasi (`docs/qollanma/`) suratlaridan alohida — qo'llanmaga tegilmagan.

## Keyingi qadamlar (so'ralsa)

- Ruscha versiya; aloqa shakli (hozir shakl yo'q — server tomoni kerak bo'ladi); tanishtiruv videosini joylash;
  domen va xosting; Open Graph surati.
