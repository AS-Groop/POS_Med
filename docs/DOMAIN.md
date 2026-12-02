# Dorixonaga xos qoidalar va ularning koddagi o'rni

Talablar manbasi — tahlil hujjati: https://claude.ai/artifact/1yTT8uKa6L8jUsH9UGZ7XF.
Bu yerda qoida qisqacha, kodda qayerda amalga oshirilgani va qanday sozlanishi yozilgan.

## Partiya va miqdor

- Hisob birligi — partiya: tovar + seriya + yaroqlilik muddati + baza narx + kirim narxi + sotuv narxi (`batches`).
- Miqdor baza birlikda (tabletka, ampula...). `products.pack_size` — qadoqdagi birliklar; `divisible` — bo'lib sotish mumkinmi.
  Qadoq hajmini tovar bo'yicha harakat bo'lgach o'zgartirib bo'lmaydi (yangi kartochka yaratiladi).
- Chiqim FEFO bo'yicha (`allocateFefo`): muddati yaqin partiya birinchi; muddati o'tgan va bloklangan partiyalar chetda.
  Skanerlangan markirovka kodi bo'lsa — o'sha kodning partiyasi.
- Yaroqlilik muddati kuni ham sotish mumkin, ertasidan boshlab taqiqlanadi.

## Markirovka (Asl Belgisi)

Asl Belgisi Open API bilan bog'lanish: `docs/ASL-BELGISI.md` (13-bo'lim — amalga oshirilgani, qoralama, haqiqiy tizimda sinalmagan).
Quyidagilar ichki hisob qoidalari; Asl Belgisi tekshiruvi ularning USTIGA qo'shiladi va faqat aniq salbiy javobda ishlaydi:
- Kassa: kod skanerlanganda tugun orqali egalik/holat so'raladi (`saleTimeoutMs`); salbiy → `MARKING_ASL` (sozlama `aslBelgisi.sale`: block/warn/off).
- Kirim: «Asl Belgisida tekshirish» natijasi o'tkazishda ishlatiladi (`aslBelgisi.receipt`); tekshirilmagan kod to'xtatilmaydi.
- Chekdagi `label` — `fiscalLabel()`, 31 belgi.


- Har bir qadoq kodi kirimda saqlanadi (`marking_codes`, kalit = GTIN + seriya raqami), chekda ko'rsatiladi va sotilgach `sold` bo'ladi.
- Kod to'liq holda (skanerdan o'qilganidek) saqlanadi va chekka/EHFga shunday uzatiladi.
- Kirim: markirovkalangan tovarda kodlar soni = qadoqlar soni; koddagi GTIN tovar shtrix-kodiga, koddagi muddat (AI 17) qatordagi muddatga mos kelishi kerak; kod avval kirim qilinmagan bo'lishi kerak.
- Sotuv: kodsiz sotish taqiqlangan (sozlama `salePolicy.requireMarkingCodes`); sotilgan, qaytgan yoki hisobdan chiqarilgan kod qayta sotilmaydi.
- Qisman sotuv: qadoq ochilganda kod `opened` holatiga o'tadi va `units_left` kamayadi; qolgani keyingi cheklarda shu kod bilan sotiladi.
- Qaytarish: kod `returned`, joyi karantin. Hisobdan chiqarish: `written_off`. Yetkazib beruvchiga qaytarish: `supplier_returned`.
- Ko'chirishda markirovkali tovar butun qadoqlarda va kodlari bilan ko'chiriladi.

## Narx

- Retsept (Rx) dorilari: chakana narx ≤ baza narx × (1 + ustama chegarasi) × (1 + QQS) va ≤ referent narx. Standart chegara 20% (`pricing.rxRetailMarkupCapBp`).
- Retseptsiz dorilar va tibbiy buyumlar: erkin narx, lekin kirim narxidan past emas (`price.override` huquqi va sabab bilan istisno).
- Tekshiruv uch joyda: kirimni o'tkazishda, narxni o'zgartirishda, kassada (va server chekni qabul qilganda qayta tekshiradi).
- Har bir narx o'zgarishi `price_history` va audit jurnaliga yoziladi.

## Retsept

- `products.rx` — retsept bo'yicha beriladi. **943-son qaror, 2-ilova 6-band (PF-191, 10.09.2026):** retsept dorisi FAQAT elektron retsept bilan sotiladi, chekda retsept ID majburiy. Standart sozlamada (`salePolicy.rxPolicy = require`) kassa elektron retsept ID kiritilmaguncha (format: `isValidPrescriptionId`) sotmaydi; qog'oz retsept qabul qilinmaydi. Panelda (Sozlamalar → Qoidalar) tashkilot `warn` (faqat ogohlantirish) yoki `off` (tekshirmaslik) ni tanlashi mumkin — Aziz qarori 2026-12-02; bular qarorga mos emas va panelda shunday yozilgan. `off` dan boshqa holatda elektron retseptsiz Rx sotuv tugunga kelsa `RX_WITHOUT_PRESCRIPTION` ogohlantirishi.
- Elektron retsept platformasi bilan tekshiruv yo'q (`Prescription.verified = false`): ochiq API hujjati topilmagan.
- Bemor ma'lumoti (JShShIR, tashxis) hozir saqlanmaydi — faqat retsept raqami va ixtiyoriy shifokor.

## Nazoratdagi dorilar (predmet-miqdoriy hisob)

