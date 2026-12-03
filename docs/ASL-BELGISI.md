# Asl Belgisi Open API — POS_Med uchun integratsiya ma'lumotnomasi

Manba: «ASL BELGISI» milliy markirovka tizimi, **OPEN API v1.45.0 (2026-09-14)**, ingliz tilida. Aziz 2026-11-28 da yubordi.
Matn nusxasi: `/mnt/project-files/asl-belgisi/EN_OPEN_API_v1.45.0_2026-09-14.txt` (loyihaning umumiy papkasi; asl PDF ning matni).
Bo'lim raqamlari (§) shu hujjatdagi raqamlar. Hujjat 2026-11-28 da to'liq o'qib chiqilgan; quyida POS_Med ga taalluqli qismi.

Ikkinchi manba: **«Рекомендации по предоставлению сведений о выбытии из оборота (продаже) маркированных товаров», v5.0, 01.09.2025**
(rus tilida, 34 bet, operator CRPT Turon). Aziz 2026-11-28 da yubordi. Fayllar: `/mnt/project-files/asl-belgisi/sotuv-tavsiyalari-v5.0-2025-09-01-ru.pdf`
(va `.txt`). Undagi bo'limlar **[T §n]** deb belgilanadi; batafsil — quyidagi 12-bo'lim.

