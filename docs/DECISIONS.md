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
20. ~~**Retsept ma'lumoti standart holatda ixtiyoriy** (`rxPolicy = warn`)~~ — **bekor, 40-qarorga qarang (943-son qaror, PF-191)**: Rx dori sotilganda kassir ogohlantiriladi, lekin sotuv
    to'xtamaydi. Qat'iy rejim sozlamada qoladi. Sabab: amalda retsept har doim ham bo'lmaydi, kassa navbatni to'xtatib qo'ymasligi kerak.
    Elektron retsept platformasi majburiy bo'lganda bu standart qayta ko'rib chiqiladi.
21. **Foydalanuvchi qo'llanmasi (docs/qollanma) va suratlar har o'zgarishda yangilanmaydi.** Aziz ularni dastur tayyor bo'lgach
    o'zi so'raydi. Ichki hujjatlar (CLAUDE.md, STATUS, DOMAIN, API...) avvalgidek har o'zgarishda yuritiladi.
22. **Smena hisoboti — ichki hujjat**, har doim "FISKAL HUJJAT EMAS" deb belgilanadi; fiskal Z-hisobot fiskal modul bilan birga keladi.

## 2026-11-28 — Asl Belgisi integratsiyasi (Aziz so'rovi: kassa va ombor uchun hozir qo'shish)

23. **Kalit dorixona tugunida, kassaga tushmaydi.** Har bir dorixona o'z biznes-foydalanuvchi API kalitini beradi (kod egaligi uning
    STIRiga bog'liq); kalit `asl_connections` da AES-256-GCM bilan shifrlanadi. Kassa tugundan `POST /pos/asl-check` orqali so'raydi.
24. **Faqat aniq salbiy javob hisobga olinadi; javob yo'q bo'lsa — ichki tekshiruv.** Kassa `saleTimeoutMs` (2 s) kutadi, keyin chek
    davom etadi (8-qoida: dorixona internetga bog'liq emas). Kirimni o'tkazish va kassadan kelgan sotuvni qayd qilish tarmoqqa
    chiqmaydi — faqat tekshiruv keshiga (`asl_code_checks`) qaraydi.
25. **Standart rejim — ogohlantirish (`sale = warn`, `receipt = warn`).** Qonunda (PQ-190) salbiy natija sotuvni to'xtatadi, lekin
    integratsiya haqiqiy tizimda sinalmagan: xato javob butun dorixonani to'xtatmasligi uchun. Sinov muhitida tasdiqlangach `block`
    ga o'tkazish — **Aziz qarori kerak** (pastdagi ro'yxatda).
26. **Chekdagi `label` — 31 belgilik identifikatsiya kodi** (`01`+GTIN+`21`+seriya), to'liq 83 belgilik satr emas (sotuv tavsiyalari v5.0
    tavsiyasi; GS yo'qolgan yoki qo'shimcha AI bor kodda to'liq satr buziladi). To'liq satr bazada saqlanadi (§9.4 uchun).
27. **Sotuvda faqat egalik/holat (§9.3) so'raladi** — tezlik uchun; muddat va seriya (§9.1) kirimda solishtiriladi va faqat ma'lumot
    sifatida ko'rsatiladi (kirim qatoridagi yozuv formati Asl Belgisidagidan farq qilishi mumkin).

28. **Dorilar bazasi — alohida umumiy ma'lumotnoma, kartochkalarga ommaviy yozilmaydi** (2026-11-29). Aziz «kerakli narsalarni olib, kassa va
    omborga yukla» degan; 42 796 MXIK `drug_catalog` ga yuklandi, kartochka undan bir bosishda to'ldiriladi va odam tasdiqlaydi. Sabab: QQS,
    markirovka, saqlash sharoiti, qadoq kodi ma'lumotnomada yo'q; qadoq hajmi harakatdan keyin o'zgarmaydi; kassa sinxroni sahifalanmagan.
29. **Reyestr ma'lumoti faqat tasdiqlangan bog'lanishda** (guvohnoma → MXIK kaliti + savdo nomi aynan mos). O'xshash nomlar va rad etilganlar
    bazaga kirmaydi, alohida fayllarda. Nazorat raqami xato shtrix-kodlar (164) olinmaydi.
