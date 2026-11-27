# 2-qo'llanma. Boshqaruv paneli

**Kim uchun:** dorixona egasi, mudir, omborchi, buxgalter va kuzatuvchi.
**Qayerda ishlaydi:** dorixonadagi server kompyuterida. Shu tarmoqdagi istalgan kompyuterning brauzerida ochiladi
(namoyishda `http://127.0.0.1:3000`). Internet kerak emas: panel dorixona serverining o'zidan ochiladi.

Panel orqali ombor yuritiladi (kirim, ko'chirish, hisobdan chiqarish, qaytarish, inventarizatsiya), narxlar belgilanadi, savdo va
hisobotlar ko'riladi, xodimlar va kassalar boshqariladi.

Suratlar namoyish ma'lumotlarida olingan; tovar nomlari, narxlar va kodlar o'ylab topilgan.

## Mundarija

1. [Kirish va rollar](#1-kirish-va-rollar)
2. [Bosh sahifa](#2-bosh-sahifa)
3. [Asosiy tushunchalar](#3-asosiy-tushunchalar)
4. [Kirim](#4-kirim)
5. [EHF (Didox) orqali kirim](#5-ehf-orqali-kirim)
6. [Qoldiq va narxlar](#6-qoldiq-va-narxlar)
7. [Ko'chirish, hisobdan chiqarish, yetkazib beruvchiga qaytarish](#7-ombor-hujjatlari)
8. [Inventarizatsiya](#8-inventarizatsiya)
9. [Cheklar](#9-cheklar)
10. [Hisobotlar](#10-hisobotlar)
11. [Tovarlar va kontragentlar](#11-malumotnomalar)
12. [Ogohlantirishlar va harakatlar jurnali](#12-nazorat)
13. [Sozlamalar](#13-sozlamalar)
14. [Obuna va markaziy server bilan aloqa](#14-obuna-va-ulanish)
15. [Ko'p so'raladigan savollar](#15-savollar)
16. [Hali yo'q imkoniyatlar](#16-hali-yoq)

---

## 1. Kirish va rollar

Login va parolni kiriting. Besh marta xato kiritilsa, hisob 15 daqiqaga bloklanadi.

![Kirish](img/panel/01-kirish.jpg)

Chap menyuda faqat rolingizga ruxsat etilgan bo'limlar ko'rinadi.

| Rol | Nima qila oladi |
|---|---|
| **Egasi** | Hammasi, jumladan filiallar, kassalar, foydalanuvchilar, qoidalar, markaziy serverga ulanish |
| **Mudir** | Egasi kabi, faqat «Sozlamalar» bo'limisiz: ombor, narxlar, seriyani bloklash, savdo, hisobotlar, jurnal |
| **Omborchi** | Tovar kartochkalari, kirim, ko'chirish, hisobdan chiqarish, qaytarish, inventarizatsiya, EHF. Narxni o'zgartira olmaydi, hisobot va cheklarni ko'rmaydi |
| **Buxgalter** | Ko'rish: tovarlar, qoldiq, cheklar, hisobotlar, EHF, harakatlar jurnali |
| **Provizor-kassir** | Kassada ishlaydi; panelda tovarlar, qoldiq va cheklarni ko'radi |
| **Faqat ko'ruvchi** | Tovarlar, qoldiq, cheklar, hisobotlarni ko'radi, hech narsani o'zgartira olmaydi |

Foydalanuvchi bitta filialga biriktirilgan bo'lsa, faqat shu filial hujjatlari va qoldig'ini ko'radi.

Omborchi ko'rinishi (menyuda savdo va sozlamalar yo'q):

![Omborchi ko'rinishi](img/panel/52-omborchi-korinishi.jpg)

## 2. Bosh sahifa

![Bosh sahifa](img/panel/02-bosh-sahifa.jpg)

- **Bugungi tushum** — bugungi sotuvlar minus qaytarishlar va cheklar soni.
- **Qoldiq** — barcha joylardagi tovar sotuv narxida.
- **Muddati o'tgan / 30 kun / 90 kun** — shu muddatlardagi partiyalar soni. «Partiyalarni ko'rish» qoldiq sahifasiga olib o'tadi.
- **Ochiq ogohlantirishlar** — ko'rib chiqilmagan ogohlantirishlar, ulardan nechtasi kritik, nechta qoralama hujjat bor.
- **So'nggi ogohlantirishlar** — oxirgi 8 tasi.

Sinov rejimida urilgan cheklar bo'lsa, tepada sariq eslatma chiqadi: ular fiskal chek emas.

## 3. Asosiy tushunchalar

**Partiya.** Hisob tovar bo'yicha emas, partiya bo'yicha yuritiladi. Partiya — bitta kirim qatoridan kelgan tovar: seriya, yaroqlilik muddati,
baza narx, kirim narxi va sotuv narxi bilan. Bitta dorining bir nechta partiyasi turli narx va muddatda bo'lishi mumkin.

**Joy.** Har bir filialda tovar joylarda turadi: **Savdo zali** (kassa shu yerdan sotadi), **Zaxira ombor**, **Karantin** (xaridordan
qaytgan tovar), **Sovutgich**. Qoldiq «qaysi partiyadan, qaysi joyda, nechta» deb yuritiladi.

**Miqdor.** Qadoq va birlikda ko'rsatiladi: «3 qadoq 4 tabletka». Kirim butun qadoqlarda qilinadi; bo'lib sotish kassada.

**Hujjat holatlari.** Har bir ombor hujjati uch holatdan birida bo'ladi:

| Holat | Ma'nosi |
|---|---|
| **Qoralama** | Tahrirlash mumkin. Qoldiqqa ta'sir qilmaydi |
| **O'tkazilgan** | Qoldiq o'zgargan. Tahrirlab bo'lmaydi |
| **Bekor qilingan** | Kuchga ega emas |

Qoldiqni qo'lda o'zgartirib bo'lmaydi: u faqat o'tkazilgan hujjatlar va cheklardan hosil bo'ladi. Shuning uchun har bir o'zgarishning
kim tomonidan va qaysi hujjat bilan qilingani doim ma'lum.

**Markirovka kodi.** Markirovkalangan dorining har bir qadog'ida noyob DataMatrix kod bor. U kirimda kiritiladi, sotuvda skanerlanadi
va bitta kod faqat bir marta sotiladi.

## 4. Kirim

Menyu: **Kirim**. Ro'yxatda raqam, sana, holat, yetkazib beruvchi, manba (qo'lda yoki EHF), qatorlar soni va summa ko'rinadi.

![Kirim ro'yxati](img/panel/03-kirim-royxati.jpg)

### 4.1. Yangi kirim

**«Yangi hujjat»** tugmasini bosing.

1. **Sana**, **Qabul qiluvchi joy** (odatda zaxira ombor), **Yetkazib beruvchi**, uning hujjati raqami va sanasini to'ldiring.
2. **Tovar qo'shish** maydoniga nom, MNN yoki shtrix-kodni yozing va ro'yxatdan tanlang.

![Tovar qidirish](img/panel/08-kirim-tovar-qidirish.jpg)

3. Har bir qatorda to'ldiring:
   - **Seriya** — qadoqdagi seriya raqami.
   - **Yaroqlilik muddati** — majburiy. EHFda bu maydon yo'q, shuning uchun uni doim qadoqdan tekshiring.
   - **Miqdor** — qadoqlarda.
   - **Baza narx (QQSsiz)** — ishlab chiqaruvchi yoki import narxi. Retsept dorilarida ustama chegarasi shundan hisoblanadi.
   - **Kirim narxi (QQS bilan)** — bitta qadoq uchun siz to'lagan narx.
   - **Sotuv narxi** — bitta qadoq uchun chakana narx.
   - **Kodlar** — markirovkalangan tovarda (4.3-bo'lim).

### 4.2. Sotuv narxi va chegaralar

Narxni o'zingiz kiritishingiz yoki **«Hisobla»** tugmasini bosishingiz mumkin. «Hisobla» kirim narxiga standart ustamani qo'shadi,
yaxlitlaydi va chegaradan oshirmaydi.

Narx ostida tizim ko'rsatadi:

- **Chegara** — ruxsat etilgan eng yuqori narx (faqat retsept dorilarida).
- **Ustama** — baza narxga nisbatan haqiqiy ustama foizi.
- Qizil yozuv — narx qoidaga zid.

![Narx chegarasidan oshgan](img/panel/09-kirim-narx-chegarasi.jpg)

Suratda retsept dorisiga 90 000 so'm kiritilgan, chegara esa 83 328 so'm (baza narx 62 000 × 1,2 ustama × 1,12 QQS). «Hisobla» bosilgach:

![Narx hisoblangan](img/panel/10-kirim-narx-hisoblangan.jpg)

Narx qoidalari:

| Tovar | Qoida |
|---|---|
| Retsept bo'yicha dori | Chakana ustama baza narxdan 20% dan oshmaydi; narx referent narxdan ham oshmaydi (tovar kartochkasida ko'rsatilgan bo'lsa) |
| Retseptsiz dori, tibbiy buyum | Narx erkin, lekin kirim narxidan past bo'lmaydi |

Foizlar va yaxlitlash qadami **Sozlamalar → Qoidalar** da (13.4-bo'lim).

### 4.3. Markirovka kodlari

Markirovkalangan tovar qatorida **Kodlar** ustunidagi tugma «kiritilgan / kerakli» sonini ko'rsatadi, masalan `0 / 10`. Uni bosing.

![Markirovka kodlari](img/panel/05-markirovka-kodlari.jpg)

Kursor matn maydonida turganda har bir qadoqning DataMatrix kodini skanerlang: skaner har bir kodni yangi qatorga yozadi. Tepada
kodlar soni qadoqlar soniga tengligi va o'qilmagan kodlar bor-yo'qligi ko'rinadi. **«Saqlash»**.

Kodda yaroqlilik muddati bo'lsa va qatorda hali kiritilmagan bo'lsa, muddat avtomatik to'ldiriladi.

### 4.4. Saqlash va o'tkazish

- **«Saqlash»** — qoralama saqlanadi. Keyinroq davom ettirish mumkin.
- **«O'tkazish»** — hujjat tekshiriladi va qoldiqqa kiritiladi: partiyalar yaratiladi, kodlar ro'yxatga olinadi.

![Kirim qoralamasi](img/panel/06-kirim-qoralama.jpg)

Xato bo'lsa, hujjat o'tkazilmaydi va barcha sabablar ekran pastida ko'rsatiladi:

![O'tkazishdagi xatolar](img/panel/07-kirim-xatolari.jpg)

| Xabar | Yechim |
|---|---|
| yaroqlilik muddati kiritilmagan / seriya kiritilmagan | Qatorni to'ldiring |
| yaroqlilik muddati o'tgan tovar kirim qilinmaydi | Bunday tovarni qabul qilmang |
| kirim narxi kiritilmagan / sotuv narxi belgilanmagan | Narxlarni kiriting |
| Retsept dorisiga chakana ustama 20% dan oshmasligi kerak | Narxni kamaytiring yoki «Hisobla» ni bosing |
| Narx referent (chegaraviy) narxdan yuqori | Narxni referent narxgacha tushiring |
| Narx kirim narxidan past | Narxni ko'taring (mudir asos bilan ruxsat bera oladi) |
| markirovka kodlari soni qadoqlar soniga teng emas | Yetishmagan qadoqlarni skanerlang |
| kod boshqa tovarga tegishli | Kod shu qator tovarining shtrix-kodiga mos emas. Qadoqni tekshiring |
| koddagi muddat qatordagidan farq qiladi | Yaroqlilik muddatini to'g'rilang |
| N ta markirovka kodi avval kirim qilingan | Bu qadoqlar allaqachon omborda. Ikki marta kirim qilinmoqda |
| Yetkazib beruvchi ko'rsatilmagan | Yetkazib beruvchini tanlang |

Yaroqlilik muddati 90 kundan kam tovar kirim qilinsa, hujjat o'tkaziladi, lekin mudirga ogohlantirish yaratiladi.

O'tkazilgan kirim:

![O'tkazilgan kirim](img/panel/04-kirim-otkazilgan.jpg)

### 4.5. Kirimni bekor qilish

- **Qoralama** — «Bekor qilish» tugmasi bilan.
- **O'tkazilgan kirim** — faqat shu kirim partiyalaridan hali hech narsa sotilmagan, ko'chirilmagan yoki chiqarilmagan bo'lsa. Aks holda
  tizim rad etadi; bunday holda tovarni yetkazib beruvchiga qaytarish yoki hisobdan chiqarish hujjatini rasmiylashtiring.

## 5. EHF orqali kirim

Menyu: **EHF (Didox)**. Yetkazib beruvchining elektron hisob-fakturasi asosida kirim qoralamasi yaratiladi: tovar, seriya, miqdor,
narxlar va markirovka kodlari hujjatdan olinadi.

![EHF ro'yxati](img/panel/11-ehf-royxati.jpg)

> **Holati.** Didox bilan avtomatik almashinuv qoralama: xizmat ko'rsatuvchi Didox bilan hamkorlik tokenini olmaguncha haqiqiy muhitda
> sinalmagan. Hozir ishlaydigan yo'l — hujjat faylini qo'lda yuklash. Hujjatni imzolash (E-IMZO) bu dasturda yo'q: uni tovarni
> fakt bo'yicha qabul qilgach Didox kabinetida bajarasiz.

### 5.1. Hujjatni yuklash

**«JSON faylni yuklash»** — operator kabinetidan yuklab olingan hujjat faylini tanlang yoki matnini joylang.

![JSON yuklash](img/panel/14-ehf-json-yuklash.jpg)

**«Operatordan yuklash (30 kun)»** — Didox ulangan bo'lsa, oxirgi 30 kunlik kiruvchi hujjatlarni tortadi.

### 5.2. Qatorlarni tovarga bog'lash

Hujjatni oching. Har bir qator qarshisida u qaysi tovar kartochkasiga mos kelgani ko'rsatiladi: shtrix-kod bo'yicha, MXIK bo'yicha yoki
avval eslab qolingan bog'lanish bo'yicha.

![EHF hujjati](img/panel/12-ehf-hujjati.jpg)

Mos kelmagan qatorda **«Bog'lash»** ni bosing, tovarni qidiring va tanlang. Bog'lanish eslab qolinadi: shu yetkazib beruvchining keyingi
hujjatlarida bu tovar o'zi topiladi.

![Tovarga bog'lash](img/panel/13-ehf-tovarga-boglash.jpg)

Mos tovar bo'lmasa, avval **Tovarlar** bo'limida kartochka yarating.

### 5.3. Kirim qoralamasini yaratish

Barcha qatorlar bog'langach, pastda joyni tanlang va **«Kirim qoralamasini yaratish»** ni bosing. Kirim hujjati ochiladi («EHF asosida»
belgisi bilan). Endi:

1. Tovarni fakt bo'yicha sanang.
2. Yaroqlilik muddatini tekshiring (koddan olinmagan qatorlarda qo'lda kiriting).
3. Sotuv narxlarini belgilang.
4. Kodlarni tekshiring.
5. **«O'tkazish»**.

Bitta EHF bo'yicha ikkinchi kirim yaratib bo'lmaydi (birinchisi bekor qilinmaguncha).

### 5.4. Didox ulanishi

Faqat egasi: **«Ulanish sozlamalari»**. API manzili, hamkorlik tokeni va foydalanuvchi tokeni kiritiladi. Tokenlar shifrlangan holda
saqlanadi va qayta ko'rsatilmaydi.

![Didox ulanishi](img/panel/15-ehf-didox-ulanishi.jpg)

## 6. Qoldiq va narxlar

Menyu: **Qoldiq va narxlar**. Har bir qator — bitta partiyaning bitta joydagi qoldig'i.

![Qoldiq](img/panel/16-qoldiq.jpg)

Filtrlar: qidiruv (tovar, MNN, seriya), joy, yaroqlilik muddati (o'tgan, 30/60/90 kun ichida tugaydigan).

![Muddati yaqin partiyalar](img/panel/17-qoldiq-muddati-yaqin.jpg)

Belgilar: **Muddati o'tgan** va qizil «N kun» — 30 kungacha; sariq — 90 kungacha; **Bloklangan** — seriya sotuvdan olingan;
qizil manfiy son — qoldiq manfiy (12.1-bo'limga qarang). Markirovkalangan tovarda qoldiq ostida omborda turgan kodlar soni ko'rinadi.

### 6.1. Partiya oynasi

Qatorni bosing.

![Partiya: narx va harakatlar](img/panel/18-partiya-narx-va-harakatlar.jpg)

**Sotuv narxini o'zgartirish** (mudir, egasi). Yangi narx va sababni kiriting. Tizim narxni 4.2-bo'limdagi qoidalar bo'yicha tekshiradi.
Kirim narxidan past narx faqat sabab ko'rsatilganda qabul qilinadi. Har bir o'zgarish narx tarixiga va jurnalga yoziladi; kassalar yangi
narxni keyingi sinxronlashda (yarim daqiqa ichida) oladi.

**Harakatlar.** Partiya bo'yicha barcha kirim, sotuv, ko'chirish va chiqimlar: qachon, qaysi hujjat bilan, kim.

### 6.2. Seriyani bloklash

Regulyator xati yoki sifat muammosi bo'lsa, seriyani sotuvdan oling: partiya oynasida sababni yozing va **«Bloklash»**.

![Bloklangan seriya](img/panel/19-bloklangan-seriya.jpg)

Blok shu tovarning shu seriyadagi **barcha** partiyalariga, barcha joylarda qo'llanadi. Kassalar keyingi sinxronlashda bu seriyani
sotishni to'xtatadi. Blokni olib tashlash: **«Blokni olib tashlash»**.

## 7. Ombor hujjatlari

Uchala hujjat bir xil ishlaydi: joyni tanlaysiz, shu joydagi partiyalarni qo'shasiz, miqdorni kiritasiz, o'tkazasiz.

Partiya qo'shish: **«Partiya qo'shish»** maydoniga tovar nomi yoki seriyani yozing. Ro'yxatda faqat tanlangan joydagi partiyalar,
muddati va qoldig'i bilan chiqadi.

![Partiya tanlash](img/panel/22-kochirish-partiya-tanlash.jpg)

Miqdor qadoq va birlikda kiritiladi. Markirovkalangan tovarda **Kodlar** tugmasi orqali aynan chiqarilayotgan qadoqlarning kodlarini
skanerlang. Qoldiqdan ko'p miqdor o'tkazilmaydi.

### 7.1. Ko'chirish

Menyu: **Ko'chirish**. Tovarni bir joydan boshqasiga o'tkazadi: zaxiradan savdo zaliga, sovutgichga, boshqa filialga.

![Ko'chirish ro'yxati](img/panel/20-kochirish-royxati.jpg)

![Ko'chirish qoralamasi](img/panel/21-kochirish-qoralama.jpg)

**Qayerdan** va **Qayerga** joylarini tanlang. Markirovkalangan tovar butun qadoqlarda va kodlari bilan ko'chiriladi. Kassa faqat o'z
savdo zalidagi tovarni ko'radi, shuning uchun zaxiradagi tovar sotuvga chiqishi uchun uni savdo zaliga ko'chirish shart.

### 7.2. Hisobdan chiqarish

Menyu: **Hisobdan chiqarish**. Muddati o'tgan, shikastlangan yoki xaridordan qaytgan tovar uchun.

![Hisobdan chiqarish ro'yxati](img/panel/23-hisobdan-chiqarish-royxati.jpg)

![Hisobdan chiqarish hujjati](img/panel/24-hisobdan-chiqarish-hujjati.jpg)

**Sabab** majburiy (masalan dalolatnoma raqami). Kodlar «hisobdan chiqarilgan» holatiga o'tadi va qayta sotilmaydi.

Xaridordan qaytgan tovar **Karantin** joyida turadi. Uni ko'rish uchun qoldiq sahifasida joy filtrini «Karantin» ga qo'ying; hisobdan
chiqarishda joy sifatida karantinni tanlang.

### 7.3. Yetkazib beruvchiga qaytarish

Menyu: **Yetkazib beruvchiga qaytarish**. Yetkazib beruvchini tanlash majburiy.

![Qaytarish ro'yxati](img/panel/25-qaytarish-royxati.jpg)

![Qaytarish hujjati](img/panel/26-qaytarish-hujjati.jpg)

> Chiquvchi EHF (qaytarish hisob-fakturasi) bu dasturda hali yaratilmaydi: uni Didox kabinetida alohida rasmiylashtirasiz.

O'tkazilgan ko'chirish, hisobdan chiqarish va qaytarish hujjatini bekor qilib bo'lmaydi. Xato bo'lsa, teskari hujjat rasmiylashtiring.

## 8. Inventarizatsiya

Menyu: **Inventarizatsiya**.

![Inventarizatsiya ro'yxati](img/panel/27-inventarizatsiya-royxati.jpg)

### 8.1. Boshlash

**«Inventarizatsiyani boshlash»** → joyni va qamrovni tanlang:

- **To'liq** — joydagi barcha tovar.
- **Faqat predmet-miqdoriy hisobdagi dorilar** — nazoratdagi dorilar (giyohvandlik, psixotrop, kuchli ta'sir qiluvchi).

![Inventarizatsiyani boshlash](img/panel/28-inventarizatsiyani-boshlash.jpg)

Tizim joydagi qoldiqning shu paytdagi «surati»ni oladi va hujjat qatorlariga yozadi. **Savdo to'xtatilmaydi.**

### 8.2. Sanoq

Har bir partiya qatorida **Hisobda** ustuni suratdagi miqdorni ko'rsatadi. **Sanoq** ustuniga fakt bo'yicha sanalgan miqdorni kiriting
(qadoq va birlik). **Farq** ustuni ortiqcha (ko'k) yoki kamomadni (qizil) ko'rsatadi. Sanoq uzoq davom etsa, **«Saqlash»** bilan
saqlab boring.

![Sanoq](img/panel/30-inventarizatsiya-sanoq.jpg)

### 8.3. O'tkazish

**«O'tkazish»** bosilganda farqlar qoldiqqa kiritiladi: ortiqcha qo'shiladi, kamomad ayriladi.

![Inventarizatsiya natijasi](img/panel/29-inventarizatsiya-natijasi.jpg)

Farq sanoq **boshidagi** qoldiqqa nisbatan hisoblanadi. Sanoq davomida kassada sotilgan tovar o'z-o'zidan hisobga olingan bo'ladi,
shuning uchun tovarni sanayotganda shu partiyadan sotuv bo'lgan bo'lsa, sanalgan songa sotilganini qo'shib kiriting yoki shu
javonni sanash vaqtida undan sotmang.

> Hozir sanoq miqdor bo'yicha. Har bir qadoqni DataMatrix kodi bilan sanash va telefon orqali sanoq hali yo'q.

## 9. Cheklar

Menyu: **Cheklar**. Kassalardan kelgan barcha sotuv va qaytarish cheklari. Davrni tanlang.

![Cheklar](img/panel/31-cheklar.jpg)

Ustunlar: raqam, vaqt, tur (sotuv yoki **Qaytarish**), kassa va kassir, to'lov turi, summa, fiskal holat. **oflayn** belgisi chek
aloqa bo'lmaganda urilganini bildiradi. Fiskal holat **«Fiskal emas (sinov)»** — chek sinov rejimida urilgan.

Qatorni bosing — chek tafsiloti: tovarlar, seriya va muddat, miqdor, narx, chegirma, QQS, retsept raqami, markirovka kodlari soni,
to'lovlar va RRN.

![Chek tafsiloti](img/panel/33-chek-tafsiloti.jpg)

![Qaytarish cheki](img/panel/32-qaytarish-cheki.jpg)

Cheklar panelda o'zgartirilmaydi va o'chirilmaydi.

## 10. Hisobotlar

Menyu: **Hisobotlar** (mudir, egasi, buxgalter, kuzatuvchi). To'rtta yorliq; davr tepada tanlanadi.

**Savdo.** Kunlar bo'yicha cheklar soni, sotuv, qaytarishlar, sof tushum, QQS va fiskal bo'lmagan cheklar soni. Pastda to'lov turlari
bo'yicha tushum (naqd, karta turlari, QR).

![Savdo hisoboti](img/panel/34-hisobot-savdo.jpg)

**Yalpi foyda.** Tovarlar bo'yicha sotilgan miqdor, tushum, tannarx (kirim narxida), yalpi foyda va rentabellik.

![Yalpi foyda](img/panel/35-hisobot-yalpi-foyda.jpg)

**Minimal qoldiqdan past.** Sotuvga yaroqli qoldig'i tovar kartochkasidagi minimal qoldiqdan kam tovarlar. Buyurtma uchun asos.

![Minimal qoldiq](img/panel/36-hisobot-minimal-qoldiq.jpg)

**Predmet-miqdoriy hisob.** Nazoratdagi dorilar bo'yicha partiyama-partiya: davr boshidagi qoldiq, kirim, chiqim, davr oxiridagi qoldiq.

![Predmet-miqdoriy hisob](img/panel/37-hisobot-pmh.jpg)

Hisobotlar tarifga kiradigan qo'shimcha bo'lim. Tarifda bo'lmasa, menyuda ko'rinmaydi.

## 11. Ma'lumotnomalar

### 11.1. Tovarlar

Menyu: **Tovarlar**. Qidiruv nom, MNN, MXIK yoki shtrix-kod bo'yicha.

![Tovarlar](img/panel/38-tovarlar.jpg)

Belgilar: **Rx** — retsept bo'yicha; **Markirovka**; **PMH** — predmet-miqdoriy hisobda; **Sovuq** — maxsus saqlash sharoiti;
MXIK ustunida **yo'q** — kod kiritilmagan (fiskal chek uchun to'ldirish shart).

Qatorni bosing yoki **«Yangi tovar»**.

![Tovar kartochkasi](img/panel/39-tovar-kartochkasi.jpg)

| Maydon | Izoh |
|---|---|
| Savdo nomi, MNN, shakl, doza, ishlab chiqaruvchi, mamlakat | Kassada qidiruv savdo nomi va MNN bo'yicha ishlaydi |
| MXIK kodi | 17 raqam. Chekda ko'rsatiladi |
| Qadoq kodi | Soliq tasnifidagi qadoq kodi |
| QQS stavkasi | 12% yoki QQSsiz |
| Referent narx | Retsept dorisi uchun chegaraviy narx (bitta qadoq) |
| Qadoqdagi birliklar soni | Masalan 20 tabletka. **Tovar bo'yicha harakat bo'lgach o'zgartirib bo'lmaydi** |
| Birlik nomi | tabletka, kapsula, ampula, dona… |
| Minimal qoldiq | Shundan kamaysa «Minimal qoldiqdan past» hisobotiga tushadi |
| Saqlash sharoiti | Xona harorati, salqin joy, sovutgich, muzlatgich |
| Retsept bo'yicha beriladi | Kassada retsept so'raladi, narx chegarasi qo'llanadi |
| Majburiy markirovka | Kirimda va sotuvda DataMatrix kod talab qilinadi |
| Qadoqni bo'lib sotish mumkin | Kassada donalab sotishga ruxsat |
| Predmet-miqdoriy hisob | Giyohvandlik, psixotrop, kuchli ta'sir qiluvchi |
| Shtrix-kodlar | Har biri yangi qatorda. Bitta shtrix-kod faqat bitta tovarga biriktiriladi |
| Faol | O'chirilsa, tovar kassada va tanlagichlarda ko'rinmaydi |

![Yangi tovar](img/panel/40-yangi-tovar.jpg)

Tovarni o'chirib bo'lmaydi, faqat faolsiz qilish mumkin: u bo'yicha tarix saqlanib qoladi.

### 11.2. Kontragentlar

Menyu: **Kontragentlar** — yetkazib beruvchilar.

![Kontragentlar](img/panel/41-kontragentlar.jpg)

![Kontragent](img/panel/42-kontragent.jpg)

Nomi va STIR (9 raqam) yoki JShShIR (14 raqam) majburiy. EHF orqali kirim yaratilganda yetkazib beruvchi STIR bo'yicha topiladi,
bo'lmasa o'zi yaratiladi.

## 12. Nazorat

### 12.1. Ogohlantirishlar

Menyu: **Ogohlantirishlar**. Tizim e'tibor talab qiladigan holatlarni shu yerga yozadi. Ko'rib chiqilgach **«Ko'rib chiqildi»** ni bosing.

![Ogohlantirishlar](img/panel/43-ogohlantirishlar.jpg)

| Tur | Ma'nosi | Nima qilish kerak |
|---|---|---|
| `SHORT_EXPIRY_RECEIVED` | Yaroqlilik muddati qisqa tovar kirim qilingan | Tezroq sotish yoki qaytarish choralarini ko'ring |
| `NEGATIVE_STOCK` | Sotuvdan keyin qoldiq manfiy bo'lgan | Ikki kassa bir partiyadan oflayn sotgan yoki kirim kiritilmagan. Inventarizatsiya qiling |
| `MARKING_DOUBLE_SALE` | Bitta markirovka kodi ikki marta sotilgan | Cheklarni solishtiring; odatda kassalardan biri oflayn bo'lgan |
| `MARKING_MISSING` | Markirovkalangan tovar kodsiz sotilgan | Kassirdan sababini aniqlang |
| `MARKING_UNKNOWN` | Kirim qilinmagan kod sotilgan | Kirim hujjatini tekshiring |
| `EXPIRED_SOLD` / `BLOCKED_SOLD` | Muddati o'tgan yoki bloklangan partiya sotilgan | Kassa uzoq oflayn bo'lgan. Xaridor bilan bog'lanish choralarini ko'ring |
| `PRICE_OVER_LIMIT` | Narx chegaradan yuqori sotilgan | Narxni to'g'rilang |
| `RX_WITHOUT_PRESCRIPTION` | Retsept dorisi retsept ma'lumotisiz sotilgan | Kassir bilan gaplashing |
| `TOTAL_MISMATCH` | Chek summalari server hisobi bilan mos kelmagan | Xizmat ko'rsatuvchiga xabar bering |
| `CASH_DISCREPANCY` | Smena yopilganda kassadagi pul hisobdan farq qilgan | Kassir bilan aniqlang |
| `REFUND_EXCEEDS_SALE` | Sotilganidan ko'p qaytarilgan | Cheklarni tekshiring |
| `POS_EVENT_REJECTED` | Kassadan kelgan yozuv qabul qilinmagan | Xizmat ko'rsatuvchiga xabar bering; yozuv ogohlantirish ichida saqlangan |

Muhim: kassada urilgan chek serverda hech qachon rad etilmaydi, chunki dori allaqachon berilgan. Nomuvofiqlik bo'lsa, chek qayd
qilinadi va shu yerda ogohlantirish paydo bo'ladi.

### 12.2. Harakatlar jurnali

Menyu: **Harakatlar jurnali** (egasi, mudir, buxgalter). Kim, qachon, nima qilgani: kirish, hujjat yaratish va o'tkazish, narx o'zgarishi,
seriyani bloklash, foydalanuvchi va sozlama o'zgarishlari. Jurnalni o'zgartirib yoki o'chirib bo'lmaydi.

![Harakatlar jurnali](img/panel/44-harakatlar-jurnali.jpg)

## 13. Sozlamalar

Menyu: **Sozlamalar** (faqat egasi). Besh yorliq.

### 13.1. Foydalanuvchilar

![Foydalanuvchilar](img/panel/45-foydalanuvchilar.jpg)

**«Yangi foydalanuvchi»**: F.I.Sh., login (lotin harflari va raqamlar), parol, rol, filial.

![Yangi foydalanuvchi](img/panel/46-yangi-foydalanuvchi.jpg)

- Parol: kassir uchun kamida 6, mudir va egasi uchun kamida 8 belgi.
- Filial tanlansa, xodim faqat shu filialda ishlaydi; «Barcha filiallar» — cheklovsiz.
- Ishdan ketgan xodimni o'chirmang, **Faol** belgisini olib tashlang: tarixi saqlanadi, kira olmaydi.
- Parolni almashtirish: foydalanuvchini oching va yangi parol kiriting.

Kassirlar ro'yxati va parollari kassalarga keyingi sinxronlashda yetib boradi.

### 13.2. Kassalar

![Kassalar](img/panel/47-kassalar.jpg)

**«Yangi kassa»**: nomi, filial, **sotadigan joy** (kassa faqat shu joydagi qoldiqni ko'radi) va **qaytgan tovar joyi** (karantin).

![Yangi kassa](img/panel/48-yangi-kassa.jpg)

**«Faollashtirish kodi»** — kassa kompyuterini bog'lash uchun bir martalik kod (30 daqiqa). Oyna yopilgach kod qayta ko'rsatilmaydi.

![Faollashtirish kodi](img/panel/53-kassa-faollashtirish-kodi.jpg)

Faollashtirilgan kassaga yangi kod berilsa, uning joriy ulanishi bekor bo'ladi (masalan kompyuter almashtirilganda yoki o'g'irlanganda).
**«O'chirish»** kassani vaqtincha to'xtatadi. Ustunlar oxirgi aloqa vaqti va kassa dasturi versiyasini ko'rsatadi.

Kassalar soni tarif bilan cheklangan.

### 13.3. Filiallar va joylar

![Filiallar va joylar](img/panel/49-filiallar-va-joylar.jpg)

**«Yangi filial»** — nom va manzil (manzil chekda hisob-kitob manzili sifatida chiqadi). Filial bilan birga uchta joy yaratiladi:
savdo zali, zaxira ombor, karantin. Bir nechta filial tarifga kiradigan qo'shimcha imkoniyat.

**«Yangi joy»** — masalan sovutgich yoki ikkinchi ombor.

![Yangi joy](img/panel/50-yangi-joy.jpg)

### 13.4. Qoidalar

Qonunchilikka bog'liq qiymatlar. O'zgartirishdan oldin huquqshunos yoki buxgalter bilan maslahatlashing: har bir o'zgarish jurnalga
yoziladi va kassalarga keyingi sinxronlashda yetib boradi.

![Qoidalar](img/panel/51-qoidalar.jpg)

| Qoida | Standart | Izoh |
|---|---|---|
| Retsept dorilariga chakana ustama chegarasi | 20% | Baza narxdan |
| Narx taklifi uchun standart ustama | 20% | «Hisobla» tugmasi uchun |
| Narxni yaxlitlash qadami | 100 so'm | |
| Referent narx QQSni o'z ichiga oladi | Ha | |
| Kirim narxidan past sotishga ruxsat | Yo'q | |
| Retsept dorisini retseptsiz sotish | Taqiqlash | Yoki faqat ogohlantirish, yoki tekshirmaslik |
| Kassir bera oladigan chegirma | 10% | |
| Muddat ogohlantirishi | 30 kun | Kassada sariq ogohlantirish |
| Oflayn ish chegarasi | 24 soat | Operator talabi. Undan keyin kassa bloklanadi |
| Bloklashdan oldin ogohlantirish | 4 soat | |
| Markirovkalangan tovarni kodsiz sotishni taqiqlash | Ha | |
| Qisqa muddat ogohlantirishi (kirim) | 90 kun | |
| Kirimda har bir qadoq kodi majburiy | Ha | |

## 14. Obuna va ulanish

**Sozlamalar → Obuna va ulanish**.

### 14.1. Markaziy serverga ulash

Dastur xizmat ko'rsatuvchining markaziy serveriga bir marta ulanadi. Xizmat ko'rsatuvchidan **ulash kodi** va **server manzili**ni oling,
kiriting va **«Ulash»** ni bosing. Dasturdagi tashkilot STIR i shartnomadagi bilan bir xil bo'lishi kerak.

![Markazga ulanmagan](img/panel/60-markazga-ulanmagan.jpg)

Ulangach:

![Obuna va ulanish](img/panel/61-obuna-va-ulanish.jpg)

- **Obuna** — holat, tarif, to'langan muddat, kassalar va filiallar chegarasi, qo'shimcha modullar.
- **Markaziy server bilan aloqa** — manzil, oxirgi aloqa vaqti. Dastur har daqiqada o'zi bog'lanadi; **«Hozir sinxronlash»** kutmasdan bog'laydi
  (masalan to'lov qilganingizdan keyin).
- Markaziy serverga dastur holati va ma'lumotlaringizning zaxira nusxasi yuborib turiladi.

**Internet bo'lmasa** dastur ishlashda davom etadi. Obuna muddati kompyuter soatiga qarab hisoblanadi. Aloqa tiklangach hammasi o'zi yuboriladi.
Markaziy server bilan 30 kundan ortiq aloqa bo'lmasa, dastur cheklangan rejimga o'tadi.

### 14.2. Obuna bosqichlari

To'lov kechiksa, dastur birdaniga to'xtamaydi.

| Bosqich | Qachon | Nima ishlaydi |
|---|---|---|
| **Faol** | To'langan muddat ichida | Hammasi. Oxirgi 7 kunda sariq eslatma |
| **Imtiyozli davr** | Muddat tugagach bir necha kun (odatda 5) | Hammasi. Qizil eslatma |
| **Cheklangan** | Keyingi kunlar (odatda 10) | Sotuv, ko'chirish, hisobdan chiqarish, inventarizatsiya ishlaydi. **Yopiladi:** yangi kirim, EHF, hisobotlar |
| **To'xtatilgan** | Undan keyin, yoki xizmat ko'rsatuvchi qo'lda to'xtatsa | Sotuv va o'zgartirishlar to'xtaydi. Ko'rish va yuklab olish ochiq |

Muddat yaqinlashganda har bir sahifa tepasida eslatma chiqadi:

![Obuna eslatmasi](img/panel/62-obuna-ogohlantirish.jpg)

Cheklangan bosqichda yopiq amal bajarilsa, sabab ko'rsatiladi:

![Cheklangan bosqich](img/panel/63-obuna-cheklangan.jpg)

To'xtatilgan bosqich:

![To'xtatilgan obuna](img/panel/64-obuna-toxtatilgan.jpg)

To'lovdan keyin xizmat ko'rsatuvchi uni qayd qiladi va dastur bir daqiqa ichida o'zi tiklanadi. Kutmaslik uchun **«Hozir sinxronlash»**.

### 14.3. Ma'lumotni yuklab olish

Ma'lumotlaringiz sizniki. Obuna holatidan qat'i nazar, ularni istalgan payt yuklab olishingiz mumkin: **Tovarlar**, **Qoldiq**,
**Cheklar** (davr bo'yicha). Fayllar CSV formatida, Excel'da ochiladi.

## 15. Savollar

**Kirim o'tkazildi, lekin kassada tovar yo'q.** Kassa faqat o'z savdo zalini ko'radi. Kirim zaxira omborga qilingan bo'lsa, tovarni
savdo zaliga ko'chiring (7.1-bo'lim).

**Narxni o'zgartirdim, kassada eski narx.** Kassa yarim daqiqada bir sinxronlanadi. Kassada «Sinxronlash» ni bosing. Kassa oflayn bo'lsa,
aloqa tiklangach yangilanadi.

**Qoldiq manfiy bo'lib qoldi.** Ikki kassa bitta partiyadan oflayn sotgan yoki tovar kirim qilinmasdan sotilgan. Ogohlantirishni ko'ring
va shu tovar bo'yicha inventarizatsiya o'tkazing.

**O'tkazilgan hujjatda xato topdim.** Kirimni — partiyaga tegilmagan bo'lsa bekor qiling. Boshqa hujjatlarni teskari hujjat bilan to'g'rilang.

**Qadoqdagi birliklar sonini noto'g'ri kiritganman.** Tovar bo'yicha harakat bo'lmagan bo'lsa, kartochkada to'g'rilang. Bo'lgan bo'lsa,
kartochkani faolsiz qilib, yangisini yarating.

**«Bu amal uchun huquqingiz yo'q».** Rolingiz bu amalga ruxsat bermaydi (1-bo'lim). Egasiga murojaat qiling.

**«Bu bo'lim tarifingizga kirmaydi».** EHF, hisobotlar yoki bir nechta filial tarifingizda yo'q. Xizmat ko'rsatuvchiga murojaat qiling.

## 16. Hali yo'q

- Didox bilan sinovdan o'tgan avtomatik almashinuv, E-IMZO orqali imzolash, chiquvchi EHF.
- Asl Belgisi tizimi bilan bevosita almashinuv (kodlar hozir faqat dastur ichida yuritiladi).
- Excel yoki 1C dan tovar va qoldiqni import qilish.
- Hujjatlarning bosma shakllari (kirim varaqasi, dalolatnoma, inventarizatsiya vedomosti), yorliq chop etish.
- Buyurtma taklifi, buxgalteriya dasturiga eksport.
- Kod darajasidagi va telefon orqali inventarizatsiya.
- Ikki bosqichli kirish.
- Birinchi sozlash ekrani (tashkilot yaratish hozir o'rnatuvchi tomonidan bajariladi).