`products.controlled`: `narcotic`, `psychotropic`, `potent`. Hisobot `/reports/controlled-journal`: davr boshi, kirim, chiqim, davr oxiri — partiya bo'yicha.
Inventarizatsiyani faqat shu dorilar bo'yicha boshlash mumkin (`scope: controlled`).

## Chek va to'lov

- Qator summasi = qadoq narxi × birliklar / qadoq hajmi (yarmidan yuqoriga yaxlitlanadi).
- Chek chegirmasi qatorlarga mutanosib taqsimlanadi; QQS chegirmadan keyingi summadan ajratiladi.
- To'lov: naqd, karta, QR yoki aralash. Karta to'lovida karta turi (shaxsiy, korporativ, ijtimoiy) majburiy; tranzaksiya raqami (RRN / QR to'lov ID) kiritilsa qayd qilinadi va chekka chiqadi — qarorda majburiy rekvizit, terminal integratsiyasigacha vaqtincha ixtiyoriy (DECISIONS 50).
  Naqd bo'lmagan to'lov chek summasidan oshmaydi; qaytim faqat naqddan.
- Qaytarish: asl chek bo'yicha, qisman bo'lishi mumkin; qisman qaytarishlar yig'indisi asl summaga tiyingacha teng. Qaytgan dori karantinga tushadi.
- Chekdagi rekvizitlar: `apps/pos/src/core/receipt.ts` va `FiscalReceiptRequest` (`packages/fiscal`).

## Seriyani bloklash (chaqirib olish)

`POST /recalls` — tovar + seriya bo'yicha barcha partiyalarni bloklaydi; kassaga keyingi sinxronda yetib boradi va sotuv bloklanadi.

## Rollar

`packages/domain/src/roles.ts`: egasi, mudir, provizor-kassir, omborchi, buxgalter, faqat ko'ruvchi. Parol: kassir uchun kamida 6, mudir va egasi uchun 8 belgi.

## Obuna

Qoidalar `packages/domain/src/license.ts` da, to'liq tavsif ARCHITECTURE.md ("Obuna va litsenziya").
Qisqasi: muddat tugashiga 7 kun qolganda ogohlantirish; keyin imtiyozli davr; keyin EHF, hisobotlar va yangi kirim yopiladi;
oxirida sotuv to'xtaydi. Ma'lumotni ko'rish va yuklab olish (Sozlamalar → Obuna va ulanish → CSV) har doim ochiq.

## Ochiq savollar ("tekshirish kerak")

Bular tadqiqotda aniqlanmagan yoki manbalar zid; kodda taxmin sozlama sifatida qo'yilgan.

1. Ustama QQSsiz baza narxdan hisoblanadi deb qabul qilingan — huquqshunos bilan tasdiqlash kerak.
2. Referent narx QQS bilan yoki QQSsiz e'lon qilinishi (`pricing.referentIncludesVat`, standart: QQS bilan).
3. ~~Oflayn chegara: 24 yoki 48 soat~~ — javob bor: 943-son qaror (VM 23, 23.01.2026 tahriri), 2-ilova 6-band — **48 soat**. Sozlamada kamaytirish mumkin, oshirib bo'lmaydi (`MAX_OFFLINE_HOURS`, docs/VM-943.md).
4. ~~Ochilgan (qisman sotilgan) markirovkali qadoq kodini chekda qanday ko'rsatish~~ — javob bor (Asl Belgisi sotuv tavsiyalari v5.0, §4.3):
   chek qatorida qadoq kodi + qadoq MXIK + sotilgan birlik o'lchov kodi + miqdor; ulushni OFD hisoblaydi. Batafsil `docs/ASL-BELGISI.md` 12.4.
   Qolgani: tovar kartochkasida o'lchov birligi kodi yo'q — fiskal modul bilan qo'shiladi.
5. ~~Retseptsiz Rx sotuvni kassa bloklashi rasmiy talabmi~~ — ha: 943-son qaror 2-ilova 6-band (PF-191), faqat elektron retsept ID bilan.
6. Markirovka jarimalari shkalasi (0,2–2% yoki 2/20%) — huquqshunos bilan.
7. Bemor ma'lumotini saqlash (elektron retsept paydo bo'lgach): shaxsga doir ma'lumotlar O'zbekiston hududidagi serverda bo'lishi talabi.
8. EHF 008 dagi `Count` — qadoqlar soni deb qabul qilingan; `Marks` tuzilmasi (`KIZ` massivi) haqiqiy hujjatda tekshirilishi kerak.

## Kassa faqat savdo joyidan sotadi

Har bir kassa bitta savdo joyiga (`registers.sale_location_id`, odatda "Savdo zali") bog'langan va faqat shu joydagi partiya,
qoldiq va markirovka kodlarini oladi. Kirim "Zaxira ombor"ga qilingan bo'lsa, tovar kassada sotilmaydi — omborchi uni
boshqaruv panelida **Ko'chirish** hujjati bilan savdo zaliga o'tkazishi kerak (markirovkalangan tovarda kodlari bilan).
Kassir chalg'imasligi uchun tugun sinxronda filialning boshqa joylaridagi (`storage`, `fridge`; karantin emas) qoldiqni ham yuboradi
(`elsewhere`), kassa esa uni faqat xabar sifatida ko'rsatadi: "savdo zalida yo'q, lekin «Zaxira ombor»da 1 qadoq bor — ko'chiring".
