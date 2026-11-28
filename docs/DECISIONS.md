# Qarorlar jurnali

Yangi muhim qaror qabul qilinganda shu yerga sana bilan qo'shiladi. Aziz tasdiqlagan qarorlar alohida belgilanadi;
qolganlari — ishlab chiqishdagi tanlov, u o'zgartirishi mumkin.

## 2026-11-27 — boshlang'ich to'plam (Aziz texnologiyani tanlashni topshirgan)

1. **TypeScript monorepo, umumiy domen paketi.** Kassa oflayn hisoblaydi, server qayta tekshiradi — qoida bitta joyda bo'lishi kerak.
   Muqobil (.NET desktop + alohida server) ikki tilda ikki nusxa qoida degani edi.
2. **Kassa — lokal Node yadro + SQLite + brauzer interfeysi**, desktop qobig'i keyin. Yadro interfeyssiz testlanadi; qobiq (Electron yoki Tauri)
   tanlovi fiskal modul drayveri qanday texnologiyada kelishiga bog'liq, shuning uchun hozir qotirilmadi.
3. **PostgreSQL + RLS, bitta umumiy baza.** Yirik tarmoq alohida baza so'rasa, keyin ajratish mumkin.
4. **ORM yo'q, SQL migratsiya fayllari.** Ombor hisobi so'rovlari ochiq ko'rinishi va nazorat qilinishi kerak.
5. **Miqdor baza birlikda butun son; pul tiyinda.** Qisman sotuvda kasr paydo bo'lmaydi; EHF aniqlik talablariga mos.
6. **Bitta `documents` jadvali** (kirim, ko'chirish, hisobdan chiqarish, qaytarish, inventarizatsiya) + alohida `sales`.
   Hujjatlar bir xil hayot sikliga ega; cheklar hajmi va shakli boshqa.
7. **Sinxron kursori tranzaksiya raqami (xid8) bo'yicha**, ketma-ketlik raqami emas — parallel yozuvlarda o'tkazib yuborish bo'lmasligi uchun.
8. **Server kassa chekini rad etmaydi**, ogohlantirish yaratadi. Chek urilgan paytda dori berilgan.
9. **Fiskal chegarasi alohida paket**, standart holat "ulanmagan → chek urilmaydi". Sinov rejimi ochiq belgilanadi.
   Bu tadqiqot xulosasidan kelib chiqqan qat'iy cheklov: haqiqiy chek chiqarayotgandek ko'rsatilmaydi.
10. **EHF provayderi interfeysi + JSON import.** Didox ixtiyoriy; hamkorlik tokenisiz ham kirim ishlaydi.
11. **Standart siyosat qat'iy:** Rx retseptsiz sotilmaydi, markirovkali tovar kodsiz sotilmaydi va kirim qilinmaydi. Sozlamada yumshatish mumkin.
12. **Qaytgan dori karantinga**, qayta sotuvga emas.

## 2026-11-27 — dorixonada oflayn ishlash va operator nazorati (Aziz talabi)

Aziz talabi: kassa ham, boshqaruv paneli ham dorixonada o'rnatiladi va internet uzilganda ishlaydi; asosiy server Azizda,
u barcha dorixonalarni kuzatadi va obuna to'lanmasa modullarni cheklaydi.

13. **Dorixona tuguni + markaziy server.** Avvalgi server dorixona ichidagi tugunga aylandi (kod o'zgarmadi, ustiga litsenziya va
    markaz bilan aloqa qo'shildi); operator uchun alohida `apps/hub` va `apps/operator` yozildi. Muqobil — panelni brauzerda oflayn
    keshlash — ombor amallarini ikki tomonda ziddiyatsiz yuritishni talab qilardi va ancha murakkab.
14. **Litsenziya imzolangan va oflayn tekshiriladi**, alohida "token tarqatish" yo'q: u mavjud fon aloqasi orqali yangilanadi.
15. **Cheklash bosqichma-bosqich**, ko'rish va eksport hech qachon yopilmaydi, kassa cheki har doim qabul qilinadi.
    Standart: 5 kun imtiyozli + 10 kun cheklangan; har bir dorixona uchun sozlanadi.
16. **Markazda nusxa umumiy ko'rinishda (jsonb)**, sxema takrorlanmaydi. Operator ko'rishi sababli va jurnal bilan.
17. **To'lov qo'lda qayd qilinadi** (bank o'tkazmasi, naqd). To'lov tizimlari (Click, Payme) bilan avtomatik bog'lash keyingi bosqich.

## 2026-11-28 — kassa qurilmalari va ekrani (Aziz bilan ish jarayonida)

18. **Chek printeri: drayversiz, xom ESC/POS.** Kassa USB chek printeriga usbprint.sys orqali to'g'ridan-to'g'ri yozadi;
    `window.print()` ishlatilmaydi. Kirill bor chek rasm qilib (GS v 0), mayda bo'laklarda tanaffus bilan yuboriladi. Batafsil: `QURILMALAR.md`.
19. **Dori nomi asl yozuvida chop etiladi** (kirill bo'lsa kirillda); chek rekvizitlari davlat tilida, lotinda. Fiskal chekda nom
    yozuviga talab bor-yo'qligi fiskal operator bilan aniqlanadi (`POS_PRINTER_MODE=text` bilan hammasi lotinda chiqadi).
20. **Retsept ma'lumoti standart holatda ixtiyoriy** (`rxPolicy = warn`): Rx dori sotilganda kassir ogohlantiriladi, lekin sotuv
    to'xtamaydi. Qat'iy rejim sozlamada qoladi. Sabab: amalda retsept har doim ham bo'lmaydi, kassa navbatni to'xtatib qo'ymasligi kerak.
    Elektron retsept platformasi majburiy bo'lganda bu standart qayta ko'rib chiqiladi.
21. **Foydalanuvchi qo'llanmasi (docs/qollanma) va suratlar har o'zgarishda yangilanmaydi.** Aziz ularni dastur tayyor bo'lgach
    o'zi so'raydi. Ichki hujjatlar (CLAUDE.md, STATUS, DOMAIN, API...) avvalgidek har o'zgarishda yuritiladi.
22. **Smena hisoboti — ichki hujjat**, har doim "FISKAL HUJJAT EMAS" deb belgilanadi; fiskal Z-hisobot fiskal modul bilan birga keladi.

## Azizdan kutilayotgan qarorlar

- Obuna nimaga qarab hisoblanadi: hozir tarifda kassalar va filiallar soni chegarasi bor, narx esa oylik bitta summa.
  Har bir kassa uchun alohida narx kerak bo'lsa, tarif modeli o'zgartiriladi.
- Bir nechta binodagi filiallar: bitta tugunga tarmoq orqali ulanish yetarlimi yoki har bir filialda o'z tuguni (oflayn) kerakmi.
- Imtiyozli va cheklangan davr uzunligi, sotuvni to'liq to'xtatish sharti — ofertada qanday yoziladi (huquqshunos bilan).

- Fiskalizatsiya yo'li: A (reyestrdagi hamkor kassa) yoki C (o'z virtual kassani reyestrga kiritish). `FiscalModule` ning haqiqiy amalga oshirilishi shunga bog'liq.
- Desktop qobig'i va o'rnatuvchi qachon kerak (birinchi sinov dorixonasi oldidan).
- Birinchi sinov dorixonasi va uning joriy tizimi (Excel / 1C) — import formati shunga qarab yoziladi.
- Server qayerda joylashadi (O'zbekistondagi data-markaz talabi bo'yicha huquqshunos xulosasi).
