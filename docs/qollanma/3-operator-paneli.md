# 3-qo'llanma. Operator paneli

**Kim uchun:** xizmat ko'rsatuvchi (dastur egasi) va uning jamoasi: administrator, hisob-kitob xodimi, qo'llab-quvvatlash xodimi.
**Qayerda ishlaydi:** markaziy serverda. Brauzerda ochiladi (namoyishda `http://127.0.0.1:3100`).

Operator paneli orqali barcha dorixonalar bitta joydan boshqariladi: kim ulangan, kimning obunasi qachon tugaydi, to'lovlar, tariflar,
dorixona dasturlarining holati.

**Asosiy tamoyil.** Dorixonaning kundalik ishi (sotuv, ombor) dorixonaning o'z serverida bajariladi va internetga bog'liq emas.
Markaziy server uch narsani qiladi: obuna litsenziyasini beradi, dorixona dasturlari holatini qabul qiladi va ma'lumot nusxasini saqlaydi.
Shuning uchun markaziy server vaqtincha ishlamay qolsa ham dorixonalar sotishda davom etadi.

Suratlar namoyish ma'lumotlarida olingan; dorixonalar, STIR va summalar o'ylab topilgan.

## Mundarija

1. [Kirish va rollar](#1-kirish-va-rollar)
2. [Umumiy holat](#2-umumiy-holat)
3. [Dorixonalar ro'yxati](#3-dorixonalar-royxati)
4. [Yangi dorixonani ulash](#4-yangi-dorixonani-ulash)
5. [Dorixona sahifasi](#5-dorixona-sahifasi)
6. [Obuna qanday ishlaydi](#6-obuna-qanday-ishlaydi)
7. [To'lovni qayd qilish](#7-tolovni-qayd-qilish)
8. [Obunani to'xtatish va tiklash](#8-obunani-toxtatish-va-tiklash)
9. [Dorixona ma'lumotlarini tahrirlash](#9-tahrirlash)
10. [Dorixona ma'lumotining nusxasi](#10-malumot-nusxasi)
11. [Tariflar](#11-tariflar)
12. [Operatorlar](#12-operatorlar)
13. [Harakatlar jurnali](#13-harakatlar-jurnali)
14. [Tipik vaziyatlar](#14-tipik-vaziyatlar)
15. [Hali yo'q imkoniyatlar](#15-hali-yoq)

---

## 1. Kirish va rollar

![Kirish](img/operator/01-kirish.jpg)

Besh marta xato parol kiritilsa, hisob 15 daqiqaga bloklanadi. Operator paroli kamida 10 belgi.

| Rol | Nima qila oladi |
|---|---|
| **Administrator** | Hammasi: operatorlar, jurnal, obuna muddatini qo'lda o'zgartirish |
| **Hisob-kitob** | Dorixona yaratish va tahrirlash, tariflar, to'lovlarni qayd qilish, obunani to'xtatish va tiklash, ulash kodi |
| **Qo'llab-quvvatlash** | Hammasini ko'rish, ulash kodi berish, dorixona ma'lumotining nusxasini ko'rish. To'lov va tarifga tegmaydi |

Qo'llab-quvvatlash xodimining ko'rinishi (to'lov, tahrirlash va to'xtatish tugmalari yo'q):

![Qo'llab-quvvatlash roli](img/operator/22-qollab-quvvatlash-roli.jpg)

## 2. Umumiy holat

Kirgandan keyin ochiladigan sahifa. Har 30 soniyada o'zi yangilanadi.

![Umumiy holat](img/operator/02-umumiy-holat.jpg)

Tepadagi ko'rsatkichlar:

- **Dorixonalar** — jami soni va faol obunalilar.
- **Muddati yaqin / imtiyozli / cheklangan / to'xtatilgan** — obuna bosqichlari bo'yicha sonlar (6-bo'lim).
- **Tugunlar onlayn** — hozir aloqada bo'lgan dorixona serverlari / jami; hali ulanmaganlari alohida.
- **Bugungi savdo** — barcha dorixonalarning bugungi tushumi va kritik ogohlantirishlar soni.

**«E'tibor talab qiladi»** ro'yxatiga dorixona quyidagi hollarda tushadi:

- obuna muddati 7 kun ichida tugaydi yoki allaqachon tugagan;
- dorixona serveri oflayn (5 daqiqadan beri aloqa yo'q);
- dorixonada kritik ogohlantirish bor (manfiy qoldiq, ikki marta sotilgan kod va h.k.).

Qatorni bosing — dorixona sahifasi ochiladi.

## 3. Dorixonalar ro'yxati

Menyu: **Dorixonalar**.

![Dorixonalar](img/operator/03-dorixonalar.jpg)

| Ustun | Ma'nosi |
|---|---|
| Dorixona | Nomi, STIR, telefon |
| Tarif | Joriy tarif |
| Obuna | Bosqich: Faol, Imtiyozli davr, Cheklangan, To'xtatilgan |
| To'langan muddat | Oxirgi to'langan kun; 7 kundan kam qolgan bo'lsa sariq belgi |
| Aloqa | **Onlayn**, **Oflayn · qancha vaqtdan beri**, yoki **Ulanmagan** |
| Versiya | Dorixona serveridagi dastur versiyasi |
| Bugungi savdo | Dorixonaning bugungi tushumi |
| Kritik | Kritik ogohlantirishlar soni |

Qidiruv nom yoki STIR bo'yicha; filtr obuna bosqichi bo'yicha.

![Filtr](img/operator/04-dorixonalar-filtr.jpg)

## 4. Yangi dorixonani ulash

### 4.1. Dorixonani yaratish

**«Yangi dorixona»** (hisob-kitob yoki administrator).

![Yangi dorixona](img/operator/05-yangi-dorixona.jpg)

- **STIR** dorixona dasturidagi tashkilot STIR i bilan **aynan bir xil** bo'lishi shart: ulanishda tekshiriladi.
- **Tarif** — keyin o'zgartirish mumkin.
- **Sinov muddati** — shu kunlar davomida dorixona to'lovsiz ishlaydi (standart 14 kun).

Dorixona bilan birga uning birinchi serveri («Asosiy tugun») ham yaratiladi.

### 4.2. Ulash kodini berish

Dorixona sahifasida tugun kartasidagi **«Ulash kodi»** ni bosing.

![Ulanmagan dorixona](img/operator/11-ulanmagan-dorixona.jpg)

![Ulash kodi](img/operator/12-ulash-kodi.jpg)

Kod bir martalik va 60 daqiqa amal qiladi. Oyna yopilgach qayta ko'rsatilmaydi; kerak bo'lsa yangisini bering.

### 4.3. Dorixona tomonida

Dorixona egasi o'z boshqaruv panelida **Sozlamalar → Obuna va ulanish** bo'limiga markaziy server manzili va kodni kiritadi
(2-qo'llanma, 14.1-bo'lim). Bir daqiqa ichida dorixona sizda **Onlayn** bo'lib ko'rinadi.

Ulanishdagi xatolar:

| Dorixonada chiqqan xabar | Sabab |
|---|---|
| Ulash kodi noto'g'ri yoki muddati o'tgan | Yangi kod bering |
| Bu kod boshqa tashkilot uchun berilgan (STIR …) | Dorixona dasturidagi STIR siz kiritgan STIR dan farq qiladi. Qaysi biri to'g'riligini aniqlang |
| Markaziy serverga ulanib bo'lmadi | Manzil xato yoki dorixonada internet yo'q |

Ulangan tugunga yangi kod berilsa, uning joriy ulanishi bekor bo'ladi. Bu dorixona serveri almashtirilganda yoki qayta o'rnatilganda kerak.

## 5. Dorixona sahifasi

![Dorixona sahifasi](img/operator/06-dorixona-tafsiloti.jpg)

**Tepada:** nom, obuna bosqichi va amallar: Ma'lumot nusxasi, Tahrirlash, Obunani to'xtatish, To'lov qayd qilish.

**Rangli yo'lak** — obuna holati bir jumlada: yashil (faol), sariq (muddat yaqin), qizil (muddat o'tgan yoki to'xtatilgan).

**To'rtta karta:**

- STIR va mas'ul shaxs.
- Tarif: narx, kassalar soni, modullar.
- To'langan muddat va necha kun qolgani yoki o'tgani.
- Cheklash tartibi: imtiyozli va cheklangan davr kunlari, sotuv to'xtaydigan sana.

**Tugun kartasi** (dorixona serveri):

- **Onlayn / Oflayn · qachondan beri / Ulanmagan** va dastur versiyasi.
- **Bugungi savdo** — summa, cheklar soni va nechtasi fiskal emas.
- **Ogohlantirishlar** — ochiq va kritik.
- **Ombor** — tovarlar soni; muddati o'tgan, 30 kun ichida tugaydigan va manfiy qoldiqli partiyalar.
- **Tugun** — kassalar va foydalanuvchilar soni; dorixona serverining o'zi ko'rayotgan obuna bosqichi.
- **Kassalar jadvali** — har bir kassa, filiali, faollashtirilganmi, dorixona serveri bilan oxirgi aloqasi, versiyasi.

Bu ma'lumot dorixona serveridan har daqiqada keladi. Unda tovarlar ro'yxati yoki xaridorlar haqida ma'lumot yo'q, faqat yig'ma sonlar.

**Pastda:** to'lovlar tarixi va berilgan litsenziyalar.

![To'lovlar tarixi](img/operator/16-tolovlar-tarixi.jpg)

Bir nechta serverli tarmoq (har bir tugun alohida karta):

![Ikki tugunli tarmoq](img/operator/15-ikki-tugunli-tarmoq.jpg)

## 6. Obuna qanday ishlaydi

Har bir dorixona serveri markaziy serverdan **imzolangan litsenziya** oladi: to'langan muddat, tarif modullari, kassa va filial chegarasi.

- Litsenziya har daqiqada yangilanadi. Siz to'lovni qayd qilsangiz yoki obunani to'xtatsangiz, dorixona buni keyingi aloqada biladi.
- Dorixona litsenziyani internetsiz tekshiradi. Internet uzilsa ham dorixona to'langan muddat oxirigacha ishlaydi.
- Litsenziyani qalbakilashtirib yoki kompyuter soatini orqaga surib muddatni cho'zib bo'lmaydi.

**Bosqichlar.** To'lov kechiksa, dorixona birdaniga to'xtamaydi:

| Bosqich | Qachon | Dorixonada |
|---|---|---|
| **Faol** | To'langan muddat ichida | Hammasi ishlaydi. Oxirgi 7 kunda eslatma |
| **Imtiyozli davr** | Muddatdan keyin N kun (standart 5) | Hammasi ishlaydi, qizil eslatma |
| **Cheklangan** | Keyingi M kun (standart 10) | Sotuv ishlaydi. Yangi kirim, EHF va hisobotlar yopiladi |
| **To'xtatilgan** | Undan keyin yoki qo'lda to'xtatilganda | Sotuv va o'zgartirishlar to'xtaydi |

Ikki narsa hech qachon yopilmaydi: dorixona o'z ma'lumotini **ko'rishi** va **yuklab olishi**. Kassada allaqachon urilgan chek ham
har doim qabul qilinadi.

Imtiyozli va cheklangan davr uzunligi har bir dorixona uchun alohida sozlanadi (9-bo'lim).

**Aloqasiz ishlash chegarasi.** Dorixona serveri markaziy server bilan belgilangan kundan (standart 30) ortiq bog'lanmasa, to'langan
bo'lsa ham cheklangan rejimga o'tadi. Bu obuna bekor qilingandan keyin internetni uzib qo'yib ishlashning oldini oladi.

Cheklangan bosqichdagi dorixona:

![Cheklangan dorixona](img/operator/13-cheklangan-dorixona.jpg)

Muddati ancha o'tgan (to'xtatilgan) dorixona:

![Muddati o'tgan dorixona](img/operator/23-muddati-otgan-dorixona.jpg)

## 7. To'lovni qayd qilish

Dorixona sahifasida **«To'lov qayd qilish»** (hisob-kitob yoki administrator).

![To'lov](img/operator/07-tolov.jpg)

1. **Necha oy uchun** — summa tarif narxidan o'zi hisoblanadi; kerak bo'lsa o'zgartiring (chegirma, qisman to'lov).
2. **To'lov usuli** va **hujjat raqami**.
3. **«Saqlash»**.

Muddat qanday uzayadi:

- Obuna hali tugamagan bo'lsa — yangi davr joriy muddat oxiridan boshlanadi.
- Tugagan bo'lsa — bugundan boshlanadi (o'tgan kunlar uchun haq olinmaydi).
- Oylar kalendar bo'yicha: 28-dekabrdan bir oy — 27-yanvargacha.

Dorixona yangi muddatni bir daqiqa ichida oladi. Tezroq bo'lishi uchun dorixonadan o'z panelida **«Hozir sinxronlash»** ni bosishni so'rang.

> To'lov tizimlari (Click, Payme, bank) bilan avtomatik bog'lanish hali yo'q: to'lov kelganini o'zingiz tekshirib, qo'lda qayd qilasiz.

## 8. Obunani to'xtatish va tiklash

**«Obunani to'xtatish»** — muddatdan qat'i nazar dorixonada sotuv va o'zgartirishlarni to'xtatadi (keyingi aloqada, odatda bir daqiqada).

![Obunani to'xtatish](img/operator/08-obunani-toxtatish.jpg)

- **Vaqtincha to'xtatish** yoki **Shartnoma yopildi**.
- **Sabab** majburiy va dorixonaga ko'rsatiladi.

Qo'lda to'xtatilgan dorixona:

![Qo'lda to'xtatilgan](img/operator/14-qolda-toxtatilgan.jpg)

Tiklash: **«Obunani tiklash»** tugmasi.

> **Ehtiyot bo'ling.** Odatda obuna muddat tugashi bilan o'zi bosqichma-bosqich cheklanadi. Qo'lda to'xtatish dorixonani darhol
> savdosiz qoldiradi, shuning uchun uni faqat shartnomada ko'zda tutilgan asos bo'lganda ishlating. Dorixona internetni uzib qo'ysa,
> to'xtatish unga yetib bormaydi; bunday holda aloqasiz ishlash chegarasi ishlaydi (6-bo'lim).

## 9. Tahrirlash

**«Tahrirlash»** (hisob-kitob yoki administrator).

![Tahrirlash](img/operator/09-tahrirlash.jpg)

| Maydon | Izoh |
|---|---|
| Nom, mas'ul shaxs, telefon, manzil, izoh | Ma'lumot uchun |
| Tarif | O'zgarish dorixonaga keyingi aloqada yetadi: modullar ochiladi yoki yopiladi, kassa chegarasi o'zgaradi |
| Imtiyozli davr (kun) | Muddat tugagach hammasi ishlaydigan kunlar |
| Cheklangan davr (kun) | Sotuv ishlaydigan, lekin kirim, EHF va hisobotlar yopiq kunlar |
| Aloqasiz ishlash chegarasi (kun) | Internet barqaror bo'lmagan hududlar uchun oshirish mumkin |
| To'langan muddat | **Faqat administrator.** Odatda to'lov orqali uzayadi; qo'lda o'zgartirish jurnalga yoziladi |

Tarif pasaytirilsa va dorixonada kassalar soni yangi chegaradan ko'p bo'lsa, mavjud kassalar ishlayveradi, lekin yangisini qo'shib bo'lmaydi.

## 10. Ma'lumot nusxasi

Dorixona serveri o'z ma'lumotining nusxasini markaziy serverga yuborib turadi: tovarlar, partiyalar, qoldiq, hujjatlar, cheklar,
foydalanuvchilar ro'yxati, ogohlantirishlar, jurnal. Bu ikki maqsadda kerak: zaxira (dorixona kompyuteri buzilsa) va qo'llab-quvvatlash.

**«Ma'lumot nusxasi»** (qo'llab-quvvatlash yoki administrator).

![Ma'lumot nusxasi](img/operator/10-malumot-nusxasi.jpg)

1. **Jadval**ni tanlang (qavsda qatorlar soni).
2. **Ko'rish sababi**ni yozing — majburiy (kamida 5 belgi), masalan murojaat raqami.
3. Kerak bo'lsa **Qidiruv**.
4. **«Ko'rish»**.

Qator ustiga sichqonchani olib borsangiz, to'liq yozuv ko'rinadi.

> **Bu dorixonaning tijorat ma'lumoti.** Uni faqat zarurat bo'lganda ko'ring. Har bir ko'rish kim, qachon, qaysi jadval va qanday sabab
> bilan ekanligi harakatlar jurnaliga yoziladi. Parollar va tokenlar markaziy serverga umuman yuborilmaydi.

Cheklovlar: nusxa faqat ko'rish uchun. Undan dorixona serverini avtomatik tiklash vositasi hali yo'q. Dorixonada o'chirilgan yozuvlar
nusxada qolishi mumkin.

## 11. Tariflar

Menyu: **Tariflar**.

![Tariflar](img/operator/17-tariflar.jpg)

Har bir tarif: oylik narx, qo'shimcha modullar, kassalar va filiallar chegarasi, shu tarifdagi dorixonalar soni.

![Tarifni tahrirlash](img/operator/18-tarif-tahrirlash.jpg)

Modullar:

| Modul | Dorixonada nimani ochadi |
|---|---|
| EHF (Didox) | Elektron hisob-faktura orqali kirim |
| Hisobotlar | Savdo, yalpi foyda, minimal qoldiq, predmet-miqdoriy hisob hisobotlari |
| Bir nechta filial | Birdan ortiq filial yaratish |

Kassa, ombor, narxlar va inventarizatsiya har qanday tarifda bor.

Tarifni o'zgartirsangiz, bu shu tarifdagi **barcha** dorixonalarga keyingi aloqada qo'llanadi. Eskirgan tarifni o'chirmang, **Faol**
belgisini olib tashlang: undagi dorixonalar ishlayveradi, yangi dorixonaga tanlab bo'lmaydi.

## 12. Operatorlar

Menyu: **Operatorlar** (faqat administrator).

![Operatorlar](img/operator/19-operatorlar.jpg)

**«Yangi operator»**: F.I.Sh., login, parol (kamida 10 belgi), rol.

![Yangi operator](img/operator/20-yangi-operator.jpg)

Ishdan ketgan xodimni **Faol** belgisini olib tashlab o'chiring. O'zingizni o'chira yoki rolingizni pasaytira olmaysiz.

## 13. Harakatlar jurnali

Menyu: **Harakatlar jurnali** (faqat administrator). Operatorlarning barcha amallari: kirish, dorixona va tarif o'zgarishlari, to'lovlar,
ulash kodlari, obunani to'xtatish. Dorixona ma'lumotini ko'rish (`view_data`) sariq belgi bilan ajratilgan va sababi ko'rsatilgan.

![Harakatlar jurnali](img/operator/21-harakatlar-jurnali.jpg)

Jurnalni o'zgartirib yoki o'chirib bo'lmaydi.

## 14. Tipik vaziyatlar

**Dorixona «to'ladim, lekin dastur yopiq» deydi.** To'lov qayd qilinganini tekshiring (dorixona sahifasi, To'lovlar). Qayd qilingan bo'lsa,
dorixona serveri oflaynmi qarang: oflayn bo'lsa, yangi litsenziya unga yetib bormagan. Dorixonadan internetni tekshirishni va panelda
«Hozir sinxronlash» ni bosishni so'rang.

**Dorixona ko'p kundan beri oflayn.** Bu dorixonada internet yo'qligini yoki server kompyuteri o'chirilganini bildiradi; dorixonaning
o'zi ishlayotgan bo'lishi mumkin. Qo'ng'iroq qiling. 30 kundan oshsa, dorixona cheklangan rejimga o'tadi.

**Dorixona kompyuterini almashtirdi.** Yangi kompyuterga dastur o'rnatilgach, tugunga yangi ulash kodi bering. Eski ulanish bekor bo'ladi.

**Kritik ogohlantirishlar ko'paydi.** Dorixona sahifasidagi sonlarga qarang. Tafsilot dorixonaning o'z panelida («Ogohlantirishlar»);
kerak bo'lsa nusxadagi `Ogohlantirishlar` jadvalini sabab ko'rsatib oching.

**Dorixonada eski versiya.** Versiya ustunida ko'rinadi. Yangilash hozir dorixona tomonida qo'lda bajariladi.

**Muddatni uzaytirib berish kerak (kelishuv bo'yicha).** Administrator «Tahrirlash» da to'langan muddatni o'zgartiradi yoki shu
dorixonaning imtiyozli davrini uzaytiradi. Ikkalasi ham jurnalga yoziladi.

## 15. Hali yo'q

- To'lov tizimlari bilan avtomatik bog'lanish va hisob-faktura chiqarish.
- Muddat tugashi yoki dorixona oflayn bo'lgani haqida SMS, Telegram yoki e-pochta xabarlari (hozir faqat panelda ko'rinadi).
- Dorixona dasturini masofadan yangilash va sozlama yuborish.
- Nusxadan dorixona serverini tiklash.
- Operatorlar uchun ikki bosqichli kirish.
- Har bir kassa uchun alohida narxlanadigan tarif (hozir tarif — oylik bitta summa va kassalar soni chegarasi).
- Holat tarixini grafik ko'rinishida ko'rsatish (ma'lumot 30 kun saqlanadi, ekrani yo'q).