**Holat (2026-11-28):** integratsiya kodi YOZILDI, lekin haqiqiy Asl Belgisi bilan **SINALMAGAN** (API kaliti va sinov muhiti yo'q) —
nima qilingani, qayerda va sinov muhitida nimani tekshirish kerakligi **13-bo'limda**. 1–12-bo'limlar — kod yozishdan oldingi o'rganish natijasi.

Belgilar: **[hujjat]** — hujjatda to'g'ridan-to'g'ri yozilgan. **[xulosa]** — hujjatdan chiqargan xulosamiz, operator bilan tasdiqlash kerak.

---

## 1. Bu API nima va nima emas

- Ta'minot zanjiri ishtirokchisi (SCP: ishlab chiqaruvchi, importyor, ulgurji, **chakana — dorixona**) bilan Asl Belgisi tizimi
  o'rtasidagi REST/JSON API: kod haqida ma'lumot olish va ayrim amallarni ro'yxatdan o'tkazish. [hujjat §1.1]
- Hujjatning katta qismi **ishlab chiqaruvchi/importyor** uchun: kod buyurtma qilish (OMS, §4), surish/agregatsiya hisobotlari (§5),
  import uchun kod o'tkazish (§6), AIC (§7). **Dorixonaga bular kerak emas.**
- **Chakana sotuv (chek bo'yicha muomaladan chiqarish) uchun alohida metod YO'Q.** Ma'lumotnomada `SALES_RECEIPT`/`REFUND_RECEIPT`
  hujjat turlari, `RECEIPT_SALE` chiqarish sababi va "chakana chekni qayta ishlashda yaratilgan WITHDRAW hodisasi" bor
  (§9.1 `firstWithdrawCodeStateUnchanged`, §13.12, §13.20). **Tasdiqlandi [T §1, §2.3]:** sotilgan kod Asl Belgisiga **fiskal chek orqali**
  (onlayn-NKM → OFD → Asl Belgisi, real vaqtda) yetib boradi — chekdagi `label` rekvizitida. Dorixona dasturi alohida "sotdim" deb
  yubormaydi. Shuning uchun chekdagi `label` to'g'ri bo'lishi hal qiluvchi (12-bo'lim); bu `FiscalModule` (`packages/fiscal`)
  va fiskal integratsiyaga bog'liq. Qaytarish — «Qaytarish» belgili fiskal chek bilan [T §4.2].
- **Kirim (qabul) uchun ham metod yo'q.** [xulosa] Kod egaligi yetkazib beruvchidan dorixonaga elektron hisob-faktura orqali o'tadi
  (`ORIGINAL_INVOICE`, `OWNER_CHANGE` hodisasi — §13.12, §13.19), ya'ni Didox/EHF zanjiri orqali. API bilan biz faqat
  **natijani tekshiramiz** (kodlar haqiqatan bizning STIRga o'tganmi).
- Hisobdan chiqarish akti (`WRITE_OFF_NOTICE`), qoldiq xabarnomasi (`STOCK_REPORT`), yetkazib beruvchiga qaytarish (`OWNER_RETURN`)
  hujjat turlari mavjud, lekin **ularni yaratish metodi bu hujjatda yo'q** [hujjat §13.12] — shaxsiy kabinet (LK) yoki boshqa kanal orqali.
  Operatordan so'rash kerak.

## 2. Muhitlar [hujjat §1.3]

| Muhit | Manzil |
|---|---|
| Ishchi (prod) | `https://xtrace.aslbelgisi.uz` |
| Sinov (stage) | `https://xtrace.stage.aslbelgisi.uz` |

Yordam markazi: https://help.crpt-turon.uz (operator — CRPT Turon). Yangilanishlar Yordam markazida e'lon qilinadi.

## 3. Autentifikatsiya [hujjat §2]

Ikki xil foydalanuvchi, ikkalasi ham shaxsiy kabinetda (LK) yaratiladi:

| | Biznes foydalanuvchi | Texnik foydalanuvchi |
|---|---|---|
| Veb-kirish | Faqat LK, ERI (E-IMZO) bilan | Yo'q |
| API kirish | **API kalit** | login + parol → accessToken (30 daq) / refreshToken (24 soat) |
| Muddat | kalit ≤ 90 kun (LK da belgilanadi) | parol 90 kun |
| Qaysi metodlar | **Hammasi** (rolga qarab) | **Faqat OMS (kod buyurtma)** |

**POS_Med uchun — biznes foydalanuvchi + API kalit.** Texnik foydalanuvchi dorixonaga kerak emas.

- Kalit sarlavhada: `Authorization: Bearer <apiKey>` (barcha misollarda shunday). `Content-Type: application/json;charset=UTF-8`.
- Kalit **ishtirokchiga (STIR/JShShIR) va aniq biznes foydalanuvchiga** bog'langan; ruxsatlar shu foydalanuvchi rollari,
  tovar guruhi va biznes joyi (`businessPlaceId`) bilan belgilanadi. Bitta foydalanuvchida bir vaqtda **bitta faol kalit**.
- Kalitni yaratish: LK → Profil → Tashkilot → Foydalanuvchilar → foydalanuvchi → «API kalitlar» → «API kalit yaratish».
  Buni faqat **«API Key Manager»** roli bor foydalanuvchi qiladi; bu rolni «Administrator» beradi. Kalit qiymati **faqat bir marta**
  ko'rsatiladi (kalit ID ≠ kalit qiymati); yo'qolsa o'chirib, yangisini yaratish kerak.
- Kalitni tekshirish: `GET /public/api/v1/party/parties/{tin}/api-keys/check` → `{isTinCorrect, expiresOn}` (kuniga 100 so'rov).
  Kalit kiritilganda shu bilan STIR mosligi va tugash sanasini tekshiramiz.
- Kalitni yangilash: `POST /public/api/v1/party/parties/{tin}/api-keys/refresh`, tanasida `apiKey` YOKI `id` (bittasi) →
  `{apiKey, id, expiresOn, label}`. "Participant's API key manager" roli kerak. Kuniga 100 so'rov.
  [xulosa] 90 kunlik muddat tugashidan oldin tugun kalitni o'zi yangilashi mumkin — lekin bu rol kalit egasida bo'lishi shart.

Har bir dorixona (har bir mijoz tashkilot) **o'z kalitini** beradi: kod egaligi uning STIRiga bog'liq. POS_Med ning "integrator kaliti"
degan narsa hujjatda yo'q.

## 4. POS_Med jarayonlari ↔ API metodlari

| POS_Med jarayoni | Metod | Rol | Izoh |
|---|---|---|---|
| Kassada sotishdan oldin kodni tekshirish | `POST /public/api/cod/public/codes` (§9.1) | Default | Holat, muddat, seriya, GTIN, egasi emas — ommaviy ma'lumot. **Muomaladan chiqqan yoki ro'yxatda yo'q kod javobga KIRMAYDI** (yo'qligi — ogohlantirish belgisi) |
| Kodning haqiqiyligi (kripto-dum bilan) | `POST /public/api/v1/code-verification/verify` (§9.4) | Observer «Marking Codes» | To'liq kod (91/92 bilan, GS = `\u001d`) → `verified` true/false. Egalikdan qat'i nazar |
| Kirimda: kodlar bizga o'tganmi | `POST /public/api/cod/nested-codes/owner-check` (§9.3) | Observer «Marking Codes» | `codes` (≤100) + `ownerTin` → `results`, `forbiddenCodes` (egasi boshqa), `missingCodes` (tizimda yo'q) |
| Kirimda: quti (SSCC/guruh) ichidagi kodlar | §9.3 `children` yoki `POST /public/api/cod/private/codes` (§9.2) | Observer «Marking Codes» | Bitta quti kodini skanerlab ichidagi barcha qadoq kodlarini olish mumkin (≤10 000 bola kod) |
| Kod tafsiloti (egasi, tarix, sotilgan sana) | `POST /public/api/cod/private/codes` (§9.2) | Observer «Marking Codes» | Faqat emitent yoki **joriy egasi** uchun; aks holda kod `forbiddenCodes` ga tushadi yoki HTTP 307 → ommaviy metod |
| Inventarizatsiya / solishtirish: bizda qaysi kodlar bor | `POST /public/api/cod/exports` → `GET .../exports/{id}/status` → `GET .../exports/{id}/result` (§8) | Observer «Marking Codes» | Asinxron. `gtin` majburiy, filtr: status, muddat, seriya... Fayl ≤10 MB, 60 daqiqa saqlanadi |
| Cheklar Asl Belgisida qanday qayta ishlangan | `GET /public/api/v1/doc/storage/docs/search?types=SALES_RECEIPT...` (§11.1), `.../docs/{id}` (§11.2), `.../errors/{id}` (§11.4), `.../docs/{id}/codes` (§11.5) | Document Creator / Viewer (tegishli tur) | Har kod bo'yicha `SUCCESS/WARNING/ERROR` + sabab (`code-not-found`, `EXTENDED_STATUS_EXISTS`...). `withWarning=true` — holati o'zgarmagan kodlar bor |
| Tovar kartochkasini GTIN bo'yicha to'ldirish | `GET /public/api/v1/product-registry/product/search-by-gtin?gtin=` (§10.2), `.../product/{id}` (§10.3) | Observer of Product Descriptions | Nomi (uz/ru/en), tovar guruhi, kategoriya, qadoq turi, TN VED, holat (PUBLISHED/BLOCKED) |
| Kontragent (yetkazib beruvchi) ro'yxatdanmi | `GET /public/api/v1/party/parties/{tin}/status` (§12.1) | Default | Nomi va tovar guruhlari (`pharma`, `medicals`, `bio`...). Soatiga 10 000 |

**Kerak emas:** §4 (OMS buyurtmalar), §5 (surish/validatsiya/agregatsiya hisobotlari, kod tuzatish), §6 (import uchun kod o'tkazish —
"Pharma/Medicines" uchun, lekin faqat muomalaga kiritishdan oldin, importyorlar orasida), §7 (AIC).

URL yozilishida hujjatda nomuvofiqlik bor: `searchby-gtin` va `search-bygtin` — haqiqiy yo'l `search-by-gtin` bo'lishi ehtimoli
yuqori [xulosa], sinov muhitida tekshirilsin. Yo'l parametrlari hujjatda `tin`, `documentId`, `id` deb qavssiz yozilgan joylar bor —
ular o'rniga qiymat qo'yiladi.

## 5. Kodni qanday yuborish kerak (muhim)

POS_Med `packages/domain` GS1 tahlilchisi kodni AI larga ajratadi (01 GTIN, 21 seriya, 17 muddat, 10 partiya, 91/92 kripto).

- **Identifikatsiya kodi (IC)** = `01` + GTIN(14) + `21` + seriya raqami. §9.2 "faqat identifikatsiya kodlari (tekshiruv kodisiz)"
  talab qiladi; §9.1 va §9.3 misollari ham IC ko'rinishida (`0103077972920015217hzSaZihzGFVy`). [hujjat]
- **To'liq kod (MC)** = IC + GS + `91`... + GS + `92`... — faqat §9.4 uchun. GS (ASCII 29) JSON da `\u001d`; `"` va `\` qochiriladi. [hujjat]
- Kod uzunligi ≥ 20 belgi, kirill harfi bo'lsa so'rov rad etiladi. [hujjat §1.4, §9.1]
  Eslatma: skaner kirill klaviaturada ishlasa ham `ui/scanner.ts` fizik tugma bo'yicha o'qiydi — API ga lotin kod ketadi.
- Haqiqiy qadoqdan o'qilgan kod GS siz keladi, tahlilchi uni tiklaydi (`docs/STATUS.md`). §9.4 ga yuborishdan oldin GS qayta qo'yilgan
  bo'lishi shart.
- Transport qutilar: SSCC (`00` + 18 raqam, jami 20). §9.4 transport kod uchun doim `false` qaytaradi.

## 6. Cheklovlar [hujjat §1.4]

| Narsa | Chegara |
|---|---|
| Kod metodlari (§9) | 100 so'rov/soniya foydalanuvchiga (**10 ga tushirish rejalashtirilgan** — shunga mo'ljallang) |
| Bir so'rovda kod | ≤ 1000 (§9.1, §9.2, §9.4); owner-check ≤ 100 |
| §9.2 bola kodlar jami | ≤ 10 000 (`addChildCodes:false` bilan o'chiriladi) |
| Hujjatlar ro'yxati | standart 100 yozuv, kodlar 30 000; sahifalash `cursor` = oxirgi hujjat ID |
| Kod ro'yxati fayli (§8) | ≤ 10 MB, 60 daqiqa saqlanadi |
| API kalit | ≤ 90 kun; check/refresh kuniga 100 |
| Kontragent holati | soatiga 10 000 |

## 7. Javob kodlari va xatolar [hujjat §1.5, §1.6]

- 200/201 — muvaffaqiyat. **307** — §9.2 da kodga biznes huquqi yo'q → ommaviy metodga yo'naltiradi.
  400, 401 (kalit yo'q/eskirgan), 403 (rol yetmaydi), 404, 413, 415, **422** (biznes tekshiruvdan o'tmadi), **429** (limit), 5xx.
- Xato tanasi — massiv: `code`, `errorId` (majburiy, operatorga murojaatda shu beriladi), `service`, `context.description/specificError/...`.
  Xato kodlari ma'lumotnomasi to'liq emas ("1" — xizmat vaqtincha ishlamayapti, "201" — huquq yetmaydi).
- Diqqat: hujjatdagi xato misolida `context.Authorization` da token qaytadi — **xato javobini jurnalga yozishda kalitni yashiring.**

## 8. Ma'lumotnomalar (eng keraklilari) [hujjat §13]

- Tovar guruhi (`productGroup`): **`pharma` — dori vositalari**, `medicals` — tibbiy buyumlar, `bio` — BAD, `antiseptic`... Raqamli
  `productGroupId` qiymatlari (misollarda 3, 7, 11, 18) hujjatda **jadval qilinmagan** — sinov muhitidan yoki operatordan olinadi.
- Kod holati (`status`): `RECEIVED`, `APPLIED`, `INTRODUCED` (muomalada — sotish mumkin), `WITHDRAWN` (muomaladan chiqqan — sotilgan
  va h.k.), `WRITTEN_OFF` (hisobdan chiqarilgan).
- Kengaytirilgan holat (`extendedStatus`): `CUSTOMS_ISSUED`, `CUSTOMS_ACCEPTED`, `INSERT_INTO_ACC`, `ACC_AGGREGATED`, `ACC_DISAGGREGATED`,
  `WAIT_SHIPMENT` (qabulni kutmoqda), `CONNECTED`. Kengaytirilgan holat bor kod hujjatda WARNING bilan o'tadi va holati o'zgarmaydi (§11.1, §11.5).
- Qadoq turi: `UNIT` (iste'mol), `GROUP`, `SET`, `BOX_LV_1`, `BOX_LV_2` (transport).
- Hujjat turi (`documentType`): `SALES_RECEIPT`, `REFUND_RECEIPT`, `WITHDRAWAL`, `WRITE_OFF_NOTICE`, `STOCK_REPORT`,
  `ORIGINAL_INVOICE`/`ADDITIONAL_`/`CORRECTED_`/`CANCELLED_INVOICE`, `OWNER_CHANGE_NOTICE`, `TRANSPORT_CODE_DISAGGREGATION` va boshqalar.
- Hujjat holati: `CREATED`, `VALIDATING`, `IN_PROCESS`, `PARTIALLY_PROCESSED`, `SUCCESS`, `ERROR`.
- Chiqarish sababi (`withdrawalReason`), dorixonaga tegishlilari: `RECEIPT_SALE` (chek bo'yicha sotuv), `RETAIL`, `FREE_PRESCRIPTION`
  (bepul retsept), `MEDICAL_PURPOSE`, `EXPIRATION` (muddati o'tgan), `PRODUCT_RECALL`, `DEFECT`, `LOSS`, `DESTRUCTION`,
  `AUTO_DISAGGREGATED` (ochilgan qadoqdan sotuv), `INVENTORY`, `DISTANCE`.
- Qaytarish sababi (`returnReason`): `RECEIPT_RETURN` (chek bo'yicha qaytarish), `RETAIL_RETURN` va boshqalar.
- Hodisa turi (`eventType`): **PDF dagi jadvalda tavsiflar bir qatorga siljigan** (masalan `WITHDRAW` yonida "Release into circulation",
  `RETURN` yonida "Sale to customer"). Kod nomiga qarab tushuning: `INTRODUCTION` — muomalaga kiritish, `WITHDRAW` — muomaladan chiqarish
  (sotuv), `RETURN` — xaridordan qaytish, `OWNER_CHANGE` — egasi o'zgarishi, `WRITE_OFF` — hisobdan chiqarish,
  `OWNER_RETURN` — yetkazib beruvchiga qaytarish, `REVERSAL` — bekor qilish, `STOCK_UPDATE` — inventarizatsiya. [xulosa]
- Muddat, seriya: §9.1/§9.2 javobida `expirationDate`, `productionDate`, `productSeries` — kirimdagi muddat/seriyani shu bilan solishtirish mumkin.

## 9. POS_Med dagi joyi — tavsiya (kod yozilganda)

Bu qaror emas, taklif; qaror qilinsa `docs/DECISIONS.md` ga yoziladi.

1. **Mijoz kodi dorixona tugunida** (`apps/server`, masalan `src/markirovka/aslbelgisi.ts`) — Didox mijozi (`src/edo/didox.ts`) kabi.
   API kalit kassaga tushmaydi; tashkilot sozlamalarida shifrlangan holda (hozir lokal shifrlash yo'q — STATUS "Ma'lum cheklovlar").
2. **Kassa internetga bog'liq bo'lmasligi kerak** (CLAUDE.md 8-qoida). Sotuvdagi tekshiruv: kassa → tugun → API, qisqa kutish
   (masalan 1,5 soniya) va natija keshi. Javob kelmasa — faqat ichki tekshiruv va chek o'tadi, keyin tugun fonda qayta tekshirib,
   salbiy natijada `alerts` yaratadi (7-qoida: chek urilgan — dori berilgan). Salbiy javob kelsa (`WITHDRAWN`, `WRITTEN_OFF`,
   javobda yo'q, `verified:false`) — sotuvni bloklash yoki ogohlantirish **sozlama** bo'lsin (6-qoida), chunki qonunda salbiy natija
   sotuvni bloklaydi (PQ-190, 23.05.2025; tahlil hujjati — CLAUDE.md 9-band), lekin oflayn holatda baribir ishlash kerak.
3. **Kirim:** EHF (Didox 008, `Marks`) dan kodlar olinadi → §9.3 owner-check bilan bizning STIRda ekani tekshiriladi →
   `forbiddenCodes`/`missingCodes` bo'lsa kirim qoralamasida xato. Quti kodi bo'lsa — §9.3/§9.2 `children` bilan yoyiladi.
   §9.1/§9.2 dagi muddat va seriya kirim qatori bilan solishtiriladi (hozir faqat AI 17 bilan solishtiriladi).
4. **Sotuv:** kod fiskal chekka to'liq kiritiladi (fiskal integratsiya). Keyin fon vazifasi §11.1 (`types=SALES_RECEIPT`, sana bo'yicha)
   va §11.5 bilan chek kodlari Asl Belgisida qabul qilinganini tekshiradi; ERROR/WARNING → ogohlantirish.
5. **Inventarizatsiya:** §8 eksport bilan Asl Belgisidagi "bizniki" kodlar ↔ `marking_codes` (holati `in_stock`/`opened`) solishtiriladi.
6. **Limitlar:** so'rovlarni 1000 tadan guruhlash, soniyasiga ≤10 ga mo'ljallangan navbat, 429 da kutib qayta urinish.
7. **Testlar:** `apps/server/test` da API soxta server bilan (haqiqiy javob namunalari sinov muhitidan olingach). Sinov muhitisiz
   javob maydonlarini hujjat misolidan olamiz va STATUS da "Qoralama" deb belgilaymiz.

## 10. Boshlash uchun Azizdan / dorixonadan nima kerak

1. Sinov dorixonasi Asl Belgisi LK da ro'yxatdan o'tgan, tovar guruhi **`pharma`** (va kerak bo'lsa `medicals`, `bio`) ulangan;
   biznes joyi (`businessPlaceId`) LK da bor.
2. LK da Administrator bitta foydalanuvchiga **«API Key Manager»** rolini beradi; integratsiya uchun biznes foydalanuvchiga rollar:
   Default, **Observer «Marking Codes»**, **Observer of Product Descriptions**, hujjatlar uchun **Document Viewer** (chek/hisob-faktura
   turlari), kalitni avtomatik yangilash kerak bo'lsa — API key manager.
3. Shu foydalanuvchiga API kalit (muddati 90 kun) yaratib, uni bizga xavfsiz yo'l bilan beradi (chatga emas).
4. **Sinov muhitiga (`xtrace.stage.aslbelgisi.uz`) kirish** — operator (CRPT Turon) dan so'raladi; u yerda sinov kodlari bo'ladimi.
5. Bir nechta haqiqiy qadoq kodlari (skanerdan) — javobni solishtirish uchun.
6. Operatordan aniqlanadigan savollar — pastda.

## 11. Ochiq savollar (operator / Yordam markazi)

1. ~~Chakana sotuv faqat fiskal chek orqali chiqariladimi?~~ — **yopildi**: ha, `label` orqali [T §2.3]. Qolgan savol: `label` maydonining
   aniq nomi va GS ni ekranlash qoidasi fiskal operator (OFD) protokolida — u shartnomadan keyin beriladi.
2. Hisobdan chiqarish akti (`WRITE_OFF_NOTICE`), yetkazib beruvchiga qaytarish, muddati o'tganini chiqarish — API orqali qilinadimi
   (bu hujjatda metod yo'q) yoki faqat LK da?
3. ~~Ochilgan qadoqdan qisman sotuv qanday ko'rsatiladi?~~ — **yopildi** [T §4.3], 12.4-bo'limga qarang. Qolgan savol: qadoq
   ichidagi birliklar o'lchov birligi kodlari (tabletka 1112469, blister 1116868...) to'liq ro'yxati qayerdan olinadi (tasnif.soliq.uz / milliy katalog).
4. Raqamli `productGroupId` jadvali (pharma = ?).
5. Dasturiy ta'minot yetkazib beruvchi (POS_Med) sifatida alohida shartnoma/ro'yxatdan o'tish kerakmi yoki har dorixona kaliti yetarlimi.
6. `search-by-gtin` yo'lining aniq yozilishi; §9.1 da chakana dorixona boshqa egadagi kodni ko'ra oladimi (Default rol yetarlimi).
7. Rejalashtirilgan 10 so'rov/soniya chegarasi qachondan.

## 12. Sotuvni fiskal chekda ko'rsatish (sotuv tavsiyalari v5.0)

### 12.1 Yo'l [T §2.3]
Kassir qadoqdagi DataMatrix ni skanerlaydi → kassa koddan **identifikatsiya kodini** ajratadi → fiskal chekning `items` qatoriga
`label` rekviziti sifatida qo'yadi → chek OFD ga ketadi → OFD real vaqtda Asl Belgisiga uzatadi → Asl Belgisi sotuvni (muomaladan
chiqarishni) qayd qiladi. **Faqat `label` bo'sh bo'lmagan cheklar Asl Belgisiga uzatiladi.**

- **A varianti (onlayn-NKM va virtual kassa — bizniki):** `label` — satr; **bitta qadoq = bitta `items` qatori.** Bir xil doridan
  3 qadoq sotilsa — chekda 3 ta qator, har birida o'z kodi.
- B varianti (marketpleyslar): `labels` — satrlar massivi, bitta qatorda bir nechta kod. Bitta chekda faqat bitta variant.
- v5.0 da transport qadoq (SSCC) kodi bilan sotish tavsifi **olib tashlangan** (PQ-190, 23.05.2025, 3-band "b") — sotuv faqat
  iste'mol (dorilarda guruh qadog'i yo'q) qadoq kodi bilan.

### 12.2 `label` formati dorilar uchun [T §3.1–3.4, 1-ilova]
Dori kodi: `01` + GTIN(14) + `21` + seriya(**13**) + GS + `91` + kalit(4) + GS + `92` + kripto-dum(44).

| | Nima yoziladi | Uzunlik (GS siz) |
|---|---|---|
| **Tavsiya etilgan** | `01` + GTIN + `21` + seriya — ya'ni bizdagi `'01' + gtin + '21' + serial` | **31** |
| Ruxsat etilgan | Butun o'qilgan satr, **barcha** belgilar va **barcha** GS lar bilan, GS `\u001D` ko'rinishida | **83** |

- Dori uchun `label` uzunligi 31 yoki 83 dan boshqa bo'lsa — format xato. Birinchi 14 belgi faqat raqam. Umumiy minimum 21 belgi.
- Maxsus belgilar OFD protokoli bo'yicha ekranlanadi (JSON da `"` va `\`).
- Noto'g'ri `label` li chek ham Asl Belgisiga tushadi, LK da ko'rinadi, lekin qayta ishlash **xato** bilan tugashi mumkin (kod
  topilmaydi → sotuv qayd qilinmaydi). Buni Open API §11 (hujjatlar va kod xatolari) bilan kuzatish mumkin.
- Kod **registrga sezgir**, lotin harflari, raqamlar va `!"%&'()*+,-./_:;=<>?` belgilarini o'z ichiga oladi [T §3.5].
- 2-ilova namunalari: seriya ichida `91`, `92`, `93` kabi qismlar bo'lishi mumkin (masalan seriya `BacD92t9393`). Shuning uchun kodni
  "AI ni qidirib" bo'lmaydi — faqat GS yoki qat'iy uzunlik bo'yicha ajratiladi.

**POS_Med uchun xulosa:** `packages/domain/src/gs1.ts` aynan shunday ishlaydi — GS siz kelgan dori kodini qat'iy uzunliklar
(13/4/44) bo'yicha tiklaydi (`restoreSeparators`), AI larni GS bo'yicha ajratadi. Hozir kod "skanerdan qanday o'qilgan bo'lsa,
to'liq" saqlanadi va chekka shunday uzatilishi rejalashtirilgan. **Tavsiya:** fiskal chekning `label` iga **tavsiya etilgan 31 belgilik
shaklni** (`'01' + gtin + '21' + serial`) yozish. Sabab: to'liq satr faqat barcha GS lar o'z joyida bo'lsa qabul qilinadi; GS siz
kelgan va tiklanmagan (masalan 17/10 AI qo'shilgan) kodda u buziladi. To'liq satr bazada (`marking_codes`) avvalgidek saqlanadi —
haqiqiylikni tekshirish (Open API §9.4) uchun kerak. **Amalga oshirildi (2026-11-28):** `fiscalLabel()` → `FiscalReceiptItem.markingLabels` (13-bo'lim), qaror `docs/DECISIONS.md` da.

### 12.3 Takroriy kod nazorati [T §4.1, §4.2]
- Markirovkali tovarni kodsiz sotish — qoidabuzarlik; kassa skanerlashni nazorat qilishi tavsiya etiladi. Qaysi tovar markirovkali
  ekanini **MXIK (IKPU) reyestri** bo'yicha aniqlash mumkin.
- Bitta kodni bir necha marta skanerlash (vaqt tejash uchun) → Asl Belgisida "takroriy sotuv" qayd qilinadi va **nazorat organlariga
  uzatiladi**. Kassa kod yagonaligini tekshirishi kerak (tadbirkor / savdo nuqtasi / kassa / smena darajasida).
- Istisnolar: xaridor qaytargan kod (qaytarish cheki bilan) qayta sotilishi mumkin; ochilgan qadoqning qolgan qismi shu kod bilan
  sotilishi mumkin.
- POS_Med da bor: `salePolicy.requireMarkingCodes`, sotilgan kod qayta sotilmaydi, qaytgan kod — `returned`, ochilgan — `opened`
  (`docs/DOMAIN.md` → "Markirovka"). Tugun `MARKING_DOUBLE_SALE` ogohlantirishini yaratadi. Bu tavsiyaga mos.

### 12.4 Donalab (qisman) sotuv [T §4.3]
Chek qatorida: **qadoqning identifikatsiya kodi** (`label`) + **qadoqning MXIK kodi** + **sotilgan birlikning o'lchov birligi kodi**
(tabletka, blister, ampula...) + **shu birlikdagi miqdor**. Ulushni OFD o'zi milliy katalog (Yagona elektron milliy mahsulot katalogi)
asosida hisoblaydi va Asl Belgisiga uzatadi. Qadoq to'liq sotilib bo'lgach, u to'liq muomaladan chiqqan hisoblanadi.

Misol (hujjatdan): Siprofloksatsin 500 mg №100 (10×10), MXIK `03004326002066004`:
- 5 tabletka: o'lchov birligi `1112469` (tabletka), miqdor 5 → qadoqning 5% chiqariladi.
- 2 blister: o'lchov birligi `1116868` (blister 10 dona), miqdor 2 → 20%.

Dorilarni donalab sotish birlamchi (yopiq) qadoq butunligi saqlansa ruxsat etiladi. POS_Med da qisman sotuv bor (`divisible`,
`pack_size`, `opened` + `units_left`); fiskal chek uchun qo'shimcha kerak: tovar kartochkasida **o'lchov birligi kodi**
(birlik bo'yicha sotuv uchun) va chek qatorida shu kod. Bu `docs/DOMAIN.md` dagi 4-ochiq savolga javob.

### 12.5 Skaner talablari [T §3.5]
DataMatrix va GS1 DataMatrix ni o'qish, **registr va tartibni o'zgartirmasdan** o'qish, inversiya (oq fonda qora va aksincha),
maxsus (bosilmaydigan) belgilarni o'qish, EAN-8/13/14. POS_Med `ui/scanner.ts` fizik tugma (`e.code`) bo'yicha o'qiydi va
klaviatura tartibiga bog'liq emas (`docs/QURILMALAR.md`); GS yo'qolsa `restoreSeparators` tiklaydi.

### 12.6 Boshqa faktlar
- Markirovka asoslari: VMQ 737 (20.11.2020), 833 (31.12.2020), **149 (02.04.2022 — dori vositalari va tibbiy buyumlar)** [T §2.1].
- Majburiy: dori vositalari, tibbiy buyumlar va boshqalar; sinov rejimida: **BAD (biologik faol qo'shimchalar)** — dorixonada ham
  sotiladi, kod formati dorilarniki bilan bir xil (31/83).
- Tibbiy buyumlar: dorilardek (31 / 83). Guruh qadog'i bo'yicha hujjat o'ziga zid: §3.4 jadvalida 31/83, 1-ilovada "ko'zda tutilmagan".

## 13. POS_Med dagi amalga oshirilgan qism (2026-11-28, shox `feat/qurilmalar`)

**Holati: QORALAMA — haqiqiy Asl Belgisi bilan SINALMAGAN** (API kaliti va sinov muhiti yo'q). So'rov/javob maydonlari shu hujjatdagi
tavsif va misollardan; testlar soxta API bilan (`apps/server/test/fake-asl.ts`). Kalit bo'lmasa hamma narsa avvalgidek ishlaydi.

### 13.1 Qayerda nima
| Qism | Fayl | Nima qiladi |
|---|---|---|
| Domen qoidalari | `packages/domain/src/aslbelgisi.ts` | `identificationCode`/`fiscalLabel` (31 belgi), `validateFiscalLabel` (31/83), `fullMarkingCode` (§9.4 uchun GS bilan), `isAggregateCode` (SSCC/AIC), `evaluateAslCode` (javob → ok/negative + sabablar), `AslPolicy` va `DEFAULT_ASL_POLICY` |
| Kassa savati | `packages/domain/src/sale.ts` → `checkSaleLine` | kodda `asl.verdict = 'negative'` bo'lsa `MARKING_ASL` (sozlamaga qarab to'xtatadi/ogohlantiradi). Javob yo'q kod — faqat ichki tekshiruv |
| Fiskal chek | `packages/fiscal` → `FiscalReceiptItem.markingLabels` | har bir kod uchun 31 belgilik `label`; `validateFiscalRequest` uni tekshiradi. Qatorni "bitta qadoq = bitta qator" ga bo'lish — haqiqiy OFD moduli ishi (protokol hali yo'q) |
| API mijozi | `apps/server/src/markirovka/aslbelgisi.ts` | §2.1.4 kalit tekshiruvi, §2.1.5 yangilash (chaqirilmaydi), §9.1, §9.3 (100 tadan), §9.4, §10.2, §10.3 (`productCardRaw`, faqat «Kodni sinash»), §10.4 (`productFile` — mahsulot fotosurati, `GET /asl/product-file/:id`), §12.1. §9.2 faqat «Kodni sinash» da (`inspectRaw`). 429 da bir marta qayta urinadi. Xato matnida kalit yashiriladi |
| Tugun xizmati | `apps/server/src/markirovka/service.ts` | kalitni o'qish → kesh (`asl_code_checks`) → API (tranzaksiyadan TASHQARIDA) → natijani saqlash. Sotuvda faqat §9.3 (tezlik), kirimda §9.3 + §9.1 (muddat/seriya); `verifyCrypto` yoqilsa §9.4 |
| Yo'llar | `apps/server/src/modules/markirovka.ts` | `GET/PUT/DELETE /asl/connection`, `POST /asl/connection/check`, `POST /asl/codes/check`, `POST /asl/expand`, `GET /asl/product`, `GET /asl/party/:tin`, `POST /documents/:id/asl-check`, `POST /pos/asl-check` (batafsil `docs/API.md`) |
| Baza | `apps/server/migrations/003_aslbelgisi.sql` | `asl_connections` (kalit AES-256-GCM bilan shifrlangan), `asl_code_checks` (kesh), RLS |
| Kirimni o'tkazish | `documents.ts` → `postReceipt` | tarmoqqa chiqmaydi: keshdagi salbiy natija `receipt = block` da `ASL_NEGATIVE` xatosi, `warn` da `ASL_RECEIPT_NEGATIVE` ogohlantirishi |
| Kassadan kelgan sotuv | `pos.ts` → `ingestSale` | keshda salbiy natijali kod sotilgan bo'lsa `ASL_SOLD_NEGATIVE` ogohlantirishi (sotuv rad etilmaydi — 7-qoida) |
| Kassa yadrosi | `apps/pos/src/core/engine.ts` → `aslCheck`, `aslPolicy` | tugundan so'raydi (`saleTimeoutMs` + 1,5 s), aniq javobni lokal `asl_checks` ga yozadi; `quote()` shundan o'qiydi. `/api/scan` markirovka kodida tekshiruvni o'zi chaqiradi |
| Kassa ekrani | `apps/pos/src/ui/App.tsx` | faqat aniq salbiy javobda qizil xabar; javob kelmasa jim (kassir chalg'imaydi) |
| Boshqaruv paneli | `Sozlamalar → Asl Belgisi` (`Admin.tsx`), kirim hujjati (`Documents.tsx`) | kalit va muhit, kalit muddati (≤14 kun qolsa ogohlantirish), qoidalar; «Kodni sinash» (bitta kodni skanerlab asosiy ma'lumotni ko'rish — oynada faqat kerakli qatorlar, Aziz qarori 2026-12-03; server `POST /asl/inspect` quyidagilarning hammasini qaytaradi: holat va egalik, §9.1/§9.2 tafsiloti — emitent, egasi, sanalar, mamlakat, bojxona, ota quti, sotilgan sana/sabab, qolgan miqdor; kod tarixi; §10.3 to'liq tovar kartochkasi atributlari bilan; dorilar ma'lumotnomasi; ishlovsiz javoblar ham — yig'ish `markirovka/describe.ts` da); kirimda «Asl Belgisida tekshirish» tugmasi va natijalar jadvali; kodlar oynasida «Qutilarni ochish» (SSCC → ichidagi qadoq kodlari) |

**Kalit egasining STIRi.** Kalit faqat o'zi yaratilgan ishtirokchi STIRi bilan ishlaydi (§2.1.4 `isTinCorrect`). Namoyish tashkilotining STIRi
soxta (`300000001`), shuning uchun haqiqiy kalit unda rad etiladi (2026-11-29 da Azizda shunday bo'ldi). Sozlamalar → Asl Belgisi dagi
«Asl Belgisidagi STIR» maydoni (`asl_connections.party_tin`, migratsiya 004) shu holat uchun: bo'sh bo'lsa tashkilot STIRi ishlatiladi.
Kalit "Bearer " yoki qo'shtirnoq bilan nusxalansa, ular olib tashlanadi. Prod/stage tarmoqdan ochiq (2026-11-29 tekshirildi:
kalitsiz so'rovga `[{"code":"unauthorized","service":"sec-party",...}]` qaytadi — xato shakli hujjatga mos).

### 13.2 Qoidalar (sozlama `aslBelgisi`, `apps/server/src/settings.ts`)
- `sale` / `receipt`: `warn` (standart) | `block` | `off`. Standart — ogohlantirish, chunki integratsiya sinalmagan (qaror: `docs/DECISIONS.md`).
- `saleTimeoutMs` (standart 2000): kassa shuncha kutadi, keyin chek tekshiruvsiz davom etadi.
- `cacheMinutes` (standart 30): shu vaqt ichida tekshirilgan kod qayta so'ralmaydi (internet uzilsa ham natija bor).
- `verifyCrypto` (standart o'chiq): §9.4 kripto-tekshiruv.
- Faqat ANIQ salbiy javob hisobga olinadi. Salbiy deb hisoblanadi: ro'yxatda yo'q, `WITHDRAWN`, `WRITTEN_OFF`, `RECEIVED`/`APPLIED`
  (muomalaga kiritilmagan), boshqa egada (`forbiddenCodes`), `WAIT_SHIPMENT`, `verified:false`, muddati o'tgan, sotuvda quti kodi.
  Muddat yoki seriya kirim qatoridan farq qilsa — faqat ma'lumot (to'xtatmaydi).

### 13.2a Haqiqiy tizimdagi birinchi natija (2026-11-29, ishchi muhit)
Aziz o'z kabinetida (STIR 308574024, «Asl Belgisidagi STIR» maydoni orqali) ishchi muhit kalitini kiritdi va dorixonadan chakana
sotib olingan Furatsilin qadog'ini kirim qildi (K-2026-000008). Tekshirildi:
- §2.1.4 kalit tekshiruvi ishladi: `isTinCorrect: true`, `expiresOn` keldi. Xuddi shu kalit **sinov** muhitida `401 invalid-token` —
  kalit faqat o'zi yaratilgan muhitda ishlaydi (dastlab kalit «Sinov» ga saqlangani uchun hamma so'rov jim xato bilan qaytgan).
- §9.3 owner-check biz yuborgan **31 belgilik identifikatsiya kodini** qabul qiladi; boshqa egadagi kod `forbiddenCodes` ga tushdi →
  `ASL_OTHER_OWNER` to'g'ri chiqdi. To'qilgan namoyish kodlari `missingCodes` → `ASL_NOT_FOUND`.
- §9.1 holat (`INTRODUCED`), `expirationDate` va `productSeries` keldi va kirim qatori bilan solishtirildi.
- Kuzatuv: chakana sotib olingan qadoq kodi hali `INTRODUCED` — sotgan dorixona chekda `label` uzatmagan.
- Skanerdan GS siz kelgan haqiqiy kod (`restoreSeparators`) to'g'ri ajratildi.
Hali sinalmagan: kassadagi tekshiruv (qadoq savdo zalida emas edi), §9.4, §10.2, quti kodini ochish.

O'shandan keyin ko'rinadiganlik yaxshilandi: kirimni «O'tkazish» da kodlar o'zi tekshiriladi (salbiy bo'lsa jadval va tasdiq so'rovi);
kassada tekshiruv umuman ishlamasa (kalit xato, internet yo'q) 10 daqiqada bir marta ogohlantiriladi; salbiy javob kod kassada
topilmagan holatda ham ko'rsatiladi.

### 13.3 Sinov muhitida birinchi navbatda tekshiriladiganlar
1. Kalit tekshiruvi (`api-keys/check`) va `expiresOn` formati.
2. §9.3 owner-check: `forbiddenCodes`/`missingCodes` haqiqatan shunday keladimi; biz yuborgan **identifikatsiya kodi** (31 belgi) qabul qilinadimi.
3. §9.3 da muomaladan chiqqan (sotilgan) o'z kodimiz qanday qaytadi — `WITHDRAWN` bilan `results` dami yoki boshqa joyda.
4. §9.1 `expirationDate` vaqt mintaqasi (biz Toshkent sanasiga aylantiramiz: `tashkentDate`).
5. §9.4 tanasi — hujjat misolidagidek **yalang massiv** yuboriladi (tavsif jadvalida `codes` deyilgan). Ikkalasini sinash kerak.
6. §10.2 yo'li `search-by-gtin` (hujjatda `searchby-gtin`/`search-bygtin`).
7. Kassadagi kutish vaqti real tarmoqda yetarlimi (2 s); kesh muddati.
8. Kerakli rollar: Default + «Observer Marking Codes» yetadimi (§9.3 uchun).
9. «Kodni sinash»: §9.2 javobi (`results[].codeData/productData/packageData/markingData/turnoverData`) hujjatdagidekmi; boshqa egadagi
   kodda 307/`forbiddenCodes` qaysi biri keladi. §10.3 yo'li `/product-registry/product/{id}` va kerakli rol («Observer of Product
   Descriptions»); dori kartochkasida qaysi atributlar bor (kodlari hujjatda ro'yxat qilinmagan — hozir hammasi nomi bilan ko'rsatiladi).
   `codeHistory` faqat o'z amallarimizni qaytaradi — boshqa ishtirokchilar hodisalari yo'qligi kutilgan.
   2026-12-02, ishchi muhit (Aziz): §10.3 kartochka atributlari keldi; «Mahsulot fotosurati» (`FILE_LIST`) qiymati
   `{"files":[{"fileName":"<uuid>.png","hashType":"SHA3_256","signature":"..."}]}` ko'rinishida. Endi panel uni §10.4
   (`/product-registry/file/{id}`) bilan rasm qilib ko'rsatadi. Hujjat `id` = «FILE_LIST atribut qiymati» deydi, aniq emas:
   avval `fileName` kengaytmasi bilan, 404 bo'lsa kengaytmasiz so'raladi — qaysi biri ishlashi haqiqiy tizimda tekshirilsin.

### 13.4 Hali yo'q
- Fiskal chekni haqiqatan yuborish (OFD protokoli) — `label` faqat tayyorlanadi.
- Kalitni avtomatik yangilash (§2.1.5) — mijozda metod bor, lekin chaqirilmaydi: yangi kalit faqat javobda ko'rinadi, buni xavfsiz
  saqlash va "API key manager" rolini talab qilish kerak. Hozir panel 14 kun qolganda ogohlantiradi.
- Cheklar Asl Belgisida qanday qayta ishlanganini kuzatish (§11), inventarizatsiya solishtiruvi (§8), EHF dan avtomatik tekshirish.
- Qisman sotuvda o'lchov birligi kodi (12.4).
