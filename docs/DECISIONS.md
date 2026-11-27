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

## Azizdan kutilayotgan qarorlar

- Fiskalizatsiya yo'li: A (reyestrdagi hamkor kassa) yoki C (o'z virtual kassani reyestrga kiritish). `FiscalModule` ning haqiqiy amalga oshirilishi shunga bog'liq.
- Desktop qobig'i va o'rnatuvchi qachon kerak (birinchi sinov dorixonasi oldidan).
- Birinchi sinov dorixonasi va uning joriy tizimi (Excel / 1C) — import formati shunga qarab yoziladi.
- Server qayerda joylashadi (O'zbekistondagi data-markaz talabi bo'yicha huquqshunos xulosasi).
