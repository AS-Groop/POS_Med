# POS_Med — ishlash bo'yicha ko'rsatma (Claude va dasturchilar uchun)

O'zbekistondagi dorixonalar uchun tizim. Dorixona tomoni: kassa (POS), dorixona tuguni (lokal server) va boshqaruv paneli —
uchalasi internetsiz ishlaydi. Operator tomoni (Aziz): markaziy server va operator paneli — obuna, litsenziya, kuzatuv.
Foydalanuvchi (Aziz) bilan **o'zbek tilida** gaplashiladi. Interfeys, chek va xato matnlari ham o'zbek tilida (davlat tili — qonun talabi).

## Doimiy qoidalar

0. **Foydalanuvchi qo'llanmasiga (`docs/qollanma/`) va uning suratlariga o'zingizcha TEGMANG.** Aziz qarori (2026-11-28): qo'llanma
   dastur tayyor bo'lgach, u o'zi so'raganda yangilanadi. Interfeys o'zgarganda qo'llanmani tuzatmang, suratlarni qayta olmang va
   buning uchun namoyish ma'lumotlarini tozalamang. Shu sababli qo'llanma hozirgi interfeysdan ORTDA qolishi mumkin — bu kutilgan holat
   (qayerda ortda qolgani `docs/STATUS.md` da). So'ralganda tartibi `docs/qollanma/README.md` da.
1. **Hujjatlarni yuritish majburiy.** Har bir mazmunli o'zgarishda shu faylni va `docs/` ichidagi tegishli hujjatni
   o'sha o'zgarish bilan birga yangilang. Ayniqsa `docs/STATUS.md` (nima tayyor, nima qoralama) doim haqiqatga mos bo'lsin.
   Bu Azizning doimiy talabi: keyingi sessiya kontekstsiz boshlanadi.
2. **Fiskal chekni taqlid qilmang.** Fiskal modul protokoli operator bilan shartnomadan keyin beriladi, hozir yo'q.
   Soxta fiskal belgi, QR yoki "operatorga yuborildi" degan holat yaratadigan kod yozilmaydi. Fiskal qism faqat
   `packages/fiscal` dagi `FiscalModule` interfeysi ortida; sinov rejimidagi chek har joyda "FISKAL CHEK EMAS" deb belgilanadi.
3. **Pul — tiyinda butun son, miqdor — baza birlikda butun son, foiz — bazis punktda.** Suzuvchi nuqta pul hisobida taqiqlangan.
   Hisob-kitob faqat `packages/domain` funksiyalari orqali (`mulDivRound`, `computeReceipt`, `vatIncluded`...).
4. **Qoldiq to'g'ridan-to'g'ri tahrirlanmaydi.** Faqat `applyMovement()` (apps/server/src/stock.ts) orqali: jurnal + qoldiq bitta tranzaksiyada.
5. **Tashkilot ma'lumotiga har qanday murojaat `db.tenant(orgId, fn)` ichida** (RLS). Yangi jadvalga `org_id`, RLS siyosati va
   `pos_app` huquqlari qo'shiladi (migratsiya oxiridagi ro'yxatga qarang). Tashqi kalit tekshiruvi RLS ni chetlab o'tadi —
   mijozdan kelgan `id` ni ishlatishdan oldin `select` bilan tekshiring.
6. **Qonunchilikka bog'liq raqamlar kodga qotirilmaydi**: ustama chegarasi, oflayn muddat, retsept siyosati — tashkilot
   sozlamalarida (`apps/server/src/settings.ts`), standart qiymatlar `packages/domain` da.
7. **Kassa sotuvini server rad etmaydi.** Chek urilgan — dori berilgan. Server qayd qiladi va nomuvofiqlik bo'lsa `alerts` yaratadi.
8. **Dorixona internetga bog'liq bo'lmasligi kerak.** Ish ma'lumoti tugunda yuritiladi; markaziy server faqat litsenziya, kuzatuv va nusxa.
   Obuna cheklovi bosqichma-bosqich; ko'rish va eksport hech qachon yopilmaydi (`packages/domain/src/license.ts`).
   Yangi yozish yo'li qo'shilganda u `http.ts` dagi obuna nazoratiga tushishini tekshiring; litsenziya holatini baza tranzaksiyasi
   ICHIDA so'ramang (PGlite bitta ulanishli — qotib qoladi).
