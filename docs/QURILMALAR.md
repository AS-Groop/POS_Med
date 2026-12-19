# Kassa qurilmalari: chek printeri va shtrix-kod skaneri

Bu hujjat kassa kompyuteriga chek printeri va skanerni ulash, sozlash va nosozlikni topish tartibi.
Kod: `apps/pos/src/core/printer.ts`, `apps/pos/src/core/print-raw.ps1`, `apps/pos/src/ui/scanner.ts`.

## Qisqacha

| Qurilma | Qanday ishlaydi | Sozlash kerakmi |
|---|---|---|
| USB chek printeri (58/80 mm, ESC/POS) | Kassa yadrosi printerni o'zi topadi va chekni to'g'ridan-to'g'ri USB orqali yuboradi. Chek to'lovdan keyin **avtomatik** chiqadi | Yo'q. Drayver ham, administrator huquqi ham shart emas |
| Shtrix-kod / DataMatrix skaneri (USB, klaviatura rejimi) | Skaner kodni klaviatura kabi "yozadi" va Enter bosadi. Kassa buni tezligidan taniydi | Yo'q. Skaner "USB HID Keyboard" rejimida va kod oxirida Enter (CR) bilan bo'lishi kerak (odatda zavod sozlamasi shu) |

## Chek printeri

### Nega `window.print()` emas

