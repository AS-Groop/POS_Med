# Distribyutorlarga buyurtma — tahlil va arxitektura

Holati (2026-12-01): **1-bosqich yozilgan va testlar bilan tekshirilgan; haqiqiy Telegram bot bilan SINALMAGAN** (bot tokeni yo'q —
namoyish rejimida butun zanjir ishlaydi). Amalga oshirilgan qism — 9-bo'lim, haqiqiy sinov ro'yxati — 10-bo'lim.
Aziz qarorlari — 8-bo'lim (kod shularga mos).

## 1. G'oya (Aziz, 2026-12-01)

- Boshqaruv panelida (dorixona) — distribyutorlarga dori buyurtma qilish bo'limi.
- Narxlar markaziy serverda (hub / operator paneli): har bir distribyutorning **kunlik prays-listi**, qo'lda yoki Excel yuklab.
- Buyurtmalar nazorati markazda.
- Buyurtma distribyutorning sotuv menejeriga **Telegram bot** orqali yetkaziladi.

## 2. Baho: g'oya to'g'rimi

To'g'ri va kuchli. Sabablari:

1. **Narx umumiy ma'lumot** — bitta distribyutor prays-listi yuzlab dorixonaga kerak. Uni har tugunda alohida yuritish ma'nosiz;
   markazda turishi to'g'ri (dorilar ma'lumotnomasi bilan bir xil mantiq).
2. **Dorixonaning eng katta kundalik ishi** — "qaysi distribyutorda arzon va bor" ni topish. Hozir bu Telegram kanallardagi
   o'nlab Excel fayllarni qo'lda solishtirish. Bitta jadvalda taqqoslash — tizimga o'tish uchun kuchli sabab (sotuvdagi ustunlik).
3. **Distribyutor uchun yangi savdo kanali** — kelajakda pullik xizmat bo'lishi mumkin (dorixona obunasidan tashqari daromad).
4. **Didox bilan tutashadi**: buyurtma → distribyutor EHF yuboradi → kirim → Didox'da qabul qilish. Zanjir to'liq yopiladi.

Lekin g'oyada uchta ochiq joy bor (pastda batafsil): prays-listni **kim** yuklaydi (operator har kuni o'nlab faylni yuklay olmaydi),
prays qatorini **tovarga bog'lash** (eng og'ir texnik ish) va Telegram'ning **yuridik kuchi yo'qligi**.

## 3. Telegram bot: kuchli va zaif tomonlari

**Kuchli:**
- Menejerlar allaqachon Telegram'da ishlaydi — o'rnatish, o'qitish kerak emas. Bildirishnoma darhol keladi.
- Tugmalar bilan javob: «Qabul qilindi», «Qisman», «Rad etish» — menejer bir bosishda javob beradi, javob dorixonaga qaytadi.
- Distribyutor prays-listni botga **fayl qilib tashlashi** mumkin — bugun ham ular shunday tarqatadi. Eng kam qarshilikli yo'l.

**Zaif:**
- **Yuridik kuchi yo'q.** Telegram xabari — shartnoma ham, hujjat ham emas. Huquqiy hujjat — Didox'dagi EHF. Telegram faqat
  aloqa kanali bo'lishi kerak; buyurtmaning asl nusxasi va holati markazda.