30. **Guvohnomasi bekor qilingan dori kassada sotilmaydi** (Aziz qarori, 2026-11-29: «ha to'xtat»). Tovar kartochkasining MXIK kodi
    ma'lumotnomada `annulled` bo'lsa, kassa savatda to'siq qo'yadi (`REG_ANNULLED`). Ro'yxat (33 MXIK) har sinxronda kassaga to'liq keladi va
    oflayn ham ishlaydi. Sozlama `salePolicy.annulledRegPolicy` (`block` standart / `warn` / `off`) — panelda «Sozlamalar». Tugun sotuvni rad
    etmaydi (7-qoida), lekin shunday sotuv kelsa `REG_ANNULLED_SOLD` ogohlantirishini yaratadi.

31. **Kassa bazasi: to'liq shifrlash emas, "sezdirmasdan o'zgartirib bo'lmaslik"** (2026-11-29). Virtual kassa talabi — tashqi dastur
    bazani o'zgartirsa avtomatik blok. `node:sqlite` SQLCipher ni qo'llamaydi, drayverni almashtirish (native modul) butun kassa yadrosiga
    tegadi. Shuning uchun: jurnal zanjiri + imzoli sozlamalar + ma'lumotnoma muhri + imzoli navbat (har qanday o'zgartirish → `TAMPERED`),
    token AES-256-GCM, qurilma kaliti Windows DPAPI da; disk — BitLocker (o'rnatish talabi). To'liq fayl shifrlash — desktop qobig'i
    bosqichida SQLCipher drayveri bilan. Bloklangan kassani dasturning o'zidan ochish yo'li ataylab yo'q — qayta faollashtiriladi.
32. **Kassa seriya raqami kassa identifikatoridan hosil qilinadi** (`PM-XXXX-XXXX-XXXX`, 2026-11-29): alohida ustun va migratsiya kerak
    emas, o'zgarmaydi, kassa oflayn ham biladi. Reyestr boshqa format talab qilsa — faqat `registerSerial` o'zgaradi.
33. **Kassa vaqti tugundan olinadi** (2026-11-29): har sinxronda soat farqi saqlanadi (imzo bilan), chek vaqti `kompyuter soati + farq`.
    5 soniyagacha farq e'tiborsiz. Tugun Windows vaqt sinxroniga tayanadi; fiskal operator vaqti — fiskal modul orqali (keyin).
34. **Kalitlar Windows DPAPI da, joriy foydalanuvchi doirasida** (2026-11-29): faylni boshqa kompyuter yoki boshqa foydalanuvchi ocholmaydi.
    Eski ochiq kalit tekshirib ko'chiriladi; DPAPI ishlamasa dastur to'xtamaydi (ogohlantiradi). Windows xizmati sifatida ishlaganda
    `dpapi-machine` tanlanishi mumkin.
35. **Didox hamkorlik tokeni faqat markaziy serverda; dorixona Didox'ga markaz orqali murojaat qiladi** (Aziz qarori, 2026-11-30). Didox kirishni IP ga bog'laydi (ariza sinov va ishchi muhit IP sini so'raydi), token integratorniki. Markaz umumiy proksi emas — ro'yxatdagi amallar, kirish faqat shartnomadagi STIR nomidan, obuna markazda ham tekshiriladi. Dorixonada faqat foydalanuvchi seansi (`user-key`). Imzo brauzerda (E-IMZO).
37. **Distribyutorlarga buyurtma: buyurtma va prays markazda, Telegram — faqat aloqa kanali** (2026-12-01, Aziz g'oyasi; tafsilot `docs/BUYURTMA.md`).
    Buyurtmaning asl nusxasi va holati markaziy serverda (`orders`), Telegram bot uni yetkazadi va javobni olib keladi; bot ishlamasa buyurtma
    yo'qolmaydi. Bot tokeni faqat markazda (Didox naqshi). Menejer bir martalik havola bilan bog'lanadi (telefon raqami bilan emas).
    Buyurtma faqat joriy praysdan, narx yuborishda muzlatiladi. Yuridik hujjat — EHF (Didox).
38. **Buyurtma: prays va ko'rinish markazda, alohida «Buyurtma» moduli** (Aziz qarori, 2026-12-01): prays-listni hozircha markaziy server
    (operator) yuklaydi — distribyutor o'zi yuklashi keyinroq, o'sha import mexanizmi bilan; narxni qaysi dorixonalar ko'rishini markaziy server
    (operator) hal qiladi — distribyutor kartochkasida «barcha obunachilar» yoki «faqat ro'yxatdagi mijozlar»; tarifda alohida «Buyurtma»
    moduli (`orders`); distribyutordan haq olish keyinroq hal qilinadi. Excel o'qish/yozish tashqi kutubxonasiz (`apps/hub/src/xlsx.ts`):
    SheetJS ning npm versiyasi eskirgan, yangisi faqat o'z CDN idan — ta'minot zanjiri xavfi; eski .xls qo'llab-quvvatlanmaydi.

36. **EHF ni Didox'da qabul qilish faqat kirim o'tkazilgandan keyin** (2026-11-30): imzo — tovarni olganini yuridik tasdiqlash. Tovarsiz hujjat (xizmat) uchun ochiq belgi bilan istisno. Yangi huquq `edo.sign` (egasi, mudir, buxgalter); omborchida yo'q.

## 2026-12-02 — kassa VM 943-son qarorga moslandi (Aziz topshirig'i: bandma-band, taxminan emas)

Manba va to'liq jadval: `docs/VM-943.md`. Qaror (VM 23, VM 393, PF-191 tahrirlari) quyidagi avvalgi qarorlarning ustidan turadi.

39. **Oflayn chegara 48 soat, oshirib bo'lmaydi** (2-ilova 6-band). Avvalgi standart 24 soat edi. Tashkilot kamaytirishi mumkin;
    48 dan katta qiymat sozlamada rad etiladi, eski bazadagi qiymat ham 48 ga cheklanadi (`MAX_OFFLINE_HOURS`). Fiskal modul navbati ham 48.
40. **Retsept dorisi faqat elektron retsept ID bilan** (PF-191, 10.09.2026). **20-qaror (2026-11-28, `rxPolicy = warn`) bekor:** u
    «elektron retsept platformasi majburiy bo'lganda qayta ko'riladi» degan edi — qaror shuni majburiy qildi. Qog'oz retsept qabul
    qilinmaydi, standart `rxPolicy = require`.
    **O'zgartirish (Aziz qarori, 2026-12-02):** paneldagi «Retsept dorisini retseptsiz sotish» tanlovi qaytarildi va yana ishlaydi:
    `require` (standart, qarorga mos yagona variant) — to'siq, `warn` — ogohlantirish, `off` — tekshirilmaydi. Panelda «faqat
    Taqiqlash qarorga mos» izohi. `warn` da chek retsept ID siz urilishi mumkin; tugun `RX_WITHOUT_PRESCRIPTION` ni `off` dan
    boshqa hamma holatda qayd qiladi. Fiskal so'rov tekshiruvi endi faqat berilgan ID formatini tekshiradi.
    Platformada ID ni tekshirish API si yo'q — ID kassir kiritganicha qabul qilinadi, format tekshiriladi.
41. **Markirovka kodi sozlamadan qat'i nazar majburiy** (2-ilova 6-band): kodsiz chek yo'q, bitta chekda takror kod yo'q (qatorlar
    orasida ham), kod ichidagi yaroqlilik muddati (AI 17) yoki partiya muddati o'tgan/yo'q bo'lsa — to'siq (1-ilova 6-band).
    `requireMarkingCodes` endi faqat bazada topilmagan kodga (`MARKING_UNKNOWN`) ta'sir qiladi.
42. **Majburiy rekvizitsiz tovar sotilmaydi** (2-ilova 8-band): MXIK, MXIK o'lchov birligi (qadoq kodi) yoki shtrix-kodi yo'q kartochka
    kassada to'siq beradi. Naqdsiz to'lovda tranzaksiya raqami — 50-qarorga qarang. Fiskal so'rov `validateFiscalRequest` dan o'tmasa modulga bormaydi.
43. **Chek shrifti A (harf ≥ 2 mm)** — 58 mm da 32 belgi. 42 belgili B shrift (2026-11-28 tanlovi) talabga to'g'ri kelmaydi.
    Smena hisobotidagi «ICHKI HISOBOT - FISKAL HUJJAT EMAS» 32 belgiga sig'magani uchun ikki qatorga bo'linadi (mazmuni o'zgarmaydi).
44. **Z-hisobotni kassa yaratmaydi** — smena yopilishida fiskal modul shakllantiradi (`closeShiftWithZ`); modul rad etsa smena ochiq
    qoladi. Z-hisobot rekvizitlari alohida `z_reports` jadvalida (jurnalda): `shifts` jadvaliga ustun qo'shilmadi, chunki smena yozuvining
    jurnal xeshi `select *` dan olinadi va eski smenalar buzilgan bo'lib chiqardi.
45. **Bitta kassa — bitta fiskal modul**: birinchi ishlagan modul seriyasi imzoli meta (`fiscal_module`) ga yoziladi; boshqa modul —
    `FISCAL_MODULE_MISMATCH`. Bog'lashni olib tashlaydigan «tiklash» yo'li qo'shilmadi (13-qoida ruhida) — TXKM orqali hal qilinadi.
46. **Tuzatuvchi chek** (1-ilova 38¹) — alohida chek turi emas, sotuv cheki + `correction` (sabab, asos, asl sana); faqat `pos.refund`
    huquqli xodim. Kvitansiya daftari bo'yicha savdoni kassaga kiritish (33-band) ham shu yo'l bilan.
47. **Qaytarishda xaridor F.I.O. majburiy** (37-band), chekda va tugunda (`sales.refund_buyer`) saqlanadi.
48. **Smena ochishda sana/vaqt tasdig'i** (29-band) — kassir belgilamaguncha smena ochilmaydi (API da ham `timeConfirmed: true`).
    Bu yadro (`engine.openShift`) emas, kassir ekrani + lokal API darajasida: testlar va sinov skriptlari o'zgarmaydi.
49. **Karta terminali va UzQR — faqat ulanish nuqtasi** (`payments.ts`). To'lov natijasi taqlid qilinmaydi; drayver bank bilan
    shartnomadan keyin. Bo'nak / bo'lib to'lash / kredit cheklari va komitent STIR — dorixonada taalluqli emas, qilinmadi.

50. **Tranzaksiya raqami (1-ilova 7-band, rekvizit 9) vaqtincha ixtiyoriy** (Aziz qarori, 2026-12-02, loyiha chatida). Qaror bo'yicha
    majburiy rekvizit, lekin terminal/UzQR integratsiyasigacha kassir uni kiritmasa ham chek uriladi; kiritsa formati tekshiriladi va
    chekka chiqadi. Sabab: raqam qo'lda kiritiladi va har karta to'lovida kassirni sekinlashtiradi; Aziz kuzatuvicha reyestrdagi boshqa
    virtual kassalar ham hozircha bu rekvizitni chiqarmaydi. Xavf: tekshiruvda yoki operator xulosasida «rekvizit yetishmaydi» e'tirozi.
    Terminal yoki UzQR drayveri ulanganda raqam avtomatik to'ladi va maydon yana majburiy qilinadi (`settlePayments`,
    `validateFiscalRequest`, `refund`).
    Shu kuni yana: paneldagi «Retsept siyosati» tanlovi qaytarildi (40-qarordagi o'zgartirish).

## 2026-12-11 — kassa va boshqaruv paneli telefon va planshetda (Aziz topshirig'i)

51. **Alohida mobil ilova emas, mavjud interfeysning o'zi moslashadi.** Bitta kod — bitta qoida: yangi imkoniyat telefonda ham darhol bor.
    Jadvallar telefonda kartochkaga umumiy kod bilan aylanadi (`useTableCards`), sahifalar alohida yozilmaydi. Qoidalar: `docs/DESIGN.md` 8-bo'lim.
52. **Kassa yadrosi avvalgidek faqat `127.0.0.1` da.** Telefon uchun uni tarmoqqa ochish lokal bazani himoya qilish talabini (docs/XAVFSIZLIK.md)
    bo'shashtiradi, shuning uchun ekran yadro turgan qurilmada ochiladi. Android/iOS kassa kerak bo'lsa — alohida qaror (pastdagi ro'yxat).
53. **Telefondagi kassa — alohida tartib, lekin bitta mantiq** (Aziz talabi, 2026-12-11: «juda qulay, sodda, ideal»). Kompyuter ekranini siqish o'rniga
    `phone.tsx` da bosqichma-bosqich yo'l: dori → savat → to'lov → tayyor. Savat va sotuv holati `Workplace` da qoladi, shuning uchun qoidalar
    (to'siqlar, retsept, markirovka, tuzatuvchi chek, qaytarishda F.I.O.) ikkala ko'rinishda aynan bir xil. Tartib: docs/DESIGN.md 8.1.
54. **Telefon/planshet ishi kompyuter ko'rinishi va mavjud jarayonlarni o'zgartirmaydi** (Aziz talabi, 2026-12-11) — faqat ko'rinish, faqat kichik ekranda.
    Kassa yadrosi, tugun va markaz kodiga tegilmaydi. Tekshirish usuli: docs/DESIGN.md 8-bo'lim boshida.

## 2026-12-11 — ekspertizaga tayyorgarlik: kirish va sessiya (Aziz: «1-6 bandni boshla»)

55. **Sessiya serverda.** JWT faqat kim ekanini aytadi, `sid` esa bazadagi sessiyaga bog'laydi (`user_sessions`, `operator_sessions`); har so'rovda
    tekshiriladi. Sabab: «Chiqish» dan keyin ishlaydigan token — ekspertizada eng ko'p uchraydigan topilma. Parolni o'zi almashtirgan odamning
    joriy sessiyasi qoladi, qolganlari yopiladi. Vaqt bazaning soati bo'yicha (`now()`), jarayon soati emas.
56. **Harakatsizlik: panel 30, operator 15 daqiqa, umumiy 8 soat; sozlama faqat kamaytiradi.** Panelning fon so'rovlari (`x-background: 1`) sessiyani
    uzaytirmaydi. Kassada chiqarib yuborish emas, ekran qulfi (5–60 daqiqa, standart 15): savat saqlanadi, smena yopilmaydi.
57. **CAPTCHA qo'llanmaydi** (Aziz qarori, 2026-12-11: «CAPTCHA shart emas»). O'rniga hisob bloki (5 xato → 15 daqiqa) va IP bo'yicha cheklov
    (10/daqiqa, 50/soat). Bloklangan, yo'q va xato parolli hisob bir xil 401 oladi, shuning uchun foydalanuvchiga blok aytilmaydi — u audit
    jurnalida (`login_locked`). `/pos/*` almashinuvi cheklanmaydi (7-qoida).
58. **Namoyish parollari o'zgarmadi.** Ular loginga o'xshash, yangi qoida esa bunday parolni rad etadi. Qoidaga istisno qo'shilmadi: seed hisobni
    tasodifiy parol bilan ochib, namoyish parolining xeshini bazaga o'zi yozadi (faqat `seed.ts`).
59. **HTTP himoyasi alohida paketda** (`packages/http`): tugun, markaz va kassa lokal API bir xil sarlavha va cheklovdan foydalanadi.
    `X-Forwarded-For` ga faqat shu kompyuterdagi proksidan ishoniladi, aks holda mijoz IP ni soxtalashtirib cheklovni chetlab o'tardi.
60. **Birinchi `/setup` faqat shu kompyuterdan yoki kalit bilan** — markazda ham, tugunda ham (tugun lokal tarmoqda `0.0.0.0` da tinglaydi).
61. **Huquq jadvali koddan olinadi.** Yo'llar `onRoute` dan, huquq haqiqiy javobdan aniqlanadi; jadval hujjati testda solishtiriladi.
    Shu tekshiruv topgan kamchiliklar tuzatildi: hujjat yo'llarida sxema huquqdan oldin tekshirilardi; boshqa filial qoralamasini o'z
    filialiga o'tkazib olish, boshqa filial cheki va ogohlantirishiga tegish mumkin edi.

## 2026-12-11 — Android kassa (Aziz: «Kassa Android uchun kerak»)

62. **Android kassa — o'sha yadro va interfeys, Java faqat qobiq** (docs/ANDROID.md). Sotuv, yaxlitlik va sinxron kodi ko'chirilmaydi va qayta
    yozilmaydi: ikki nusxa vaqt o'tib farq qiladi, ekspertizada esa ikki dastur bo'ladi. `node:` modullarining o'rnini bosuvchilar testda Node bilan solishtiriladi.
    Rad etilgani: nodejs-mobile (`node:sqlite` yo'q), yadroni kompyuterda qoldirib ekranni tarmoqdan ochish (52-qaror), Kotlin'da qayta yozish.
63. **Yadro va interfeys ikki alohida sahifada**, orada faqat so'rov ko'prigi: kompyuterdagi chegara saqlanadi, tarmoq porti ochilmaydi.
64. **Gradle va tashqi Java kutubxonasi yo'q.** SDK vositalari bilan skript yig'adi: tekshiriladigan narsa kam, ta'minot zanjiri qisqa (X7).

## 2026-12-19 — printerni kassir tanlaydi (Aziz talabi)

65. **Kassada printer sozlash bo'limi; cheklar faqat belgilangan printerdan.** Kompyuterda ham, Android'da ham bitta oyna va bitta
    yo'llar (`/api/printers`, `/api/printer/settings`). Belgilangan printer ishlamasa chek boshqa printerga o'zicha ketmaydi —
    aks holda chek ofis printeridan yoki begona qurilmadan chiqib ketishi mumkin. Kompyuterda «Avtomatik» (USB chek printerini
    o'zi topish) tanlov sifatida qoldi: bitta printerli dorixonada sozlashsiz ishlaydi. Android'da «o'zi topish» yo'q.
66. **Android'da Bluetooth printer telefon sozlamalarida juftlanadi, ilova faqat juftlanganlarni ko'rsatadi.** Shunda ilovaga
    qidiruv (`BLUETOOTH_SCAN`) va joylashuv ruxsati kerak emas — faqat `BLUETOOTH_CONNECT`. Tashqi Java kutubxonasi qo'shilmadi (64-qaror).
67. **Tarmoq printeri faqat ichki tarmoq manzili bilan.** Kassa tashqi manzilga bayt yubormaydi (X-qoidalar ruhida: chiquvchi
    so'rovlar cheklangan).

## Azizdan kutilayotgan qarorlar

- Operator paneli: ikki bosqichli kirish (TOTP) va alohida manzil + IP ro'yxati (XAVFSIZLIK.md X10) qachon qilinadi.

- Android kassa uchun chek printeri qaysi bo'ladi (Bluetooth yoki tarmoq, model) — docs/ANDROID.md «Hali yo'q».

- Distribyutordan buyurtma uchun haq olinadimi va qanday (DECISIONS 38 — keyinroq).

- Didox API ga kirishni sotib olish — «bitta tashkilot» nimani anglatishi aniqlangach (`docs/DIDOX.md`).

- Asl Belgisi salbiy natijasida kassa sotuvni to'xtatsinmi (`block`) — sinov muhitida tekshirilgandan keyin. Hozir ogohlantirish.

- Obuna nimaga qarab hisoblanadi: hozir tarifda kassalar va filiallar soni chegarasi bor, narx esa oylik bitta summa.
  Har bir kassa uchun alohida narx kerak bo'lsa, tarif modeli o'zgartiriladi.
- Bir nechta binodagi filiallar: bitta tugunga tarmoq orqali ulanish yetarlimi yoki har bir filialda o'z tuguni (oflayn) kerakmi.
- Imtiyozli va cheklangan davr uzunligi, sotuvni to'liq to'xtatish sharti — ofertada qanday yoziladi (huquqshunos bilan).

- Fiskalizatsiya yo'li: A (reyestrdagi hamkor kassa) yoki C (o'z virtual kassani reyestrga kiritish). `FiscalModule` ning haqiqiy amalga oshirilishi shunga bog'liq.
- Desktop qobig'i va o'rnatuvchi qachon kerak (birinchi sinov dorixonasi oldidan).
- Birinchi sinov dorixonasi va uning joriy tizimi (Excel / 1C) — import formati shunga qarab yoziladi.
- Server qayerda joylashadi (O'zbekistondagi data-markaz talabi bo'yicha huquqshunos xulosasi).