9. Tadqiqot xulosalari (talablar manbasi): https://claude.ai/artifact/1yTT8uKa6L8jUsH9UGZ7XF — qayta tadqiq qilmang, shunga tayaning.
   "Tekshirish kerak" deb belgilangan savollar `docs/DOMAIN.md` oxirida.
10. **Chek printeri xatosi sotuvni to'xtatmaydi.** Chop etish faqat `LocalPrinter` orqali (kompyuterda `ReceiptPrinter` — core/printer.ts,
   Android'da `AndroidPrinter` — android/printer.ts), xom ESC/POS; kodlash ikkalasida bitta — `core/escpos.ts`. Printerni kassir
   «Kassa → Printer sozlamalari» da belgilaydi (Aziz talabi 2026-12-19): cheklar FAQAT shundan chiqadi, ishlamasa boshqa printerga
   o'tilmaydi; ekrandan kelgan tanlov `checkPrinterChoice` dan o'tadi (`core/printing.ts`).
   `window.print()` asosiy yo'l emas. Lotin chek matn bo'lib, kirill bor chek rasm bo'lib ketadi (`needsImage`, `RENDER` + `encodeEscPosRaster`); printer kod sahifalariga tayanilmaydi. Skaner kiritmasi `ui/scanner.ts` dagi
   `useScannerWedge` orqali (fizik tugma `e.code` bo'yicha — klaviatura tartibiga bog'liq emas). Batafsil: `docs/QURILMALAR.md`.
11. **Asl Belgisi tekshiruvi kassani kutdirmaydi.** Tarmoq faqat tugunda va tranzaksiyadan tashqarida; kassa `saleTimeoutMs` dan ortiq kutmaydi;
   javob yo'q — ichki tekshiruv bilan davom etiladi. Kirimni o'tkazish va sotuvni qayd qilish faqat keshga (`asl_code_checks`) qaraydi.
   API kaliti hech qachon javobda, jurnalda yoki kassada bo'lmaydi. Haqiqiy tizimda sinalmagan — `docs/ASL-BELGISI.md` 13-bo'lim.
