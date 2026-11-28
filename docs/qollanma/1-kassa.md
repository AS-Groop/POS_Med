# 1-qo'llanma. Kassa (POS)

**Kim uchun:** provizor-kassir, shuningdek kassada ishlaydigan mudir va dorixona egasi.
**Qayerda ishlaydi:** dorixonadagi kassa kompyuterida. Brauzer oynasida ochiladi (namoyishda `http://127.0.0.1:4310`).

Kassa dorini skanerlash yoki qidirish orqali savatga qo'shadi, har bir qatorni tekshiradi (qoldiq, yaroqlilik muddati, markirovka kodi,
retsept, narx chegarasi), to'lovni qabul qiladi va chek uradi. Dorixona serveri bilan aloqa uzilsa ham sotishda davom etadi.

> **Muhim.** Hozir kassa **sinov rejimida** ishlaydi: fiskal modul ulanmagan. Ekran tepasidagi sariq yo'lak va chekdagi
> «FISKAL CHEK EMAS» yozuvi shuni bildiradi. Bunday cheklar haqiqiy savdoda ishlatilmaydi.

Suratlar namoyish ma'lumotlarida olingan; tovar nomlari, narxlar va kodlar o'ylab topilgan.

## Mundarija

1. [Birinchi marta ishga tushirish: kassani faollashtirish](#1-kassani-faollashtirish)
2. [Kassaga kirish](#2-kassaga-kirish)
3. [Smenani ochish](#3-smenani-ochish)
4. [Ish joyi bilan tanishuv](#4-ish-joyi)
5. [Tovarni savatga qo'shish](#5-tovarni-savatga-qoshish)
6. [Savatdagi tekshiruvlar](#6-savatdagi-tekshiruvlar)
7. [Retsept bo'yicha dori](#7-retsept-boyicha-dori)
8. [Miqdor va qadoqni bo'lib sotish](#8-miqdor-va-qadoqni-bolib-sotish)
9. [To'lov va chek](#9-tolov-va-chek)
10. [Chekni kechiktirish](#10-chekni-kechiktirish)
11. [Xaridordan qaytarish](#11-xaridordan-qaytarish)
12. [Smena: hisobot, naqd pul, yopish](#12-smena)
13. [Internet yoki server uzilganda](#13-oflayn-rejim)
14. [Kassa sotmay qo'ysa: bloklar](#14-bloklar)
15. [Tezkor tugmalar](#15-tezkor-tugmalar)
16. [Ko'p so'raladigan savollar](#16-savollar)
17. [Hali yo'q imkoniyatlar](#17-hali-yoq)

---

## 1. Kassani faollashtirish

Yangi o'rnatilgan kassa hech qaysi dorixonaga bog'lanmagan. Uni bir marta faollashtirish kerak.

1. Mudir yoki egasi boshqaruv panelida **Sozlamalar → Kassalar** bo'limida shu kassa qatoridagi **«Faollashtirish kodi»** tugmasini bosadi
   (2-qo'llanma, 13.2-bo'lim). 8 belgili kod chiqadi. U bir martalik va 30 daqiqa amal qiladi.
2. Kassa kompyuterida **Server manzili** maydoniga dorixona serveri manzilini, **Faollashtirish kodi** maydoniga kodni kiriting.
3. **«Faollashtirish»** tugmasini bosing.

![Kassani faollashtirish](img/kassa/01-faollashtirish.jpg)

Kassa serverdan tovarlar, partiyalar, qoldiq, markirovka kodlari, kassirlar ro'yxati va qoidalarni o'ziga ko'chirib oladi. Shundan keyin
kirish oynasi ochiladi.

Agar «Faollashtirish kodi noto'g'ri yoki muddati o'tgan» chiqsa, paneldan yangi kod oling. «Serverga ulanib bo'lmadi» chiqsa,
manzilni va tarmoqni tekshiring.

## 2. Kassaga kirish

Login va parolni kiriting. Bu boshqaruv panelidagi bilan bir xil hisob; uni egasi **Sozlamalar → Foydalanuvchilar** da yaratadi.
Kassada faqat «Provizor-kassir», «Mudir» va «Egasi» rolidagi xodimlar ishlay oladi.

![Kassaga kirish](img/kassa/02-kirish.jpg)

Parol kassaning o'zida tekshiriladi, shuning uchun server bilan aloqa bo'lmaganda ham kirish mumkin. Yangi xodim yoki o'zgartirilgan parol
kassaga keyingi sinxronlashda yetib keladi.

## 3. Smenani ochish

Sotuvdan oldin smena ochiladi. Kassadagi boshlang'ich naqd pulni sanab kiriting (so'mda) va **«Smenani ochish»** ni bosing.

![Smenani ochish](img/kassa/03-smenani-ochish.jpg)

Bitta kassada bir vaqtda bitta smena ochiq bo'ladi. Smena yopilmaguncha ertasi kuni ham davom etaveradi, shuning uchun kun oxirida
smenani yopishni unutmang (12-bo'lim).

## 4. Ish joyi

![Ish joyi](img/kassa/04-ish-joyi.jpg)

| Qism | Vazifasi |
|---|---|
| Yuqori yo'lak (chapda) | Filial va kassa nomi |
| Yuqori yo'lak (o'ngda) | Aloqa holati (**Onlayn** yoki **Oflayn** va bloklashgacha qolgan vaqt), **«Navbatda: N»** — serverga hali yuborilmagan cheklar soni, **«Sinxronlash»** tugmasi, kassir ismi, **«Chiqish»** |
| Sariq yo'lak | Sinov rejimi haqida ogohlantirish (fiskal modul ulanmagan) |
| Qidiruv maydoni | Skaner shu yerga yozadi; nom bo'yicha qidiruv ham shu yerda |
| Savat | Qo'shilgan tovarlar, har birining seriyasi, muddati, miqdori, narxi va ogohlantirishlari |
| O'ng tomon | To'lanadigan summa, chegirma, QQS, **«To'lov»** tugmasi va amallar: Kechiktirish, Kechiktirilganlar, Qaytarish, Smena, Savatni tozalash |

## 5. Tovarni savatga qo'shish

Uch usul bor. Kursor har doim qidiruv maydonida turadi; boshqa joyga bosgan bo'lsangiz **F2** uni qaytaradi.

**a) DataMatrix (markirovka) kodini skanerlash.** Asosiy usul. Kassa koddan tovarni va aynan shu qadoqning partiyasini aniqlaydi.
Har bir skanerlangan kod bitta qadoqni qo'shadi.

**b) Oddiy shtrix-kodni skanerlash.** Tovar topiladi, partiya esa muddati eng yaqinidan (FEFO) tanlanadi. Markirovkalangan tovar bo'lsa,
kassa baribir DataMatrix kodini so'raydi.

**c) Nom bo'yicha qidirish.** Savdo nomi yoki xalqaro nomning (MNN) bir qismini yozing. Natijalarda qoldiq va narx ko'rinadi.
**↑ ↓** bilan tanlang, **Enter** bilan qo'shing yoki sichqoncha bilan bosing.

![Qidiruv](img/kassa/05-qidiruv.jpg)

Qidiruv lotin va kirill yozuvini bir xil tushunadi: «ибупро» deb yozsangiz ham «Ibuprofen» topiladi. Xalqaro nom bo'yicha qidirganda
bir xil ta'sir etuvchi moddali boshqa savdo nomlari (analoglar) ham chiqadi, masalan «parats» deb yozilganda Paratsetamol va Panadol.

![Kirillcha qidiruv](img/kassa/06-qidiruv-kirillcha.jpg)

Natijadagi belgilar: **Rx** — retsept bo'yicha beriladi; **Markirovka** — DataMatrix kodi majburiy. Xiraroq ko'rsatilgan qatorda
sotuvga yaroqli qoldiq yo'q.

## 6. Savatdagi tekshiruvlar

Har bir qator qo'shilganda va o'zgarganda kassa uni tekshiradi. Natija qator ostida ko'rsatiladi:

- ⛔ **qizil** — to'siq. Shunday qator turganda **«To'lov»** tugmasi ishlamaydi va o'ng tomonda «Chekni urishga to'sqinlik qiluvchi qatorlar bor» yozuvi chiqadi.
- ⚠ **sariq** — ogohlantirish. Sotish mumkin, lekin e'tibor bering.

![Savatdagi tekshiruvlar](img/kassa/07-savat-tekshiruvlar.jpg)

| Xabar | Nimani anglatadi | Nima qilish kerak |
|---|---|---|
| Markirovkalangan tovar: qadoqdagi DataMatrix kodni skanerlang | Tovar nom yoki shtrix-kod orqali qo'shilgan, kod yo'q | Qadoqdagi DataMatrix kodni skanerlang. Kod shu qatorga biriktiriladi |
| Skanerlangan kodlar miqdorni qoplamaydi | Masalan 2 qadoq yozilgan, 1 ta kod skanerlangan | Har bir qadoq kodini skanerlang |
| Markirovka kodi avval sotilgan yoki muomaladan chiqarilgan | Bu qadoq allaqachon sotilgan, qaytarilgan yoki hisobdan chiqarilgan | Bu qadoqni sotmang, mudirga xabar bering |
| Markirovka kodi kirim qilinmagan | Kod bazada yo'q | Qadoq omborga kirim qilinmagan. Omborchiga murojaat qiling |
| Retsept bo'yicha beriladigan dori: retsept ma'lumotini kiriting | Rx dori, retsept kiritilmagan | 7-bo'limga qarang |
| Yaroqlilik muddati o'tgan partiya sotilmaydi | Partiya muddati tugagan | Sotilmaydi. Boshqa partiya bo'lsa kassa o'zi tanlaydi |
| Yaroqlilik muddati N kundan keyin tugaydi (⚠) | Muddat yaqin | Xaridorni ogohlantiring |
| Seriya bloklangan (chaqirib olingan yoki karantinda) | Mudir seriyani bloklagan | Sotilmaydi |
| Qoldiq yetarli emas | Kassa ko'rayotgan qoldiqdan ko'p so'ralgan | Miqdorni kamaytiring |
| Bu tovar qadoqni bo'lib sotilmaydi | Tovar kartochkasida bo'lib sotish yoqilmagan | Butun qadoq soting |
| Narx ruxsat etilgan chegaradan yuqori | Retsept dorisi narxi ustama yoki referent chegarasidan oshgan | Sotilmaydi. Mudir narxni to'g'rilashi kerak |
| Chegirma N% dan oshmasligi kerak | Chegirma ruxsat etilgandan katta | Chegirmani kamaytiring |

Bloklangan seriyaga misol. Bunday qator ikkita to'siq ko'rsatadi: seriya bloklangan va kod skanerlanmagan.

![Bloklangan seriya](img/kassa/17-bloklangan-seriya.jpg)

Avval sotilgan qadoq kodi qayta skanerlansa, ekran pastida qizil xabar chiqadi va qatorda to'siq paydo bo'ladi:

![Sotilgan kod](img/kassa/16-sotilgan-kod.jpg)

**Partiya qanday tanlanadi.** Kod skanerlangan bo'lsa, o'sha qadoqning partiyasi. Aks holda muddati eng yaqin, lekin hali o'tmagan va
bloklanmagan partiya. Bitta partiyada yetmasa, kassa qatorni o'zi ikkiga bo'ladi va ikkinchi bo'lak yonida «(keyingi partiya)» deb yozadi.

## 7. Retsept bo'yicha dori

**Rx** belgili dorida qator ostidagi **«Retsept ma'lumotini kiritish»** havolasini bosing.

![Retsept ma'lumoti](img/kassa/08-retsept.jpg)

- **Retsept turi:** qog'oz yoki elektron.
- **Retsept raqami:** majburiy.
- **Shifokor:** ixtiyoriy.

Saqlangach qator ostida «Retsept № …» ko'rinadi va to'siq yo'qoladi. Retsept raqami chek bilan birga saqlanadi va boshqaruv panelida
chek tafsilotida ko'rinadi.

> Elektron retsept platformasi bilan avtomatik tekshiruv hali ulanmagan. Kassa retsept raqamini qayd qiladi, lekin uning haqiqiyligini
> tekshirmaydi. Retseptni o'zingiz ko'rib tekshiring.

Retseptsiz sotishni taqiqlash yoki faqat ogohlantirish — dorixona qoidasi; uni egasi panelda **Sozlamalar → Qoidalar** da belgilaydi.

## 8. Miqdor va qadoqni bo'lib sotish

Miqdor ustunida ikkita maydon bor: **qadoq** va birlik (**tabletka**, **kapsula**, **dona**…).

- Butun qadoqlar sonini birinchi maydonda o'zgartiring.
- Bo'lib sotiladigan tovarda ikkinchi maydon ham ochiq: masalan «0 qadoq 5 tabletka». Narx avtomatik bo'linadi
  (qadoq narxi × birliklar / qadoqdagi birliklar soni).
- Bo'lib sotilmaydigan tovarda ikkinchi maydon ko'rinmaydi.

![Tayyor savat](img/kassa/09-savat-tayyor.jpg)

Suratda Ibuprofen 20 tabletkali qadoqdan 5 tabletka sotilmoqda: 14 000 so'mlik qadoqdan 3 500 so'm.

**Markirovkalangan qadoq ochilganda.** Birinchi marta bo'lib sotganda qadoq kodi «ochilgan» deb belgilanadi va qolgan birliklar soni
eslab qolinadi. Keyingi xaridorga shu qadoqning qolganini sotish uchun **o'sha kodni** yana skanerlang. Kassa ochilgan qadoqda nechta
birlik qolganini biladi va undan ortig'ini sotishga yo'l qo'ymaydi.

Qatorni o'chirish: qator oxiridagi **✕**. Butun savatni bo'shatish: **«Savatni tozalash»**.

## 9. To'lov va chek

Savatda to'siq qolmagach **«To'lov»** tugmasini bosing yoki **F9**.

**Naqd.** Xaridor bergan summani kiriting. Kassa qaytimni hisoblaydi. **Enter** yoki **«Chekni urish»**.

![Naqd to'lov](img/kassa/11-tolov-naqd.jpg)

**Karta.** Karta turini tanlang: shaxsiy, korporativ yoki ijtimoiy. Bu majburiy, chunki karta turi chekda ko'rsatiladi. Bank terminali
chekidagi tranzaksiya raqamini (RRN) kiriting.

![Karta orqali to'lov](img/kassa/13-tolov-karta.jpg)

**QR-to'lov.** Karta kabi, faqat karta turi so'ralmaydi.

**Aralash.** Bir qismi karta yoki QR, qolgani naqd. Naqd bo'lmagan summani kiriting; naqd qismi o'zi hisoblanadi.

![Aralash to'lov](img/kassa/14-tolov-aralash.jpg)

Qoidalar:

- Naqd bo'lmagan to'lov chek summasidan oshmaydi.
- Qaytim faqat naqd puldan beriladi.
- To'lov yetmasa «Yetishmayapti: …» ko'rsatiladi va tugma ishlamaydi.

> Bank terminali va QR-to'lov tizimi kassaga hali ulanmagan. Summani terminalda alohida o'tkazasiz, kassada esa to'lov turini va
> RRN ni qo'lda belgilaysiz.

**Chek.** Chek printeri ulangan bo'lsa, chek to'lovdan keyin **o'zi chiqadi** va ekranda «Chek printerdan chiqdi.» yozuvi bilan
ko'rsatiladi. **«Chop etish»** chekni printerga yana bir marta yuboradi, **Esc** yopadi. Printer chop eta olmasa (qog'oz tugagan,
kabel uzilgan), qizil ogohlantirish chiqadi: sotuv baribir saqlangan, printerni tuzatib «Chop etish» ni bosing.
Printer umuman sozlanmagan bo'lsa, **«Brauzer orqali»** tugmasi chiqadi. Printerni tekshirish uchun yuqori qatordagi
**«Printer sinovi»** tugmasi sinov chekini chiqaradi. Tovar nomi kirill harflarida yozilgan bo'lsa, chekda ham kirillda chiqadi. Printerni ulash tartibi: `docs/QURILMALAR.md`.

![Oddiy chek](img/kassa/12-chek-oddiy.jpg)

Chekda: dorixona nomi, filial, manzil, STIR, chek raqami, sana, kassa, kassir; har bir tovar uchun nom, MXIK kodi, shtrix-kod, miqdor,
narx, chegirma, QQS va markirovka kodi; jami summa, QQS, to'lov turi, karta turi va RRN, qaytim.

Retsept dorisi va markirovka kodi bor chek:

![Retsept va markirovkali chek](img/kassa/15-chek-retsept-va-markirovka.jpg)

Sinov rejimida chekning boshi va oxirida «SINOV REJIMI — FISKAL CHEK EMAS» yoziladi; fiskal belgi va QR-kod bo'lmaydi.

Chek urilgach u darhol dorixona serveriga yuboriladi: omborda qoldiq kamayadi, markirovka kodi «sotilgan» bo'ladi.

## 10. Chekni kechiktirish

Xaridor hamyonini izlayotgan yoki boshqa narsa olib kelmoqchi bo'lsa, savatni yo'qotmasdan keyingi xaridorga xizmat ko'rsatish mumkin.

1. **«Kechiktirish»** — savat saqlanadi va bo'shaydi.
2. Keyingi xaridorga soting.
3. **«Kechiktirilganlar»** → kerakli qatorda **«Davom ettirish»**.

![Kechiktirilgan cheklar](img/kassa/10-kechiktirilgan-cheklar.jpg)

Joriy savat bo'sh bo'lmasa, kechiktirilgan chekni ochib bo'lmaydi: avval joriysini yakunlang yoki uni ham kechiktiring.
Kechiktirilgan chekda qoldiq band qilinmaydi; davom ettirilganda hamma tekshiruvlar qaytadan o'tkaziladi.

## 11. Xaridordan qaytarish

**«Qaytarish»** tugmasini bosing.

1. **Sotuv cheki raqami**ni kiriting (chekning tepasidagi «№») va **«Topish»**.
2. Har bir qatorda qaytariladigan miqdorni **birlikda** kiriting yoki **«Hammasi»** ni bosing. Qisman qaytarish mumkin.
3. **Pulni qaytarish usuli**ni tanlang: naqd, karta yoki QR.
4. **«Qaytarish chekini urish»**.

![Qaytarish](img/kassa/18-qaytarish.jpg)

![Qaytarish cheki](img/kassa/19-qaytarish-cheki.jpg)

Bilish kerak:

- Qaytarish faqat **shu kassada** urilgan chek bo'yicha qilinadi.
- «Avval qaytarilgan» ustuni shu qator bo'yicha oldingi qaytarishlarni ko'rsatadi; sotilganidan ortig'ini qaytarib bo'lmaydi.
- Qaytariladigan summa asl chekdagi (chegirmadan keyingi) summaga mutanosib hisoblanadi.
- Naqd qaytarishda kassada yetarli pul bo'lishi kerak.
- **Qaytgan dori qayta sotuvga chiqmaydi.** U «Karantin» joyiga tushadi, markirovka kodi «qaytarilgan» bo'ladi. Uni omborchi ko'rib
  chiqadi va hisobdan chiqaradi yoki yetkazib beruvchiga qaytaradi (2-qo'llanma, 7-bo'lim).

## 12. Smena

**«Smena»** tugmasi smena hisobotini (X-hisobot) ochadi. Uni kun davomida istalgan payt ko'rish mumkin, smena yopilmaydi.

![Smena hisoboti](img/kassa/20-smena-hisoboti.jpg)

| Qator | Ma'nosi |
|---|---|
| Sotuv / qaytarish cheklari | Soni va summasi |
| Naqd tushum | Naqd sotuvlar minus naqd qaytarishlar (qaytimlar ayirilgan) |
| Karta orqali, QR-to'lov orqali | Naqd bo'lmagan tushum |
| Kassaga kiritilgan / chiqarilgan | Naqd pul amallari |
| **Kassada bo'lishi kerak** | Boshlang'ich pul + naqd tushum + kiritilgan − chiqarilgan |

Smenada sinov rejimida urilgan cheklar bo'lsa, tepada sariq ogohlantirish chiqadi.

**Naqd pul kiritish yoki chiqarish.** **«Naqd pul kiritish / chiqarish»** → amal turi, summa va sabab (masalan «Inkassatsiya»,
«Mayda pul uchun»). Sabab majburiy. Kassada bor puldan ko'p chiqarib bo'lmaydi.

![Naqd pul chiqarish](img/kassa/21-naqd-pul-chiqarish.jpg)

**Smenani yopish.** **«Smenani yopish»** → kassadagi naqd pulni sanang va kiriting → **«Smenani yopish»**.

![Smenani yopish](img/kassa/22-smenani-yopish.jpg)

Kassa sanalgan summani hisobdagi bilan solishtiradi va farqni ko'rsatadi:

![Smena yopildi](img/kassa/25-smena-yopildi.jpg)

Farq bo'lsa, u serverga yuboriladi va mudirga boshqaruv panelida ogohlantirish bo'lib ko'rinadi. Yopilgan smenani qayta ochib
bo'lmaydi; keyingi sotuv uchun yangi smena ochiladi.

## 13. Oflayn rejim

Dorixona serveri bilan aloqa uzilsa (tarmoq, server kompyuteri o'chgan), kassa **sotishda davom etadi**.

![Oflayn rejim](img/kassa/26-oflayn-rejim.jpg)

- Yuqorida **«Oflayn · bloklashgacha N soat M daqiqa»** ko'rinadi.
- Cheklar kassaning o'zida saqlanadi. **«Navbatda: N»** — serverga hali yetib bormagan hodisalar (cheklar, smena amallari) soni.
- Aloqa tiklangach navbat o'zi yuboriladi. Kutmasdan yuborish uchun **«Sinxronlash»** ni bosing.
- Oflayn paytda kassa qoldiqni o'zidagi nusxa bo'yicha yuritadi va o'zi sotgan kodlarni eslab qoladi. Boshqa kassa xuddi shu paytda
  sotgan narsani u ko'rmaydi. Shunday ziddiyat bo'lsa (masalan bir kod ikki kassada sotilgan), server aloqa tiklangach uni aniqlaydi
  va mudirga ogohlantirish beradi.

**24 soat chegarasi.** Kassa aloqasiz 24 soatdan ortiq ishlay olmaydi (muddatni egasi **Sozlamalar → Qoidalar** da o'zgartirishi mumkin).
4 soat qolganda sariq ogohlantirish chiqadi, muddat tugagach kassa bloklanadi. Aloqa tiklanib sinxronlangach blok o'zi ochiladi.

## 14. Bloklar

Kassa sotmay qo'ysa, sabab ekran tepasidagi **qizil yo'lak**da yoziladi.

| Xabar | Sabab | Yechim |
|---|---|---|
| Kassa belgilangan muddatdan ortiq oflayn ishladi | 24 soat aloqa bo'lmagan | Tarmoqni tiklang, «Sinxronlash» ni bosing |
| Kompyuter vaqti orqaga surilgan | Kompyuter soati o'zgartirilgan | Vaqtni to'g'rilang va sinxronlang |
| Obuna to'lanmagan / Obuna to'xtatilgan | Dastur uchun obuna muddati tugagan yoki xizmat ko'rsatuvchi uni to'xtatgan | Dorixona rahbariyatiga xabar bering |
| Fiskal modul ulanmagan… | Kassa sinov rejimida emas va fiskal modul sozlanmagan | Chek urib bo'lmaydi. Xizmat ko'rsatuvchiga murojaat qiling |
| Lokal baza yaxlitligi buzilgan… Kassa bloklandi | Kassa bazasiga dasturdan tashqarida o'zgartirish kiritilgan | Blok o'zi ochilmaydi. Qo'llab-quvvatlash xizmatiga murojaat qiling |

Obuna to'xtatilganda:

![Obuna to'xtatilgan](img/kassa/24-obuna-toxtatilgan.jpg)

Obuna muddati yaqinlashganda yoki o'tganda, lekin sotuv hali ruxsat etilgan bo'lsa, sariq ogohlantirish ko'rinadi:

![Obuna ogohlantirishi](img/kassa/23-obuna-ogohlantirishi.jpg)

Fiskal modul ulanmagan (ishchi rejim, sinov emas). Savat to'ldirilsa ham **«To'lov»** ishlamaydi:

![Fiskal modul ulanmagan](img/kassa/27-fiskal-modul-ulanmagan.jpg)

## 15. Tezkor tugmalar

| Tugma | Amal |
|---|---|
| **F2** | Kursorni qidiruv maydoniga qaytarish |
| **F9** | To'lov oynasini ochish |
| **Enter** | Qidiruvda: tanlangan tovarni qo'shish; skanerda: kodni qabul qilish; to'lov va oynalarda: tasdiqlash |
| **↑ ↓** | Qidiruv natijalari bo'ylab yurish |
| **Esc** | Oynani yopish, qidiruvni tozalash |

## 16. Savollar

**Skanerlaganda «Shtrix-kod … bo'yicha tovar topilmadi» chiqdi.** Skaner ishlayapti, lekin bu shtrix-kod bazadagi hech bir tovarga
biriktirilmagan. Mudir boshqaruv panelida tovar kartochkasiga shu shtrix-kodni qo'shadi, keyin kassada «Sinxronlash» ni bosing.
Skaner kursor qidiruv maydonida bo'lmasa ham va klaviatura rus tilida bo'lsa ham kodni to'g'ri qabul qiladi.

**Skaner kodni o'qidi, lekin «Kod tanilmadi» chiqdi.** Kod shikastlangan yoki skaner DataMatrix (2D) kodlarni o'qimaydi. Qayta skanerlang; o'qilmasa
shu tovarning boshqa qadog'ini oling va shikastlangan qadoqni mudirga bering.

**Tovar qidiruvda bor, lekin «Qoldiq yo'q».** Savdo zalida sotuvga yaroqli qoldiq yo'q: tugagan, muddati o'tgan, bloklangan yoki
zaxira omborda turibdi. Omborchi uni savdo zaliga ko'chirishi kerak.

**Narxni kassada o'zgartira olamanmi?** Yo'q. Narx partiyaga boshqaruv panelida belgilanadi va kassaga sinxronlash orqali keladi.

**Xato urilgan chekni bekor qila olamanmi?** Chekni o'chirib bo'lmaydi. Qaytarish cheki uring (11-bo'lim).

**«Navbatda» soni kamaymayapti.** Server bilan aloqa yo'q. «Sinxronlash» ni bosing; xato matni aloqa holati ustiga sichqoncha
olib borilganda ko'rinadi. **«Rad etilgan: N»** chiqsa, server bu hodisani qabul qilmagan va mudirga ogohlantirish yuborgan — unga xabar bering.

**Dastur yopilib qoldi, chek urildimi?** Kassa har bir chekni to'lovdan oldin saqlaydi. Qayta ishga tushganda yakunlanmagan chekni
o'zi tugatadi yoki bekor qiladi. **«Qaytarish»** oynasida chek raqami bo'yicha tekshirib ko'ring.

## 17. Hali yo'q

Quyidagilar hali amalga oshirilmagan; ular ishlayotgandek ko'rinmasligi uchun shu yerda sanab o'tilgan:

- Fiskal modul bilan haqiqiy ishlash (chek fiskal emas).
- Pul qutisini ochish, chekda QR-kod va logotip; tarmoq va Bluetooth chek printerlari (hozir faqat USB printer, Windowsda).
- Chek printerini kassa ekranidan tanlash (hozir kassa uni o'zi topadi yoki sozlama orqali).
- Bank terminali va QR-to'lov bilan avtomatik bog'lanish.
- Ekranda chegirma kiritish, bonus va ijtimoiy karta.
- Boshqa kassada urilgan chek bo'yicha qaytarish.
- Elektron retseptni platformada tekshirish.
- Analoglarni alohida tugma bilan ko'rish (hozir xalqaro nom bo'yicha qidiruv orqali).