Avval "Chop etish" tugmasi brauzerning `window.print()` oynasini ochardi. U Windowsdagi **standart** printerga yuboradi
(ko'pincha ofis A4 printeri), har safar tasdiq so'raydi va chek printeri uchun Windows navbati (drayver) bo'lishini talab qiladi.
Arzon termoprinterlar (masalan POS58) uchun Windows o'zi drayver o'rnatmaydi: qurilma faqat "USB Printing Support" sifatida
ko'rinadi va printerlar ro'yxatida bo'lmaydi. Shuning uchun chek chiqmasdi.

### Hozir qanday ishlaydi

1. Chek matni (`receipt.ts`) `encodeEscPos()` bilan ESC/POS baytlariga aylanadi: printerni boshlash, **A shrift** (12×24 nuqta),
   matn, qog'oz surish, kesish (kesgichi yo'q printer bu buyruqni e'tiborsiz qoldiradi). Qator kengligi printer kengligidan
   (`columns` = nuqta / 12): 58 mm — **32 belgi**, 80 mm — 48 belgi.
   **943-son qaror, 1-ilova 7-band (.txt 107):** qog'oz ≥ 55 mm, harf (belgi) balandligi ≥ 2 mm. 203 dpi da 1 mm = 8 nuqta:
   A shriftda katta harf ~17 nuqta (~2,1 mm), B shriftda (9×17) ~12 nuqta (~1,5 mm) — **B shrift talabga to'g'ri kelmaydi**,
   shuning uchun 2026-12-02 dan standart A (avval B, 42 belgi edi). Rasm rejimida `print-raw.ps1` katta «H» harfini o'lchab, u
   kamida 17 nuqta (`MinCapDots`, 2,13 mm) bo'lguncha vertikal masshtablaydi.
   **QR-kod (rekvizit 25, ≥ 30×30 mm):** chek matnidagi `[QR] <havola>` qatori (faqat fiskal moduldan kelgan `qrUrl` bo'lsa) printerning
   o'z buyrug'i `GS ( k` (model 2, xato tuzatish M) bilan markazda bosiladi. Modul kattaligi `qrLayout()` da QR ≥ 240 nuqta (30 mm)
   bo'ladigan qilib tanlanadi; sig'masa chop etish xato beradi (kichik QR chiqarilmaydi). Sinov chekida QR yo'q.
   Haqiqiy printerda harf va QR o'lchamini lineyka bilan tekshirish — o'rnatishda (2026-12-02 holatida POS58 da ko'rilmagan).
2. **Lotin chek — matn rejimida.** Chekda faqat lotin harflari bo'lsa, u printerning o'z shrifti bilan chiqadi (eng tez yo'l).
   Tinish belgilari ASCII ga keltiriladi: `‘ ’ ʻ` → `'`, `—` → `-`.
   `№` → `No` (bu belgilar uchun rasm rejimi yoqilmaydi — aks holda har bir chek rasm bo'lib ketadi).
   **Kirill bor chek — rasm rejimida.** Chekda kirill (yoki ASCII muqobili yo'q boshqa harf) bo'lsa, butun chek Windows
   shrifti (Consolas) bilan bir bitli rasmga chiziladi va printerga rastr buyrug'i (`GS v 0`) bilan yuboriladi. Sababi — arzon
   printerlarning kod sahifalari har xil (CP437, CP866, xitoycha GB18030...) va o'zbek kirill harflari (қ, ғ, ҳ) ularning
   hech birida yo'q; rasm esa har qanday ESC/POS printerda bir xil chiqadi. Rasmni `print-raw.ps1` dagi `RENDER` buyrug'i chizadi
   (har bir belgi o'z katagida, shuning uchun ustunlar siljimaydi), baytlarga `encodeEscPosRaster()` aylantiradi.
   **Rasm bo'laklab yuboriladi.** Rasm 24 nuqta qatorli bo'laklarga bo'linadi, har bir bo'lak USB ga alohida yoziladi va
   orasida 40 ms tanaffus qilinadi (`BAND_PAUSE_MS`). Sababi: arzon printerning qabul buferi kichik; butun rasm bir yo'la
   yuborilsa baytlar yo'qoladi va rasmning qolgani matn sifatida — xitoycha belgilar bo'lib — bosiladi (POS58 da aynan shunday
   bo'lgan, 2026-11-28). Bu qoidani olib tashlamang. Windows navbatiga (`queue:`) esa bitta hujjat bo'lib ketadi — oqimni
   spooler boshqaradi.
   Rasm chizib bo'lmasa (Windows emas yoki yordamchi xatosi), chek lotinga o'girilgan matn bilan chiqadi (`toPrinterAscii`) —
   chek baribir chiqishi kerak.
3. Baytlarni Windowsga `print-raw.ps1` yuboradi. U bitta doimiy PowerShell jarayoni sifatida ishga tushadi (C# qismi bir marta
   kompilyatsiya qilinadi), keyingi har bir chek ~20 ms da ketadi. Ikki yo'li bor:
   - **USB** — usbprint.sys qurilmasiga (`\\?\USB#VID_...#{28d78fad-5a12-11d1-ae5b-0000f803a8c2}`) to'g'ridan-to'g'ri yozish;
   - **QUEUE** — o'rnatilgan Windows printeriga RAW turida (agar printerga drayver o'rnatilgan bo'lsa).
4. Kassa ishga tushganda printerni oldindan qidiradi (konsolda `Chek printeri: POS58 USB Printer (USB)` yozuvi).
   USB kabel qayta ulanib, qurilma yo'li o'zgarsa — bir marta qayta qidiradi.
5. Chek urilganda (`/api/checkout`, `/api/refund`) chek darhol chop etiladi. **Chop etish xatosi sotuvni bekor qilmaydi**
   (CLAUDE.md, 7-qoida ruhida): chek oynasida qizil ogohlantirish chiqadi, kassir printerni tekshirib "Chop etish" ni bosadi.

### Printer sozlamalari bo'limi (kassir tanlaydi)

Aziz talabi (2026-12-19): kassada — kompyuterda ham, Android'da ham — printer sozlash bo'limi bo'lsin, unda barcha mavjud printerlar
ko'rinsin, kassir bittasini belgilasin va cheklar **faqat shu printerdan** chiqsin.

Kassada: **Kassa → Printer sozlamalari** (`PrinterSettingsDialog`, menus.tsx; telefon ko'rinishida ham shu menyu).

| Qism | Nima qiladi |
|---|---|
| Printerlar ro'yxati | Kompyuterda: USB chek printerlari (drayversiz) va Windowsda o'rnatilgan barcha printerlar. Android'da: juftlangan Bluetooth qurilmalari va USB (OTG) printerlar. PDF/faks kabi navbatlar «chek printeri emas» belgisi bilan ko'rinadi |
| «Avtomatik» (faqat kompyuter) | Hech narsa belgilanmagan holat: kassa ulangan USB chek printerini o'zi topadi (avvalgi xulq) |
| «Chop etilmasin» | Chek faqat ekranda |
| Tarmoq printerini qo'shish | IP manzil va port (odatda 9100). Faqat ichki tarmoq manzili qabul qilinadi (10.x, 172.16–31.x, 192.168.x, 169.254.x, 127.x) |
| Qog'oz kengligi | 58 mm (32 belgi) yoki 80 mm (48 belgi) — chek matni shu kenglikda tayyorlanadi |
| Chek urilganda | O'zi chiqsin / faqat «Chop etish» tugmasi bilan |
| «Saqlash va sinov cheki» | Tanlovni saqlaydi va shu printerga sinov chekini yuboradi |

Qoidalar (`core/printing.ts`):

- Tanlov kassa bazasida saqlanadi (`meta.printer_settings`) va ishga tushishda qo'llanadi (`restorePrinterSettings`); u muhit
  o'zgaruvchilaridan **ustun**. Muhit o'zgaruvchilari — faqat boshlang'ich qiymat.
- **Belgilangan printer ishlamasa, chek boshqa printerga yuborilmaydi** — xato ko'rsatiladi (chek ofis printeriga yoki begona
  qurilmaga chiqib ketmasin). Faqat «Avtomatik» holatda USB printer qayta qidiriladi.
- Ekrandan faqat ro'yxatdagi printer, ichki tarmoqdagi `tcp:` manzil, `none` yoki (kompyuterda) `auto` qabul qilinadi
  (`checkPrinterChoice`). `file:` nishoni ekrandan tanlanmaydi — faqat `POS_PRINTER` orqali (sinov uchun).
- Tanlangan printer hozir ulanmagan bo'lsa ham ro'yxatda «Hozir ulanmagan» deb turadi — kassir nima belgilanganini ko'radi.
- Chop etish xatosi sotuvni to'xtatmaydi (avvalgidek).

Printer identifikatorlari: `auto`, `none`, `usb:<Windows qurilma yo'li>`, `queue:<Windows printer nomi>`, `tcp:<ip>:<port>`;
Android'da `bt:<MAC>`, `usb:<vid>:<pid>`, `tcp:<ip>:<port>`.

Kod tuzilishi: kodlash — `core/escpos.ts` (sof, ikkala platformada bitta); kompyuterda yetkazish — `core/printer.ts`
(`ReceiptPrinter`); Android'da — `android/printer.ts` (`AndroidPrinter`) + `KassaPrinter.java`. Yo'llar ikkalasini bitta
`LocalPrinter` interfeysi orqali ko'radi (`core/routes.ts`).

#### Android'da printer

| Tur | Qanday ulanadi | Eslatma |
|---|---|---|
| Bluetooth | Printer avval **telefon sozlamalarida juftlanadi**, keyin ro'yxatda ko'rinadi | SPP (klassik Bluetooth). Android 12+ da ilova «Yaqin atrofdagi qurilmalar» ruxsatini so'raydi. Quloqchin, telefon, soat ro'yxatga chiqmaydi. Faqat BLE printerlar ishlamaydi |
| USB | OTG kabel bilan; USB printer sinfidagi qurilma | Birinchi chop etishda Android ruxsat so'raydi — ruxsat berib, qayta chop etiladi |
| Tarmoq | IP manzil va port qo'lda kiritiladi | Telefon va printer bitta Wi-Fi tarmog'ida bo'lishi kerak |

Butun chek bitta ulanishda yuboriladi (Bluetooth har bo'lakda qayta ulanmaydi). Kirill bor chek telefon shrifti bilan rasmga
chiziladi (`KassaPrinter.render`, Canvas) — kompyuterdagi kabi `GS v 0`, 24 qatorli bo'laklarda. Rasm chizilmasa, lotinga o'girilib chiqadi.

**Sinalmagan:** Android'dagi uchala uzatish yo'li haqiqiy printerda sinalmagan (kod yig'iladi, yadro tomoni soxta qobiq bilan
testlangan — `devices.test.ts`, `android.test.ts`). Birinchi haqiqiy sinovda tekshirish kerak: Bluetooth juftlangan printer
ro'yxatda chiqishi, sinov cheki, kirill chek, 80 mm qog'oz, printer o'chiq paytdagi xabar.

### Sozlamalar (muhit o'zgaruvchilari — boshlang'ich qiymatlar)

| O'zgaruvchi | Qiymat | Ma'nosi |
|---|---|---|
| `POS_PRINTER` | `auto` (standart) | Windowsda birinchi topilgan USB chek printeri |
| | `none` | Chop etilmaydi, chek faqat ekranda ("Brauzer orqali" tugmasi chiqadi) |
| | `usb:<yo'l>` | Aniq USB qurilma (bir nechta printer ulangan bo'lsa) |
| | `queue:<nom>` | Windows printeri nomi bo'yicha, RAW (masalan, `queue:POS-80`) |
| | `file:<fayl>` | Baytlarni faylga yozadi (sinov, nosozlikni tekshirish) |
| `POS_PRINTER_FONT` | `A` (standart) / `B` | Matn rejimi shrifti. `B` harf balandligi ~1,5 mm — 943-son qaror talabiga (≥ 2 mm) to'g'ri kelmaydi, kassa ogohlantiradi |
| `POS_PRINTER_MODE` | `auto` (standart) | Kirill bo'lsa rasm, bo'lmasa matn |
| | `text` | Doim matn; kirill lotinga o'girib chop etiladi |
| | `image` | Doim rasm (hamma cheklar bir xil ko'rinishda; biroz sekinroq) |
| `POS_PRINTER_RASTER` | `gsv0` (standart) / `escstar` | Rasm buyrug'i: `GS v 0` yoki eski `ESC * 33`. Printer `GS v 0` ni tushunmasa `escstar` |
| `POS_PRINTER_PAPER` | `58` (standart) / `80` | Rasm rejimidagi qog'oz kengligi: 384 yoki 576 nuqta |
| `POS_PRINTER_IMAGE_FONT` | `Consolas` (standart) | Rasm rejimidagi Windows shrifti (teng enli bo'lishi kerak, masalan `Courier New`) |
| `POS_PRINTER_DEBUG_PNG` | fayl yo'li | Chizilgan chek rasmini PNG qilib saqlaydi (nosozlikni tekshirish uchun) |
| `POS_AUTO_PRINT` | `1` (standart) / `0` | `0` — chek faqat "Chop etish" tugmasi bilan chiqadi |

Masalan, PowerShellda: `$env:POS_PRINTER='queue:POS-80'; pnpm demo:pos`.

### Lokal API

| Yo'l | Vazifasi |
|---|---|
| `GET /api/printer` | Holat: `{ configured, autoPrint, description, lastError }` |
| `GET /api/printers` | Barcha mavjud printerlar va joriy tanlov: `{ items, error, settings, status, platform }` |
| `POST /api/printer/settings` `{ printerId?, printerName?, paper?, autoPrint? }` | Printerni belgilash (ro'yxat bo'yicha tekshiriladi; xato — `BAD_PRINTER`), bazaga saqlanadi |
| `POST /api/printer/test` | Sinov cheki ("PRINTER SINOV CHEKI / FISKAL CHEK EMAS"). Kassir ekranida **Kassa → Printer sinovi** |
| `POST /api/print` `{ saleId }` | Chekni qayta chop etish (chek oynasidagi "Chop etish") |
| `POST /api/checkout`, `/api/refund` | Javobda `print: { ok, error? } \| null` (`null` — avtomatik chop etish o'chiq) |

### Ulangan printerni tekshirish (Windows)

```powershell
Get-PnpDevice -PresentOnly | Where-Object FriendlyName -match 'print|POS'
```

`POS58 Printer` (sinf `USB`, xizmat `usbprint`) ko'rinsa — kassa uni topadi. Printerlar ro'yxatida (`Get-Printer`) bo'lishi shart emas.

Sinash uchun printer ro'yxatini yordamchining o'zidan olish mumkin:

```powershell
"LIST" | powershell -NoProfile -ExecutionPolicy Bypass -File apps\pos\src\core\print-raw.ps1
```

### Nosozliklar

| Belgi | Sabab va yechim |
|---|---|
| "Chek printeri topilmadi" | USB kabel, printer quvvati. Boshqa USB portga ulab, kassani qayta ishga tushiring |
| Qog'oz chiqadi, lekin bo'sh | Termoqog'oz teskari solingan (yaltiroq tomoni bosh tomonga qarashi kerak) |
| Qatorlar ikkiga bo'linib chiqadi | Qog'oz kengligi printernikiga mos emas: 58 mm da 32 belgi, 80 mm printerda `POS_PRINTER_PAPER=80` |
| Kirill chek o'rniga tushunarsiz yoki xitoycha belgilar, bo'sh qog'oz | Printer `GS v 0` ni tushunmaydi: avval `POS_PRINTER_RASTER=escstar`; bo'lmasa `POS_PRINTER_MODE=text` (kirill lotinga o'giriladi) |
| Kirill chek o'ng tomondan kesilgan yoki chapga siqilgan | Qog'oz kengligi noto'g'ri: 80 mm printerda `POS_PRINTER_PAPER=80` |
| Kirill chek lotin harflarida chiqdi | Rasm chizilmadi (kassa konsolida "Chekni rasm qilib bo'lmadi" yozuvi) yoki `POS_PRINTER_MODE=text` |
| Bir nechta printer bor, chek boshqasiga ketdi | `POS_PRINTER=usb:<yo'l>` bilan aniq ko'rsating (yo'lni `LIST` beradi) |

### Hali yo'q

- Pul qutisini ochish (ESC p), logotip rasmi. Rasm rejimidagi (kirill) chekda QR — printer buyrug'i bilan alohida bo'lak sifatida (`splitQrSegments`).
- Rasm rejimi faqat Windowsda (boshqa tizimda kirill lotinga o'giriladi).
- Linux/macOS da USB printer; kompyuterda Bluetooth printer (tarmoq printeri — bor, Android'da Bluetooth — bor).
- Shrift, rasm rejimi va rastr usulini ekrandan tanlash (hozir muhit o'zgaruvchisi orqali; printer, qog'oz va avtomatik chop etish — ekranda).
- Android'da Bluetooth printerni ilova ichidan qidirish va juftlash (hozir telefon sozlamalarida juftlanadi); faqat BLE printerlar.

## Shtrix-kod skaneri

### Qanday ishlaydi

Skaner klaviatura rejimida (USB HID Keyboard) kodni juda tez "yozadi" va Enter bosadi. `useScannerWedge` (scanner.ts):

- barcha tugma bosishlarini kuzatadi; belgilar orasi `MAX_GAP_MS` (50 ms) dan qisqa, uzunligi `MIN_LENGTH` (6) dan ko'p va
  Enter bilan tugasa — bu skaner;
- kursor qidiruv maydonida bo'lmasa ham (kassir sichqoncha bilan boshqa joyni bosgan) kodni savatga qo'shadi;
- belgini **fizik tugmadan** (`KeyboardEvent.code`) AQSh tartibida tiklaydi, shuning uchun Windows klaviaturasi rus yoki
  o'zbek (kirill) tartibida bo'lsa ham DataMatrix harflari buzilmaydi;
- GS1 ajratuvchisini (GS, ASCII 29) skaner qanday yuborsa ham qabul qiladi: **`F8`** (Azizning skaneri VID_AC90 PID_3002 aynan
  shunday yuboradi — «Skaner sinovi» jurnalidan aniqlangan, 2026-11-29), `Ctrl+]`, `Alt+0029` (raqamli klaviatura), yoki umuman
  yubormasa ham (pastdagi bo'limga qarang);
- skaner ketma-ketligi ichidagi Ctrl/Alt birikmalari va funksional tugmalarni **brauzerga o'tkazmaydi**. Aks holda brauzer ularni
  o'z buyrug'i deb bajaradi: yolg'iz `Alt` menyuga fokus beradi va kodning qolgani (Enter ham) sahifaga yetib kelmaydi — kod seriya
  raqamidan keyin uzilib qoladi; `F8` esa kassada smena hisobotini ochib yuborardi (2026-11-28 da kodning uzilib qolishiga aynan shu sabab bo'lgan).
  Kassir o'zi bosgan F8 (sekin, kod ichida emas) avvalgidek hisobotni ochadi;
- boshqa kiritish maydonida (retsept raqami, summa) skaner oddiy klaviatura kabi ishlaydi; oyna ochiq paytda kuzatilmaydi.

Odam qo'lda yozganda (sekin) hech narsa o'zgarmaydi: qidiruv odatdagidek ishlaydi.

### Skanerni tekshirish

Bloknotni (Notepad) ochib kodni skanerlang. Raqamlar chiqib, kursor yangi qatorga o'tsa — skaner to'g'ri sozlangan.
Windowsda u `HID Keyboard Device` bo'lib ko'rinadi (masalan, `USB\VID_AC90&PID_3002`).

| Belgi | Sabab va yechim |
|---|---|
| Kod yozilmaydi ham | Skaner COM (virtual serial) rejimida. Skaner qo'llanmasidagi "USB HID Keyboard" shtrix-kodini o'qiting |
| Kod chiqadi, lekin yangi qatorga o'tmaydi | Suffiks o'chiq. Qo'llanmadagi "Add CR suffix / Enter" shtrix-kodini o'qiting |
| "Shtrix-kod ... bo'yicha tovar topilmadi" | Kod bazada yo'q. Boshqaruv panelida tovar kartochkasiga shu shtrix-kodni qo'shing, kassada "Sinxronlash" |
| DataMatrix: "Markirovka kodi o'qilmadi" | Kod shikastlangan yoki tuzilmasi odatdagidan boshqacha (pastga qarang). 1D skaner DataMatrix ni umuman o'qimaydi |
| Kod boshida ortiqcha belgi (masalan `{` yoki `]d2`) | Skanerda prefiks yoqilgan. `]d2`, `]C1`, `]Q3` kassa o'zi olib tashlaydi; boshqasini skaner sozlamasida o'chiring |

### Markirovka kodi va GS ajratuvchisi

DataMatrix ichida maydonlar ko'rinmas GS belgisi (ASCII 29) bilan ajratilgan: `01`GTIN `21`seriya **GS** `91`kalit **GS** `92`kripto-dum.
Klaviatura rejimidagi skanerlar bu belgini ko'pincha **yubormaydi**: Azizning skaneri (VID_AC90 PID_3002) haqiqiy qadoqni
`010460327601310921UW536O1UKO44D91UZF092MmVn…Ig=` ko'rinishida, ajratuvchisiz o'qidi (2026-11-28).

Kassa buni o'zi tuzatadi (`packages/domain/src/gs1.ts`, `restoreSeparators`): dori markirovkasining uzunliklari qat'iy —
GTIN 14, seriya 13, kalit 4, kripto-dum 44 (qisqa ko'rinishi: `93` + 4) — satr aynan shunga tushsa, ajratuvchilar o'z joyiga qo'yiladi.
Natijada GS bilan va GS siz o'qilgan bir xil kod bazada bitta kod bo'lib taniladi. Skanerni qayta sozlash shart emas.

Tuzilmasi boshqacha kod (masalan, seriyasi 13 belgidan farqli) GS siz kelsa, kassa taxmin qilmaydi va "Markirovka kodi o'qilmadi"
deydi. Shunda skaner qo'llanmasidan "GS1 / FNC1 → GS (0x1D)" yoki "Function key mapping: Ctrl+]" sozlamasini yoqing —
kassa `Ctrl+]` ni GS deb qabul qiladi.

### Skaner sinovi oynasi

Kassada **Kassa → Skaner sinovi**. Oyna ochiq paytda skanerlangan kod sotilmaydi va savatga tushmaydi; oyna ko'rsatadi:
kod to'liq keldimi (oxirida Enter bormi), uzunligi, ajratuvchi bor-yo'qligi, turi, GTIN va seriya raqami, bazadagi tovar.
Skaner yuborgan **xom tugma hodisalari** kassa ma'lumotlar papkasidagi `scanner-diag.jsonl` ga yoziladi
(`POST /api/diagnostics/scanner`): yangi skaner modeli noto'g'ri ishlasa, sababini shu fayldan ko'rish mumkin
(har bir qatorda `events: [{ t, type, key, code, shift, ctrl, alt }]` va `decoded`).

Mantiq `WedgeDecoder` sinfida (React'dan mustaqil), testlari `apps/pos/test/devices.test.ts` da — yangi skaner xatti-harakati
topilsa, avval shu yerga test qo'shing.

### Hali yo'q

- Kodni davlat markirovka tizimida (Asl Belgisi) tekshirish va notanish kod qaysi tovar ekanini u yerdan aniqlash.
- COM port (virtual serial) rejimidagi skanerdan to'g'ridan-to'g'ri o'qish.
- Skaner sozlamalari interfeysi (oraliq vaqtini o'zgartirish va hokazo).

## Telefon kamerasi

Android ilovasida kodni kamera ham o'qiydi (tugma qidiruv maydonida va savatda). Batafsil: `docs/ANDROID.md`.