12. **Dorilar ma'lumotnomasi (`drug_catalog`) — umumiy, faqat o'qiladi; tovar kartochkasini almashtirmaydi.** 42 796 MXIK (Milliy katalog +
   Davlat reyestrining tasdiqlangan ma'lumoti) `apps/server/reference/drug-catalog.jsonl.gz` dan ishga tushishda yuklanadi. Kartochka undan
   panelda bir bosishda to'ldiriladi va odam tasdiqlaydi; ommaviy ravishda `products` ga yozilmaydi (sababi va yangilash tartibi:
   `docs/DORILAR-MALUMOTNOMASI.md`). Jadvalda `org_id` yo'q — bu 5-qoidadan ataylab qilingan istisno (`pos_app` faqat `select`).
   Guvohnomasi bekor qilingan dori (MXIK bo'yicha) kassada sotilmaydi: `salePolicy.annulledRegPolicy` (standart `block`, Aziz qarori 2026-11-29).
14. **Didox hamkorlik tokeni faqat markaziy serverda** (Aziz qarori 2026-11-30). Tugun Didox'ga to'g'ridan-to'g'ri murojaat qilmaydi — faqat
   `HubDidox` (apps/server/src/edo/didox.ts) → markaz `POST /node/didox/:op` (apps/hub/src/didox.ts, ro'yxatdagi amallar). Yangi Didox amali
   kerak bo'lsa `DIDOX_OPS` ga qotirilgan yo'l bilan qo'shiladi (umumiy proksi qilinmaydi). `user-key`, parol, imzo jurnalga yozilmaydi.
   Imzo faqat brauzerda (apps/web/src/eimzo.ts). EHF qabul qilish — kirim o'tkazilgandan keyin. Sinalmagan joylar: `docs/DIDOX.md`.
   Namoyish rejimi (`environment = 'demo'`, apps/hub/src/didox-demo.ts) — soxta Didox; uning hujjatlari har joyda «NAMOYISH» deb belgilanadi.
   Ishchi markazda namoyish standart bo'lmaydi (`didoxDemoFallback` faqat `demo.ts` da).
15. **Distribyutorlarga buyurtma: buyurtma va prays markazda, Telegram faqat aloqa kanali** (docs/BUYURTMA.md). Bot tokeni faqat markazda
   (`telegram_settings`, shifrlangan). Tugun markazga faqat `HubOrders` (apps/server/src/orders/hub.ts) → `POST /node/orders/:op` orqali.
   Buyurtma faqat joriy praysdan, narx muzlatiladi; Telegram tugmasini faqat shu distribyutorning bog'langan xodimi bosa oladi. Excel
   o'qish/yozish — `apps/hub/src/xlsx.ts` (kutubxonasiz, cheklovlar bilan). Namoyish rejimida (`mode = 'demo'`) tashqariga hech narsa ketmaydi.
   Defektura (kassada «So'raldi») — pul hodisasi emas, `PosEvent 'defectura'` orqali tugunning `defectura` jadvaliga.
16. **Kassa VM 943-son qaroriga bandma-band mos** (docs/VM-943.md — talablar jadvali, .txt qator raqamlari bilan; Aziz topshirig'i 2026-12-02).
   Qaror sozlamadan ustun: oflayn ≤ 48 soat (`MAX_OFFLINE_HOURS`), Rx faqat elektron retsept ID bilan (standart `rxPolicy = require`; panelda `warn`/`off` tanlovi Aziz qarori bilan qaytarilgan, 2026-12-02 — ular qarorga mos emas),
   markirovka kodi majburiy, takror/muddati o'tgan kod to'siq, MXIK + qadoq kodi + shtrix-kodsiz tovar sotilmaydi, naqdsiz to'lovda
   tranzaksiya raqami (qaror bo'yicha majburiy, Aziz qarori bilan (2026-12-02) terminal/UzQR integratsiyasigacha VAQTINCHA ixtiyoriy: kiritilsa formati tekshiriladi va chekka chiqadi; terminal ulangach yana majburiy qilinadi), qaytarishda xaridor F.I.O. Chek A shriftda (harf ≥ 2 mm, 58 mm da 32 belgi), QR ≥ 30 mm (`qrLayout`).
   Z-hisobotni kassa yaratmaydi — `closeShiftWithZ` modulga topshiradi; birinchi modul seriyasi kassaga bog'lanadi (`fiscal_module`).
   Chek rekvizitini qo'shsangiz/o'zgartirsangiz `validateFiscalRequest` va VM-943.md 2-bo'limini ham yangilang. Karta/UzQR —
   faqat `payments.ts` interfeysi; to'lov natijasini taqlid qilmang. Fiskal qism o'zgarsa operator xulosasi qayta olinadi.
13. **Kassa lokal bazasini faqat `Store` orqali o'zgartiring** (virtual kassa talabi: tashqi o'zgartirish → avtomatik blok, `docs/XAVFSIZLIK.md`).
   Xavfsizlikka ta'sir qiladigan yangi meta kalit → `store.ts` dagi `SEALED_META` ga; faqat sinxron bilan o'zgaradigan yangi jadval →
   `REF_TABLES` ga (va uni faqat `pull()` tranzaksiyasi ichida, `sealReferences()` dan oldin yozing); navbatga faqat `enqueue()` (imzo bilan).
   Bu jadvallarni kassada lokal o'zgartirsangiz, muhr mos kelmay kassa `TAMPERED` bo'ladi. Blokni chetlab o'tadigan "tiklash" yo'li qo'shilmaydi.
   Kassa vaqti — `this.now()` (server bilan farq hisobga olingan), `new Date()` emas. Kalitlar faqat `loadProtectedSecret` (DPAPI) orqali.
17. **Kiberxavfsizlik ekspertizasi qoidalari X1–X12 (`docs/XAVFSIZLIK.md` 6-bo'lim).** Dastur Kiberxavfsizlik markazida OWASP Top 2025 / CWE
   bo'yicha qora va oq quti usulida tekshiriladi. Yangi API yo'li, kirish yoki sessiya, fayl yuklash, tashqi jarayon, HTML chizish yoki yangi
   kutubxona qo'shilganda shu jadval bo'yicha tekshiring: chiqish serverda sessiyani bekor qiladi, sessiya harakatsizlikda tugaydi, har bir yo'l
   huquq bilan boshlanadi (403 testi bilan), CORS ishchi rejimda bo'sh, kirishda hisob va IP bo'yicha cheklov, javobda ichki ma'lumot yo'q,
   `pnpm audit --prod` da yuqori/kritik yo'q. Yangi yo'l yoki o'zgargan huquqdan keyin `npx tsx scripts/rollar-jadvali.mts` ni ishga tushiring
   (`docs/XAVFSIZLIK-ROLLAR.md` yangilanadi, `roles.test.ts` solishtiradi); huquq tekshiruvi sxemadan OLDIN. Kirishsiz yo'l — `attemptGuards` himoyasi
   bilan va `OPEN_ROUTES` ro'yxatida. Paneldagi fon so'rovi `poll` (`x-background`) orqali. Inline skript yozmang — CSP bloklaydi. CAPTCHA ishlatilmaydi (Aziz qarori).

18. **Android kassa — o'sha yadro va interfeys** (docs/ANDROID.md, Aziz qarori 2026-12-11). Sotuv mantig'i Java'da yoki alohida nusxada yozilmaydi. Lokal API yo'li
   faqat `apps/pos/src/core/routes.ts` ga qo'shiladi (kompyuter va Android uchun bitta). Yadroda yangi `node:` funksiyasi ishlatilsa, `src/android/shims` ga
   o'rinbosari va `android.test.ts` ga solishtirish qo'shiladi. Interfeysdagi Android kodi faqat `import.meta.env.MODE === 'android'` ostida.

## Tuzilma

```
packages/domain   Sof biznes-qoidalar (brauzer + Node). Kassa ham, tugun ham, markaz ham AYNAN shu kodni ishlatadi.
                  money, gs1 (DataMatrix), aslbelgisi (chek label, API javobini baholash), pricing, stock (FEFO), sale, offline, roles, license (obuna), orders (buyurtma), wire (kassa↔tugun formatlari), units (tovar birliklarining standart ro'yxati)
                  security (versiya, kassa seriya raqami, kirish bloki, server vaqti bilan farq)
                  node.ts — faqat Node: parol xeshi (scrypt), canonicalJson, HMAC, litsenziya imzosi, keystore (kalitlar Windows DPAPI da)   (import '@pos-med/domain/node')
packages/fiscal   Fiskal modul chegarasi: interfeys + Unconfigured (rad etadi) + Test (fiskal emas deb belgilaydi) + fiscalLock (nosoz/xotira/48 soat blok, bitta modul — fiscalBindingLock, validateFiscalRequest)
packages/db       Baza qatlami (pg va PGlite, migratsiya) va xavfsizlik yordamchilari ('@pos-med/db/security'), server sessiyalari ('@pos-med/db/sessions')
packages/http     HTTP himoyasi (tugun, markaz, kassa lokal API): IP bo'yicha urinishlar cheklovi, xavfsizlik sarlavhalari (CSP), CORS va lokal so'rov tekshiruvi
packages/ui       Umumiy CSS (base.css: rang tokenlari, komponentlar, panel qobig'i — yon menyu) va kichik React komponentlar (Modal, Field, MoneyInput, toast)
apps/server       DORIXONA TUGUNI (dorixonadagi lokal server): Fastify + PostgreSQL/PGlite (RLS). migrations/*.sql, src/modules/*.ts,
                  src/edo/* (Didox — faqat markaz orqali), src/orders/hub.ts + src/modules/orders.ts (distribyutorlarga buyurtma), src/markirovka/* (Asl Belgisi API mijozi va tekshiruv xizmati), src/license.ts (obuna nazorati), src/uplink.ts (markaz bilan aloqa), src/node-main.ts (ishga tushirish)
apps/pos          Kassa: src/core (lokal yadro: SQLite, sotuv, navbat, sinxron, lokal API, printer.ts + print-raw.ps1 — ESC/POS chek printeri) + src/ui (kassir ekrani, React:
                  App.tsx — ish joyi, menus.tsx — yuqori menyular va jurnal/kassa/smena oynalari, dialogs.tsx — to'lov/chek/qaytarish,
                  phone.tsx — telefon ko'rinishi (faqat ko'rinish, mantiq App.tsx da; docs/DESIGN.md 8.1), scanner.ts)
                  src/android (yadroning Android'da ishlashi: `node:` o'rinbosarlari, ko'prik) + android/ (Java qobiq) — docs/ANDROID.md
apps/web          Boshqaruv paneli (React + Vite), src/pages/* — yig'ilgach tugunning o'zi beradi; Dashboard.tsx — bosh sahifa (grafiklar: charts.tsx, kutubxonasiz SVG)
apps/hub          MARKAZIY SERVER (operator): dorixonalar, tariflar, to'lovlar, litsenziya, kuzatuv, nusxa, Didox shlyuzi (src/didox.ts),
                  distribyutorlar/prays/buyurtmalar (src/orders.ts), Telegram bot (src/telegram.ts), Excel (src/xlsx.ts), ma'lumotnoma nusxasi (src/catalog.ts). src/app.ts, migrations/
apps/operator     Operator paneli (React + Vite) — yig'ilgach markaziy serverning o'zi beradi
docs/             ARCHITECTURE, STATUS, DOMAIN, API, RUNBOOK, DECISIONS, QURILMALAR (chek printeri va skaner),
                  DESIGN (dizayn tizimi: ranglar tokenlari, tipografiya, komponent qoidalari — interfeysga tegishdan oldin o'qing),
                  DORILAR-MALUMOTNOMASI (umumiy dorilar bazasi: manbalar, ustunlar, yangilash tartibi),
                  ASL-BELGISI (markirovka Open API: metodlar, kalit, sotuv tavsiyalari; 13-bo'lim — POS_Med dagi integratsiya, qoralama),
                  XAVFSIZLIK (virtual kassa texnik talablari jadvali, baza himoyasi, qoldiq xavflar — ekspertiza uchun ham)
                  VM-943 (943-son qaror: chek rekvizitlari, virtual kassa texnik talablari — bandma-band holat jadvali)
                  BUYURTMA (distribyutorlarga buyurtma, prays-list, Telegram bot: tahlil, arxitektura, qarorlar, sinov ro'yxati)
                  ANDROID (Android kassa: tuzilishi, yig'ish, telefonda tekshirish ro'yxati)
                  DIDOX (EHF: token markazda, shlyuz, kirish/olish/qabul qilish/rad etish oqimi, E-IMZO cheklovi, haqiqiy sinov ro'yxati)
docs/qollanma/    Foydalanuvchi qo'llanmalari (kassa, boshqaruv paneli, operator paneli) va suratlar (img/)
site/             Tanishtiruv (marketing) sayti — POS Med + M Med, statik HTML/CSS/JS, yig'ishsiz; QORALAMA (kompaniya ma'lumoti va narxlar
                  kutilmoqda). Mazmuni docs/STATUS.md ga mos bo'lishi shart — holat o'zgarsa saytning «Holat» bo'limini ham yangilang (site/README.md)
scripts/          sandbox.mts — ajratilgan sinov tuguni (3019-port, xotirada): ishlab turgan namoyishga tegmasdan kassani sinash;
                  sandbox-orders.mts — markaz (3119) + tugun (3029) xotirada: buyurtma zanjirini sinash;
                  rollar-jadvali.mts — yo'l × rol jadvalini (docs/XAVFSIZLIK-ROLLAR.md) haqiqiy javoblardan qayta yaratadi;
                  mobil-tekshiruv.mjs — kassa va panelni 5 xil telefon/planshet ekranida tekshiradi (tartibi: docs/RUNBOOK.md);
                  dorilar-malumotnomasi/ — ma'lumotnoma faylini qayta yaratish skriptlari (Python);
                  screenshots.mjs — qo'llanma suratlarini qayta oladi; qollanma-pdf.mjs — qo'llanmalarni PDF qiladi (docs/qollanma/pdf/, git'da yo'q)
```

DIQQAT: `apps/server` nomi tarixiy — bu markaziy server emas, dorixona tuguni. Markaziy server `apps/hub`.

## Buyruqlar

```
pnpm install
pnpm check            # typecheck + testlar + yig'ish — har bir o'zgarishdan keyin
pnpm test             # vitest (domen, tugun, kassa + tugun, markaz + tugun — hammasi PGlite ustida)
pnpm demo:hub         # markaziy server + operator paneli, http://127.0.0.1:3100
pnpm demo:server      # dorixona tuguni + boshqaruv paneli, http://127.0.0.1:3000 (PostgreSQL shart emas)
pnpm demo:server:lan  # o'sha, lekin ichki tarmoqda ochiq: telefon/planshet kabelsiz ulanadi (docs/ANDROID.md); namoyish parollari ma'lum — vaqtincha
pnpm demo:pos         # kassa (sinov fiskal rejimi), http://127.0.0.1:4310
pnpm android:sinov    # Android kassa APK (SINOV) — docs/ANDROID.md
pnpm dev:web | dev:operator | dev:pos    # interfeyslarni issiq qayta yuklash bilan (5173 / 5175 / 5174)
```

Namoyish kirish ma'lumotlari: tugun — `apps/server/src/seed.ts` dagi `DEMO` (barcha rollar); markaz — `apps/hub/src/seed.ts` dagi `HUB_DEMO`.
Namoyish ma'lumotlari boy (52 dori, barcha hujjat turlari, 14 kunlik savdo, 10 ta dorixona): yangi holat qo'shilsa seed fayllariga ham qo'shing
(`apps/server/test/seed.test.ts` qamrovni tekshiradi).
Kassa faollashtirish kodi `pnpm demo:server`, tugunni ulash kodi `pnpm demo:hub` chiqishida. Batafsil: `docs/RUNBOOK.md`.
Namoyishni noldan boshlash: `apps/hub/data`, `apps/server/data` va `apps/pos/data` papkalarini o'chiring
(faqat foydalanuvchi roziligi bilan — u yerda lokal baza bor).

## Kod yozishdagi kelishuvlar

- TypeScript, ESM, `.ts` kengaytmasi bilan import. Qat'iy rejim (`noUncheckedIndexedAccess`). Kompilyatsiya bosqichi yo'q: `tsx`.
- Server yo'llari: `requireUser(req, 'huquq')` → `parse(zodSxema, ...)` → `db.tenant(...)`. Xatolar: `ApiError` (`http.ts`).
  Mazmunli amaldan keyin `audit(...)`.
- SQL: ORM yo'q, parametrli so'rovlar. JSON parametr `json(x)` + `$n::jsonb` (ikki drayverda bir xil ishlashi uchun massiv parametr ishlatilmaydi).
- Yangi sinxronlanadigan jadval: `updated_xid` ustuni + `touch_row` triggeri + `/pos/sync` ga qo'shish.
- Kassa yadrosi: pul hodisasi (chek, smena, kassa amali) → `store.tx` ichida yozuv + `appendJournal` + `enqueue`, keyin `persistHead()`.
- Kassa interfeysini sinash: Azizning ishlab turgan `pnpm demo:*` jarayonlarini to'xtatmang — `scripts/sandbox.mts` (tartibi fayl boshida) alohida portda toza muhit beradi.
- Smena hisobotining bosma shakli (`renderShiftReport`) har doim "ICHKI HISOBOT - FISKAL HUJJAT EMAS" deb belgilanadi (2-qoida).
- Har bir yangi qoida uchun test: domen qoidasi → `packages/domain/test`, server oqimi → `apps/server/test`, kassa → `apps/pos/test`.
- Ko'rinish: rang va o'lchamni kodga qotirmang — `packages/ui/src/base.css` tokenlari (`var(--accent)`, `var(--surface-2)`...) va tayyor klasslar; qoidalar `docs/DESIGN.md` da.
  Telefon/planshet uchun o'zgarish kompyuter ko'rinishi va jarayonlarga tegmaydi (Aziz talabi, 2026-12-11; DECISIONS 54).
  Telefon va planshet: yangi sahifa, oyna va jadval ular bilan ham ishlashi shart — `docs/DESIGN.md` 8-bo'lim (`packages/ui/src/responsive.ts`:
  jadval kartochkaga o'zi aylanadi, `thead` bo'lsin; `autoFocus={!isTouch()}`; kenglikni qotirmang). Tekshirish: `scripts/mobil-tekshiruv.mjs`.
  Panel qobig'i (`.shell`, `.nav`, `.main`, `.tabs`) boshqaruv va operator panellari uchun umumiy — base.css da; operator.css faqat yon menyu rangini almashtiradi.
- Izohlar va foydalanuvchiga ko'rinadigan matnlar o'zbek tilida; identifikatorlar ingliz tilida.
- Git: ish `feat/...` shoxida, `main` ga to'g'ridan-to'g'ri yozilmaydi. Commit xabarlari o'zbek tilida, qisqa.

## Hozirgi holat (qisqacha)

To'liq ro'yxat: `docs/STATUS.md`. Qisqasi: domen qoidalari, tugun, kassa yadrosi va markaziy server testlar bilan ishlaydi;
tugun ↔ markaz zanjiri (ulash, litsenziya, cheklash bosqichlari, to'lovdan keyin tiklanish, nusxa) haqiqiy HTTP orqali ham sinalgan;
uchala interfeys asosiy oqimlarda brauzerda ochib ko'rilgan; kassa va boshqaruv paneli telefon va planshetga moslangan (emulyatsiyada sinalgan, haqiqiy qurilmada emas). Kassa USB chek printeriga (ESC/POS) chekni avtomatik chiqaradi, skaner klaviatura rejimida ushlanadi (docs/QURILMALAR.md). Android kassa ilovasi (SINOV APK) yig'iladi, bitta haqiqiy telefonda asosiy yo'l sinalgan, chek printeri ulanmagan (docs/ANDROID.md). **Hali yo'q:** haqiqiy fiskal integratsiya, dorixona uchun o'rnatuvchi
(tugun xizmati, desktop kassa), joylashtirish (domen, sertifikat), Didox bilan haqiqiy sinov, E-IMZO, elektron retsept API,
to'lov tizimlari, xabarnomalar, baza faylining to'liq shifrlanishi (SQLCipher). Xavfsizlik talablari (seriya raqami, bloklar, bazani tashqi
o'zgartirishdan himoya, DPAPI, HTTPS, server vaqti) kodda yopilgan; fiskal modulga bog'liqlari interfeys darajasida — `docs/XAVFSIZLIK.md`. Asl Belgisi tekshiruvi yozilgan, lekin haqiqiy API bilan sinalmagan (kalit yo'q). Didox integratsiyasi (markaz orqali, E-IMZO bilan kirish va imzo) yozilgan, haqiqiy Didox bilan sinalmagan (hamkorlik tokeni yo'q). Distribyutorlarga buyurtma (prays-list markazda, Telegram bot) yozilgan, haqiqiy bot bilan sinalmagan (docs/BUYURTMA.md). Kassa VM 943-son qaror talablariga moslangan (docs/VM-943.md); fiskal modul, karta terminali, UzQR va elektron retsept tekshiruvi — tashqi, faqat interfeys. Shu sababli tizim **haqiqiy savdoda ishlatishga tayyor emas**. Dorilar ma'lumotnomasi (42 796 MXIK) yuklangan: panelda kartochka undan to'ldiriladi, kassa noma'lum shtrix-kodda dori nomini ko'rsatadi.
