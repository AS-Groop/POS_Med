# POS Med — dizayn tizimi

Kassa, boshqaruv paneli va operator paneli uchun yagona ko'rinish qoidalari. Manba — `packages/ui/src/base.css` (tokenlar va umumiy
komponentlar); ilovaga xos qismlar `apps/pos/src/ui/pos.css`, `apps/web/src/web.css`, `apps/operator/src/operator.css` da.
Oxirgi qayta ko'rib chiqish: 2026-12-03 (faqat ko'rinish — biznes mantiq, API, chek formati o'zgarmagan).

## 1. Tamoyillar

- **Ish quroli, reklama emas.** Kassir kuniga yuzlab chek uradi, omborchi jadval bilan ishlaydi. Tez o'qilishi, bir xilligi va
  kutilgan joyda turishi bezakdan ustun. Rang — ma'no uchun (holat, asosiy amal), bezak uchun emas.
- **Bitta asosiy rang.** Yashil-moviy (`--accent`) faqat asosiy amal, havola va tanlangan holat uchun. Sahifada bitta asosiy tugma.
- **Holat ranglari faqat holat uchun**: qizil — to'siq/xato, sariq — ogohlantirish, yashil — muvaffaqiyat, ko'k — ma'lumot.
- **Neytral ranglar asosiy rangga moyil** (sof kulrang emas) — shuning uchun fon, hoshiya va matn yashil bilan mutanosib ko'rinadi.
- **Internetsiz ishlaydi**: tashqi shrift, CDN, rasm yuklanmaydi. Shrift — tizimniki (Segoe UI).
- **Qonun talab qilgan belgilar pasaytirilmaydi**: «SINOV REJIMI / FISKAL CHEK EMAS» qatori, «NAMOYISH» belgilari, blok qatorlari
  doim yorqin va to'liq ko'rinadi (CLAUDE.md 2-, 14-, 16-qoidalar).

## 2. Ranglar (tokenlar)

Rangni kodga to'g'ridan-to'g'ri yozmang (`#fff`, `#14323a`...) — token ishlating.

| Token | Qiymat | Qayerda |
|---|---|---|
| `--bg` | `#f1f5f4` | sahifa foni |
| `--surface` | `#ffffff` | karta, oyna, maydon |
| `--surface-2` | `#f6f9f8` | jadval sarlavhasi, oyna pasti, o'chirilgan maydon |
| `--surface-3` | `#eaf0ef` | ro'yxat sarlavhasi, neytral nishon, bosilgan tugma |
| `--border` / `--border-strong` | `#dae3e1` / `#bfcccb` | ajratuvchi chiziq / maydon va tugma hoshiyasi |
| `--text` | `#13231f` | asosiy matn |
| `--muted` | `#556866` | ikkinchi darajali matn (oq fonda kontrast ≈ 6:1) |
| `--faint` | `#7d8d8b` | placeholder, o'chirilgan tugma matni (asosiy matn uchun ISHLATILMAYDI) |
| `--accent` / `-hover` / `-active` | `#0b7a6b` / `#08665a` / `#065247` | asosiy tugma, havola, fokus |
| `--accent-soft` / `--accent-line` | `#e1f2ee` / `#a9d6cd` | tanlangan holat foni / uning hoshiyasi |
| `--ink` / `--ink-2` | `#12302f` / `#1b403e` | yon menyu, kassaning yuqori qatori / tanlangan band |
| `--on-ink` / `--on-ink-muted` / `--accent-on-ink` | `#e6f0ee` / `#a5bcb9` / `#6fdcc8` | to'q fondagi matn / xira matn / belgi |
| `--danger` (+`-soft`, `-line`) | `#b3261e` | xato, to'siq, o'chirish |
| `--warn` (+`-soft`, `-line`) | `#855600` | ogohlantirish |
| `--ok` (+`-soft`, `-line`) | `#1b6e3a` | muvaffaqiyat, «Faol» |
| `--info` (+`-soft`, `-line`) | `#1d4f91` | ma'lumot, «Markirovka» |

Rangli fon ustidagi kichik matn uchun `--accent` emas, `--accent-hover` ishlatiladi (kontrast yuqoriroq).

**Operator paneli** faqat `--ink`, `--ink-2`, `--on-ink*` ni almashtiradi (to'q ko'k-kulrang `#17293a`) — Aziz dorixona paneli bilan
operator panelini yonma-yon ochganda adashmasligi uchun. Asosiy rang va boshqa hamma narsa bir xil.

**Grafik ranglari** (`--viz-1…5`, `--st-*`, `apps/web/src/web.css`) — rang ko'rlikda ham farqlanadigan tekshirilgan tartib;
tartibini o'zgartirmang.

## 3. Tipografiya