- **Shaxsiy hisob muammosi.** Menejer ishdan ketsa, buyurtmalar uning shaxsiy Telegram'iga borishda davom etadi. Yechim: bog'lanish
  distribyutor tomonidan boshqariladi (bir nechta qabul qiluvchi, guruh chat, o'chirish), har bir bog'lanish bir martalik havola orqali.
- **Javob bermaslik.** Menejer ko'rmasa buyurtma osilib qoladi. Yechim: muddat (masalan 30 daqiqa) → ikkinchi qabul qiluvchiga
  yoki dorixonaga «javob yo'q» xabari.
- **Telegram'ga bog'liqlik.** Bot API bloklansa yoki uzilsa — kanal yo'qoladi. Shuning uchun Telegram yagona kanal bo'lmasligi kerak:
  markazda distribyutor kabineti (veb) zaxira kanal.
- **Katta buyurtma.** 80 qatorli buyurtma xabarga sig'maydi (4096 belgi) — xabarda qisqacha + Excel/PDF fayl ilova.

**Muqobillar va ularning o'rni:**

| Kanal | Qachon | Baho |
|---|---|---|
| Telegram bot | Bildirishnoma, tez javob, prays faylini yuborish | Asosiy aloqa kanali (MVP) |
| Distribyutor veb-kabineti (markazda) | Buyurtmalar tarixi, prays yuklash, xodimlar | Zaxira va to'liq kanal (2-bosqich) |
| E-pochta (Excel ilova) | Telegram ishlatmaydigan distribyutor | Oson qo'shimcha, ishonchliligi past |
| Didox (EHF) | Yetkazib berish hujjati | Buyurtma emas — javob hujjati; buyurtmaga bog'lanadi |
| API (1C / ERP integratsiya) | Yirik distribyutorlar | Keyinroq, ular so'raganda |

**Tavsiya:** buyurtma va uning holati — faqat markazda (yagona haqiqat). Telegram — shu buyurtmani yetkazadigan va javobni olib
keladigan kanal. Shunda kanal almashsa ham (kabinet, e-pochta, API) buyurtma mantiqi o'zgarmaydi.

## 4. Arxitektura

```
 Panel (dorixona)          Tugun (apps/server)                 Markaz (apps/hub)                      Distribyutor
 ─ Buyurtma sahifasi ──►   orders (lokal nusxa, qoralama)  ──►  POST /node/orders/...  (tugun tokeni)   Telegram bot
   narx taqqoslash          oflayn: qoralama tuziladi           distributors, price_lists, price_items  ◄─► menejer
   savat → buyurtma         onlayn: yuboriladi, holat olinadi   orders, order_lines, order_events       (Qabul/Rad)
   kelgan tovar → kirim     orders → kirim qoralamasi           telegram: bot tokeni shifrlangan       veb-kabinet (2-bosq.)
```

Asosiy qoidalar (mavjud naqshlarga mos):

- **Didox naqshi**: sir (bot tokeni) faqat markazda, AES-256-GCM bilan; tugun markazga faqat o'z tokeni bilan, ro'yxatdagi
  amallar orqali murojaat qiladi; markaz obunani o'zi ham tekshiradi (`orders` moduli); har tugun uchun so'rovlar chegarasi.
- **8-qoida (internetsiz ishlash)**: buyurtma — onlayn modul, Didox kabi. Sotuv, kirim va qolgan hamma narsa usiz ishlaydi.
  Qoralama tugunda internetsiz tuziladi; yuborish va narxni yangilash internet bilan. Tarmoq so'rovi baza tranzaksiyasidan tashqarida.
- **Narxlar dorixonaga qanday yetadi**: hammasini sinxron qilmaymiz (10 distribyutor × 10 000 qator har kuni). Tugun markazdan
  so'raydi: «mana mening tovarlarim (MXIK/GTIN ro'yxati) — har birining narxlarini ber» va «shu nomni qidir». Oxirgi javob tugunda
  keshlanadi — internet uzilsa ham kechagi narxlarni sana belgisi bilan ko'rsa bo'ladi.
- **Pul — tiyinda butun son**, miqdor — butun (qadoq), QQS — bazis punkt (3-qoida). Excel'dagi «12 500,50» kabi qiymatlar
  import paytida aniq butun songa o'tkaziladi, suzuvchi nuqtasiz.
- **Buyurtma narxi muzlatiladi**: buyurtma paytidagi prays versiyasi va narx qatorga yoziladi. Distribyutor tasdiqlashda narx yoki
  miqdorni o'zgartirsa — farq aniq ko'rinadi.

### 4.1 Prays qatorini tovarga bog'lash (eng muhim texnik qism)

Distribyutor Excel'ida odatda: nom (o'z yozilishida), ishlab chiqaruvchi, narx, ba'zan shtrix-kod, MXIK, qoldiq, yaroqlilik muddati.
Bog'lash tartibi:

1. Shtrix-kod (GTIN) → `drug_catalog` (19 380 tasida shtrix-kod bor) → MXIK.
2. MXIK + qadoq kodi bo'lsa → to'g'ridan-to'g'ri.
3. Nom + ishlab chiqaruvchi bo'yicha taxminiy moslik (lotin/kirill farqsiz, mavjud qidiruv mantiqi) → **operator tasdiqlaydi**.
4. Tasdiqlangan moslik distribyutor kodi bo'yicha **eslab qolinadi** — ertangi prays avtomatik bog'lanadi (EHF dagi
   `edo_product_links` bilan bir xil g'oya).

Dorixona tomonida: prays qatori MXIK/GTIN orqali dorixonaning tovar kartochkasiga bog'lanadi; kartochkasi yo'q dori buyurtma
qilinsa — kirimda kartochka ma'lumotnomadan bir bosishda to'ldiriladi (12-qoida).

### 4.2 Buyurtma holatlari

`draft` (tugunda) → `sent` (markazga yetdi) → `delivered` (Telegram'ga yetkazildi) → `accepted` / `partial` / `rejected`
→ `shipped` (EHF keldi yoki distribyutor belgiladi) → `received` (dorixonada kirim o'tkazildi) | `cancelled` (dorixona bekor qildi,
faqat qabul qilinmaguncha) | `expired` (javob muddati o'tdi).

### 4.3 Xavfsizlik

- **Bot tokeni** — faqat markazda, shifrlangan, operator panelida faqat administrator kiritadi, qayta ko'rsatilmaydi, jurnalga yozilmaydi.
- **Webhook** — Telegram `secret_token` sarlavhasi tekshiriladi (`X-Telegram-Bot-Api-Secret-Token`); webhook bo'lmasa long-polling.
- **Menejerni bog'lash** — telefon raqami yoki username bilan EMAS (soxtalashtirish oson). Operator (yoki distribyutor kabineti)
  bir martalik, muddatli havola yaratadi: `t.me/<bot>?start=<kod>`. Kod xeshda saqlanadi, bir marta ishlatiladi; chat_id shunda bog'lanadi.
- **Tugma bosilishi** — `callback_data` da faqat qisqa identifikator; server bosgan chat shu buyurtmaning distribyutoriga bog'langanini
  tekshiradi. Begona chat yoki eskirgan tugma — rad etiladi. Takroriy bosish idempotent.
- **Ajratish**: dorixona faqat o'z buyurtmalarini ko'radi; distribyutor faqat o'ziga kelganini; bir distribyutor boshqasining buyurtma
  hajmini ko'rmaydi. Dorixonalar savdo ma'lumoti distribyutorga bormaydi.
- **Excel import**: hajm chegarasi (masalan 10 MB, 50 000 qator), formulalar hisoblanmaydi (faqat saqlangan qiymat), makros yo'q,
  zip-bomba chegarasi; fayl serverda xotirada o'qiladi.
- **Audit**: prays yuklash, bog'lash, buyurtma yuborish, javob, bekor qilish — `hub_audit` va tugundagi `audit_log` da.
- **Shaxsiy ma'lumot**: menejer ismi va chat_id — shaxsiy ma'lumot; ko'rsatiladigan joylar minimal.

## 5. Aziz ko'zda tutmagan, lekin qiymatli imkoniyatlar

1. **Avtomatik buyurtma taklifi** — sotuv tezligi (oxirgi N kun) × qoplash kunlari − qoldiq − yo'ldagi buyurtmalar = kerakli miqdor.
   Minimal qoldiq allaqachon bor. Natija: «Buyurtma savati» tayyor holda ochiladi.
2. **Savatni distribyutorlarga bo'lish** — har qator uchun eng arzon (yoki eng yaqin muddat emas) taklif tanlanadi, distribyutorning
   minimal buyurtma summasi hisobga olinadi; savat avtomatik 2–3 ta buyurtmaga bo'linadi.
3. **Yaroqlilik muddati praysda** — qisqa muddatli tovar arzon bo'ladi; dorixona buni ko'rishi kerak (FEFO mantig'i bilan).
4. **Defektura** — kassada so'ralgan, lekin yo'q dori qayd qilinadi va buyurtma ro'yxatiga tushadi (kassada «yo'q» tugmasi).
5. **Buyurtma → kirim** — kelgan tovar buyurtmadan bir bosishda kirim qoralamasiga; buyurtma / EHF / haqiqiy kirim uchtasi solishtiriladi
   (kam keldi, narx farq qildi) — da'vo uchun asos.
6. **Narx tarixi va ogohlantirish** — dori narxining distribyutorlar bo'yicha grafigi; «X arzonlashdi» xabari.
7. **Tasdiqlash** — omborchi tuzadi, belgilangan summadan yuqorisini mudir tasdiqlaydi (rollar bor).
8. **Bekor qilingan / qaytarib olingan dorilar** prays-listda belgilanadi va buyurtma qilinmaydi (reyestr ma'lumoti bor).
9. **Analog** — kerakli dori hech qayerda yo'q bo'lsa, MNN bo'yicha analoglar taklif qilinadi.
10. **Distribyutor reytingi** — javob vaqti, to'liq bajarilish ulushi, yetkazish vaqti (markazdagi ma'lumotdan).
11. **Tarmoq dorixonalari** — bir nechta filial uchun markazlashgan buyurtma.

## 6. Qonunchilik (tekshirish kerak)

- Ulgurji ustama chegarasi (narxi tartibga solinadigan dorilar uchun) bo'lishi mumkin — prays narxini tekshirish shu yerda kerakmi.
- Distribyutorda farmatsevtik litsenziya bo'lishi shart — markazda litsenziya raqami va muddatini saqlash tavsiya etiladi.
- Biz savdo qilmaymiz, faqat buyurtmani uzatamiz (axborot vositachisi) — buni ofertada aniq yozish kerak (huquqshunos).

## 7. Bosqichlar

**1-bosqich (MVP):** markazda distribyutorlar; operator Excel prays yuklaydi (ustunlarni moslash, eslab qolish), qatorlarni
ma'lumotnomaga bog'lash; dorixona panelida taqqoslash, savat, buyurtma yuborish; Telegram bot: menejerni bog'lash, buyurtma xabari
(+ Excel fayl), «Qabul / Rad» tugmalari; holat dorixonaga qaytadi; buyurtmadan kirim qoralamasi. Namoyish rejimi (soxta distribyutor).

**2-bosqich:** distribyutor prays faylini botga o'zi yuboradi; distribyutor veb-kabineti; avtomatik buyurtma taklifi va savatni bo'lish;
defektura; javob muddati va eskalatsiya.

**3-bosqich:** EHF bilan avtomatik bog'lash, narx tarixi va ogohlantirishlar, reyting, API.

## 8. Qarorlar (Aziz, 2026-12-01)

1. Prays-listni **hozircha markaziy server (operator) yuklaydi**.
2. Narxni qaysi dorixonalar ko'rishini **markaziy server (operator) hal qiladi** — distribyutor kartochkasida «Narxlarni kim ko'radi»:
   barcha obunachilar yoki faqat ro'yxatdagi mijozlar.
3. Tarifda **alohida «Buyurtma» moduli**; distribyutordan haq olish **keyinroq** hal qilinadi.

Kod shu qarorlarga mos (DECISIONS 38). Quyidagi asl savollar tarix uchun qoldirildi.

### 8.1 Asl savollar

1. Prays-listni kim yuklaydi: sizning jamoa (operator) yoki distribyutor o'zi (bot / kabinet)? Tavsiya: ikkalasi bitta import
   mexanizmi orqali; MVP — operator, keyin distribyutor o'zi.
2. Narxlarni kim ko'radi: obunasi bor barcha dorixonalar yoki faqat distribyutor bilan shartnomasi bor dorixonalar?
   Tavsiya: standart — barcha obunachilar; distribyutor «faqat mijozlarim» deb yopishi mumkin.
3. Bu tarifdagi alohida modulmi (`orders`) va distribyutordan haq olinadimi? Tavsiya: alohida modul; distribyutor haqi — keyin.

## 9. Amalga oshirilgan (1-bosqich, 2026-12-01)

Aziz qarorlari (8-bo'lim): prays-listni hozircha operator yuklaydi; narxni kim ko'rishini operator distribyutor kartochkasida belgilaydi
(barcha obunachilar / faqat mijozlar); tarifda alohida «Buyurtma» moduli (`orders`).

| Qism | Fayl |
|---|---|
| Umumiy qoidalar: holatlar va o'tishlar, Excel matnidan narx/miqdor/sana (BigInt, suzuvchi nuqtasiz), ustunlarni aniqlash, buyurtma taklifi, eng arzonini tanlash | `packages/domain/src/orders.ts` |
| Litsenziya moduli `orders`, huquq `orders.use` (egasi, mudir, omborchi) | `packages/domain/src/license.ts`, `roles.ts` |
| Markaz: sxema (ma'lumotnoma nusxasi, distribyutorlar, xodimlar, prays, bog'lanishlar, buyurtmalar, Telegram) | `apps/hub/migrations/004_orders.sql` |
| Markaz: .xlsx/.csv o'qish va .xlsx yozish — tashqi kutubxonasiz (ZIP + XML), hajm/qator/ZIP-bomba cheklovlari, formulalar hisoblanmaydi; eski .xls o'qilmaydi | `apps/hub/src/xlsx.ts` |
| Markaz: dorilar ma'lumotnomasi nusxasi (tugundagi fayldan, UPSERT) va prays qatorlarini bog'lash (GTIN → MXIK → tasdiqlangan bog'lanish), nomzodlar | `apps/hub/src/catalog.ts` |
| Markaz: operator yo'llari, tugun yo'llari `POST /node/orders/:op`, Telegram hodisalari | `apps/hub/src/orders.ts` |
| Markaz: Telegram bot (navbat + qayta urinish, webhook/polling, namoyish rejimi) | `apps/hub/src/telegram.ts` |
| Tugun: sxema (`purchase_orders`, `purchase_order_lines`, RLS) | `apps/server/migrations/008_orders.sql` |
| Tugun: markaz mijozi va yo'llar (`/orders/*`) | `apps/server/src/orders/hub.ts`, `apps/server/src/modules/orders.ts` |
| Panel: «Buyurtma (distribyutor)» — kam qolganlar / qidiruv, takliflar (arzonidan), savat, yuborish, buyurtmalar, kirim | `apps/web/src/pages/Orders.tsx` |
| Operator paneli: «Distribyutorlar», «Buyurtmalar», «Telegram bot» | `apps/operator/src/Orders.tsx` |
| Testlar | `apps/hub/test/orders.test.ts` (21), `packages/domain/test/orders.test.ts` (6) |
| Ajratilgan sinov muhiti (markaz 3119 + tugun 3029, xotirada) | `scripts/sandbox-orders.mts` |

**Oqim.** Operator distribyutorni qo'shadi → xodimga bir martalik havola beradi (`t.me/<bot>?start=<kod>`, 48 soat, kod xeshda) →
har kuni prays yuklaydi (ustunlar taklif qilinadi va eslab qolinadi; eski prays tarixga o'tadi) → bog'lanmagan qatorlarni bog'laydi
(bog'lanish distribyutor kodi, bo'lmasa nom bo'yicha eslab qolinadi). Dorixona panelida «Kam qolganlar» (sotuv tezligi × 14 kun,
minimal qoldiq, yo'ldagi buyurtma) yoki qidiruv → takliflar arzonidan → savat (har distribyutor alohida) → qoralama tugunda →
«Yuborish» → markaz tekshiradi (joriy prays, minimal summa, bekor qilingan guvohnoma, ko'rinish) → Telegram xabari + .xlsx →
menejer «Qabul qilish» / «Rad etish» / «Jo'natildi», xabarga javob qilib izoh → dorixona panelida holat (har daqiqada) →
«Tovar keldi — kirim qilish» (qoralama: narx — buyurtma narxi, muddat — praysdagi, seriya kirimda) → kirim o'tkazilgach markazga
«qabul qilib olindi».

**Muhim qoidalar (kodda):**
- Buyurtma faqat distribyutorning **joriy** praysidagi qatorlardan; prays yangilangan bo'lsa `PRICE_LIST_CHANGED` — dorixona narxni qayta ko'radi.
  Narx yuborish paytida muzlatiladi (`order_lines.price`).
- Takroriy yuborish xavfsiz: markazda `unique (tenant_id, client_order_id)`, `client_order_id` = tugundagi buyurtma id si.
- Javob muddati (`response_minutes`) o'tsa holat o'zgarmaydi, faqat «Javob kechikmoqda» ko'rsatiladi.
- Dorixona faqat javob kelmagan buyurtmani bekor qila oladi (`sent`, `delivered`); bekor qilinsa menejerdagi xabar tugmalarsiz yangilanadi.
- Telegram yetkazmasa buyurtma yo'qolmaydi: holat `sent` qoladi, operator «Telegram xato» belgisini ko'radi va «Qayta yuborish» qiladi.
  Bot bloklangan yoki token noto'g'ri bo'lsa qayta urinilmaydi; boshqa xatoda 5 martagacha.
- Obuna: narx so'rash, qoralama, yuborish — `orders` moduli (tugunda ham, markazda ham); holatni yangilash hech qachon yopilmaydi,
  bekor qilish — `write`, kirim — `receive` (8-qoida).
- Namoyish rejimi (`telegram_settings` yo'q yoki `mode = 'demo'`): tashqariga hech narsa ketmaydi; operator panelidagi «Telegram bot» bo'limida
  xabarlar ko'rinadi va tugmalar u yerdan bosiladi. `pnpm demo:hub` 5 ta distribyutor (biri Telegram'siz), prays-listlar, ulangan xodimlar va turli holatdagi
  buyurtmalar yaratadi (eski namoyish bazasiga ham distribyutor va prayslar bir marta qo'shiladi) (namoyish tovarlari soxta MXIK bilan — ma'lumotnomaga bog'lanmaydi, «Bog'langan 0%» kutilgan holat).

**Sozlash (ishchi markaz):** operator paneli → «Telegram bot» → «Sozlash»: BotFather tokeni (saqlashdan oldin `getMe` bilan tekshiriladi),
«Long-polling» (tashqi manzil shart emas) yoki «Webhook» (`HUB_PUBLIC_URL=https://...` muhit o'zgaruvchisi kerak; `secret_token` avtomatik).

## 9a. Qo'shimcha imkoniyatlar (Aziz so'rovi, 2026-12-01)

| Imkoniyat | Qanday ishlaydi | Kod |
|---|---|---|
| Sotuv tezligiga qarab buyurtma taklifi | «Kam qolganlar»: max(30 kunlik sotuv × 14 kun / 30, minimal qoldiq) − qoldiq − yo'ldagi, butun qadoqda. «Barcha tovarlar» belgisi — hammasi | `suggestPacks`, `GET /orders/needs` |
| Savatni eng arzon distribyutorlarga bo'lish | «Eng arzonlarini savatga»: har dori eng arzon mos taklifga (qoldig'i yetmaydigan va muddati 6 oydan kam takliflar olinmaydi), so'ng minimal summaga yetmagan distribyutorning HAMMA qatorlari keyingi arzon, talabga javob beradigan distribyutorga o'tkaziladi (yarim o'tkazilmaydi). Natija va qo'shimcha xarajat ekranda yoziladi; o'tkazib bo'lmaganini odam hal qiladi | `splitByMinOrder` |
| Prays-listda yaroqlilik muddati | Praysdagi «Срок годности» ustuni (31.03.2028, 03.2028, Excel sana raqami) o'qiladi, takliflarda va buyurtmada ko'rinadi, kirim qoralamasiga o'tadi | `dateText` |
| Defektura | Kassada qoldig'i yo'q dori, ma'lumotnomadagi (kirim qilinmagan) dori yoki topilmagan qidiruv matni yonida «So'raldi» tugmasi → kassa navbati (imzoli, pul hodisasi emas, smena shart emas) → tugunda `defectura` jadvali → «Kam qolganlar» da «So'ralgan: N» belgisi (qoldiq va yo'ldagi bo'lmasa kamida N qadoq taklif qilinadi); kartochkasi yo'qlari alohida ro'yxatda, bossangiz prayslardan qidiriladi | `PosEvent 'defectura'`, `recordDefectura`, `009_defectura.sql` |
| Buyurtmadan bir bosishda kirim | «Tovar keldi — kirim qilish»: narx — buyurtma narxi, muddat — praysdagi, seriya kirimda kiritiladi | `POST /orders/:id/create-receipt` |
| Buyurtma / EHF / kelgan tovar solishtiruvi | Buyurtma oynasida «Solishtirish»: shu distribyutordan (STIR) kelgan EHF bog'lanadi (nomzodlar ko'rsatiladi); qatorlar: kam/ortiqcha keldi, kelmadi, buyurtmada yo'q, EHF dagi miqdor kirimdan farq qiladi, narx oshgan/tushgan; jami narx farqi. EHF dan kirim qilingan bo'lsa buyurtmaning kirimi ham o'sha | `compareOrder`, `GET /orders/:id/compare`, `POST /orders/:id/link-edo` |

## 9b. Narxlar ekrani (Aziz talabi, 2026-12-01)

Panel → «Buyurtma (distribyutor)» → «Narxlar va savat» ikki ko'rinishda; ikkalasida ham **bitta dori — bitta qator**: nomi, umumiy
ma'lumot va «eng arzon – eng qimmat · N distribyutor». Qatorni bossa **akkordeon** ochiladi: har bir distribyutorning nomi (praysdagi),
narxi (eng arzoni belgilangan), qoldig'i, muddati, prays sanasi, qadoq soni va «Savatga».

Ranglar (Aziz talabi): ro'yxatda eng arzon narx — yashil, eng qimmat — sariq, farqi (so'm va %) — qizil; akkordeonda har bir
distribyutor narxi eng arzonidan (yashil) eng qimmatigacha (sariq) narxiga qarab oraliq rangda, eng arzonidan farqi qizil bilan.

- **Dorixonadagi tovarlar** — dorixonaning BARCHA faol tovarlari (qoldiq, 30 kunlik sotuv, yo'ldagi, taklif qilingan qadoq); kam qolganlari
  «Kam qolgan» belgisi bilan, defektura — «So'ralgan: N». «Faqat kam qolganlar» belgisi ixtiyoriy filtr. `GET /orders/needs` endi standart
  holda hammasini qaytaradi (`low` belgisi bilan; `onlyLow=true` — faqat kam qolganlar).
- **Dorixonada yo'q, lekin so'ralgan (defektura)** — «Dorixonadagi tovarlar» ustida xuddi shu ro'yxat ko'rinishida: so'ralgan dori, necha marta,
  oxirgi vaqt, narx oralig'i; akkordeonda distribyutor takliflari va «Savatga» (takliflar MXIK bo'yicha — kassada ma'lumotnomadan tanlangan
  bo'lsa, aks holda nomning birinchi ikki so'zi bo'yicha; 50 tagacha dori). Namoyish ma'lumotida 3 ta shunday dori bor.
- **Barcha prays-listlar** — barcha (dorixonaga ko'rinadigan) distribyutorlarning joriy praysi, dorixonada hech qachon bo'lmagan dorilar ham;
  bo'sh qidiruvda hammasi (50 tadan, «Yana yuklash»). Qidiruv nom bo'yicha (lotin/kirill) yoki skaner bilan: shtrix-kod (8–14 raqam) yoki
  markirovka kodi (DataMatrix — undagi GTIN); skaner bilan bitta dori topilsa akkordeon darhol ochiladi. Guruhlash kaliti markazda:
  MXIK (ma'lumotnomaga bog'langan yoki praysdagi) → shtrix-kod → normallashtirilgan nom (`POST /node/orders/:op` → `catalog`; tugunda
  `POST /orders/catalog` — guruhga dorixonadagi tovar va uning qoldig'i qo'shiladi).

## 10. Haqiqiy Telegram bilan tekshirish ro'yxati (bot tokeni olingach)

1. BotFather'da bot yaratish, tokenni «Telegram bot» → «Ishchi rejim» ga kiritish (`getMe` o'tishi kerak).
2. Xodimga havola → «Start» → «Ulandi» javobi; operator panelida «Ulangan».
3. Buyurtma: xabar matni (kirill, «» belgilar), tugmalar, .xlsx fayl Telegram'da ochiladimi (Excel va telefon).
4. «Qabul qilish» → xabar tahrirlanadi, tugmalar «Jo'natildi / Rad etish» ga almashadi; ikkinchi xodimdagi nusxa ham yangilanadi.
5. «Rad etish» → sabab so'raladi (force_reply) → javob dorixona panelida.
6. Guruh chatida ishlash (bot guruhga qo'shilsa, `/start <kod>` guruhda) — sinalmagan.
7. 80+ qatorli buyurtma: xabar qisqaradi, fayl to'liq.
8. Webhook rejimi (HTTPS domen bilan) va polling rejimi; markaz qayta ishga tushganda navbatdagi xabarlar ketadi.

## 11. Xavfsizlik tekshiruvi (2026-12-01) va keyingi sessiya uchun

**Tekshirilgan (kodda va testda):**
- Sirlar: bot tokeni va webhook siri faqat markazda, AES-256-GCM; API javobida, `hub_audit` da va xato matnida yo'q (test tekshiradi).
  Telegram manzilida token bo'lgani uchun tarmoq xatosi matni tashqariga chiqarilmaydi (`TelegramGateway.api`).
- Kirish: tugun yo'llari faqat `Node` tokeni bilan, har so'rovda obuna (`orders` moduli) va 120 so'rov/daqiqa chegarasi; operator yo'llari rol bilan
  (o'zgartirish — `support`/`admin`, bot sozlamasi — faqat `admin`); webhook — `X-Telegram-Bot-Api-Secret-Token`, doimiy vaqtli solishtirish.
- Ajratish: dorixona faqat o'z buyurtmalari (`tenant_id` sharti + tugunda RLS); distribyutor tugmasi faqat shu distribyutorning faol, bog'langan
  xodimidan (begona chat — rad, test bor); «faqat mijozlar» distribyutori boshqa dorixonaga ko'rinmaydi va buyurtma qabul qilmaydi.
- Mijozdan kelgan identifikatorlar (`productId`, `edoDocumentId`, kassa `defectura.productId`) `select` bilan tekshiriladi (5-qoida).
- Kirish ma'lumoti: Telegram xabaridagi barcha matn `escapeHtml`; operator panelida bot xabari faqat `<b>` tegini saqlab ko'rsatiladi (XSS yo'q);
  fayl nomi (`content-disposition`) faqat `[A-Za-z0-9-]`.
- Fayllar: .xlsx/.csv hajmi 10 MB, ochilgan qism 80 MB (`maxOutputLength` — ZIP-bomba), 50 000 qator, 60 ustun, katak 500 belgi; formulalar hisoblanmaydi.
- Pul: tiyinda butun son, Excel matni BigInt bilan; buyurtma narxi muzlatiladi; summa `Number.isSafeInteger` bilan tekshiriladi.
- 8-qoida: tarmoq so'rovlari tranzaksiyadan tashqarida; kassada defektura sotuvga ta'sir qilmaydi (navbat orqali, imzoli — 13-qoida).

**Ma'lum cheklovlar:** «Qayta yuborish» allaqachon xabar olgan xodimga ham yangi nusxa yuboradi; Telegram «parol»siz — bog'langan Telegram
hisobini o'g'irlagan odam tugmani bosa oladi (distribyutor xodimni operator panelida darhol «Uzish» bilan ajratadi); markaz bot polling'i
bitta jarayonda (bir nechta markaz nusxasi bo'lsa webhook ishlatilsin).

**Keyingi qadamlar (2-bosqich, Aziz so'raganda):** bot tokeni bilan 10-bo'limdagi sinov; distribyutor praysni botga fayl qilib o'zi yuborishi
(`telegram.ts` da `document` xabarini qabul qilish → `parsePriceRows` + saqlangan `price_mapping`); distribyutor veb-kabineti; dorixonaga ham
Telegram xabari (Aziz hali javob bermagan); javob muddati o'tganda ikkinchi xodimga eskalatsiya; narx tarixi va «arzonlashdi» xabari;
distribyutordan haq olish (keyin hal qilinadi). Kod joylari va oqim — 9 va 9a-bo'limlar; sinov muhiti — `scripts/sandbox-orders.mts`.