- Shrift: `'Segoe UI', system-ui, …`; asos 15px, qator balandligi 1.4.
- `h1` 23px, `h2` 17px, `h3` 15px (vazn 650). Yordamchi matn `.small` 13px. Jadval sarlavhasi 12px, bosh harflar, `letter-spacing 0.04em`.
- Raqamlar (pul, miqdor) — `.num`: `tabular-nums`, o'ngga tekislangan. Kod va chek — `.mono` / `pre.receipt`.
- Kassada o'qilishi muhim joylar yirik: jami summa 38px, savat qatori 16–17px, qidiruv maydoni 18px.

## 4. O'lchamlar

- Burchak: `--radius-sm` 7px (tugma, maydon), `--radius` 10px (karta, menyu), `--radius-lg` 14px (oyna, kirish kartasi, kassadagi jami bloki).
- Balandlik: tugma/maydon 36px; `.sm` 28px; `.lg` 52px (kassadagi «To'lov» 58px, yon tugmalar 42px — sensorli ekran uchun).
- Soya: karta soyasiz, faqat hoshiya. Soya faqat suzuvchi narsaga: menyu, oyna (`--shadow-lg`), xabar (`--shadow`).
  Bitta elementda ham hoshiya, ham keng soya ishlatilmaydi.
- Oraliq: guruh ichida 8–12px, bloklar orasida 16px, sahifa chetida 24–28px.

## 5. Komponent qoidalari

- **Tugma** `.btn`: neytral; `.primary` — sahifadagi yagona asosiy amal; `.danger` — qaytarib bo'lmaydigan amal; `.ghost` — ikonka/ikkinchi darajali.
  O'chirilgan asosiy tugma **kulrang** bo'ladi (xira yashil emas) — bosib bo'lmasligi aniq ko'rinsin.
- **Maydon** `.input`: fokusda yashil hoshiya + halqa (`--ring`). Yorliq `Field` komponenti orqali, maydon ustida.
- **Jadval** `.table`: bosiladigan qator `.clickable` (ustiga borganda `--accent-soft`). Raqam ustunlari `.num`.
- **Nishon** `.badge` + `ok | warn | danger | info | accent`: faqat holat. Bir qatorda 2 tadan ortiq bo'lmasin.
- **Ogohlantirish** `.alert` + holat: to'liq hoshiyali, yon tomonda rangli chiziq ishlatilmaydi.
- **Oyna** `Modal`: Esc va tashqarini bosish yopadi; asosiy amal o'ngda, pastda. Yopish tugmasi — chizilgan ikonka.
- **Tanlov guruhi**: `.tabs` (sahifa bo'limlari), `.segmented` / `.seg` (2–4 variant), `.chip` (tez filtr).
- **Yon menyu** `.nav`: tanlangan band — to'ldirilgan fon + nuqta (chapdagi rangli chiziq emas).
- **Tor ekran (≤ 800px)**: yon menyu yuqoridagi gorizontal aylanadigan qatorga aylanadi (oldin butunlay yashirilardi).
- **Harakat**: faqat qisqa o'tishlar (120 ms), oyna/menyu/xabar paydo bo'lishi (≤ 220 ms). `prefers-reduced-motion` hisobga olingan.

## 6. Kassa ekrani

- Tartib: yuqorida to'q qator (menyular, holat) → qonuniy ogohlantirish qatori → chapda qidiruv, savat, dorilar ro'yxati; o'ngda jami va amallar.
- **Savat** asosiy narsa: yashil sarlavha va 2px hoshiya, yirik qalin yozuv. **Dorilar ro'yxati** — ma'lumotnoma: xira fon, ixcham qatorlar.
  Bu farq ataylab qilingan (kassir chalg'imasin) — ikkalasini bir xil qilib qo'ymang.
- Klaviatura yorliqlari (`.kbd`: F2, F6, F9) tugma ichida ko'rsatiladi.
- Chekning bosma shakli (`pre.receipt`, ESC/POS) dizayn tizimiga kirmaydi — u VM-943 va `docs/QURILMALAR.md` bo'yicha.

## 7. Ma'lum kamchiliklar (keyingi qadamlar)

- Ikonkalar hali Unicode belgilar (✕ ⛔ ⚠ ↻ ▲) — yagona chizilgan ikonkalar to'plamiga o'tkazish kerak (hozircha faqat oyna yopish tugmasi SVG).
- 132 ta joyda `style={{…}}` ichki uslub bor (asosan oraliq/kenglik) — sekin-asta klasslarga ko'chirish.
- Qorong'i rejim yo'q (dorixona yorug' xonada ishlaydi — hozircha kerak emas).
- Foydalanuvchi qo'llanmasi suratlari eski ko'rinishda (CLAUDE.md 0-qoida: Aziz so'raganda yangilanadi).
