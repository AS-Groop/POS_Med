# POS_Med — ishlash bo'yicha ko'rsatma (Claude va dasturchilar uchun)

O'zbekistondagi dorixonalar uchun tizim: kassa (POS), markaziy server va boshqaruv veb-paneli.
Foydalanuvchi (Aziz) bilan **o'zbek tilida** gaplashiladi. Interfeys, chek va xato matnlari ham o'zbek tilida (davlat tili — qonun talabi).

## Doimiy qoidalar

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
8. Tadqiqot xulosalari (talablar manbasi): https://claude.ai/artifact/1yTT8uKa6L8jUsH9UGZ7XF — qayta tadqiq qilmang, shunga tayaning.
   "Tekshirish kerak" deb belgilangan savollar `docs/DOMAIN.md` oxirida.

## Tuzilma

```
packages/domain   Sof biznes-qoidalar (brauzer + Node). Kassa ham, server ham AYNAN shu kodni ishlatadi.
                  money, gs1 (DataMatrix), pricing, stock (FEFO), sale, offline, roles, wire (kassa↔server formatlari)
                  node.ts — faqat Node: parol xeshi (scrypt), canonicalJson, HMAC   (import '@pos-med/domain/node')
packages/fiscal   Fiskal modul chegarasi: interfeys + Unconfigured (rad etadi) + Test (fiskal emas deb belgilaydi)
packages/ui       Umumiy CSS va kichik React komponentlar (Modal, Field, MoneyInput, toast)
apps/server       Markaziy server: Fastify + PostgreSQL (RLS). migrations/*.sql, src/modules/*.ts, src/edo/* (Didox)
apps/pos          Kassa: src/core (lokal yadro: SQLite, sotuv, navbat, sinxron, lokal API) + src/ui (kassir ekrani, React)
apps/web          Boshqaruv veb-paneli (React + Vite), src/pages/*
docs/             ARCHITECTURE, STATUS, DOMAIN, API, RUNBOOK, DECISIONS
```

## Buyruqlar

```
pnpm install
pnpm check            # typecheck + testlar + yig'ish — har bir o'zgarishdan keyin
pnpm test             # vitest (domain, server integratsion — PGlite, kassa yadrosi server bilan birga)
pnpm demo:server      # namoyish serveri: PostgreSQL shart emas (PGlite), http://127.0.0.1:3000
pnpm dev:web          # veb-panel, http://127.0.0.1:5173
pnpm demo:pos         # kassa (sinov fiskal rejimi), http://127.0.0.1:4310
```

Namoyish kirish ma'lumotlari `apps/server/src/seed.ts` dagi `DEMO` konstantasida; kassa faollashtirish kodi
`pnpm demo:server` chiqishida. Namoyishni noldan boshlash: `apps/server/data` va `apps/pos/data` papkalarini o'chiring
(faqat foydalanuvchi roziligi bilan — u yerda lokal baza bor).

## Kod yozishdagi kelishuvlar

- TypeScript, ESM, `.ts` kengaytmasi bilan import. Qat'iy rejim (`noUncheckedIndexedAccess`). Kompilyatsiya bosqichi yo'q: `tsx`.
- Server yo'llari: `requireUser(req, 'huquq')` → `parse(zodSxema, ...)` → `db.tenant(...)`. Xatolar: `ApiError` (`http.ts`).
  Mazmunli amaldan keyin `audit(...)`.
- SQL: ORM yo'q, parametrli so'rovlar. JSON parametr `json(x)` + `$n::jsonb` (ikki drayverda bir xil ishlashi uchun massiv parametr ishlatilmaydi).
- Yangi sinxronlanadigan jadval: `updated_xid` ustuni + `touch_row` triggeri + `/pos/sync` ga qo'shish.
- Kassa yadrosi: pul hodisasi (chek, smena, kassa amali) → `store.tx` ichida yozuv + `appendJournal` + `enqueue`, keyin `persistHead()`.
- Har bir yangi qoida uchun test: domen qoidasi → `packages/domain/test`, server oqimi → `apps/server/test`, kassa → `apps/pos/test`.
- Izohlar va foydalanuvchiga ko'rinadigan matnlar o'zbek tilida; identifikatorlar ingliz tilida.
- Git: ish `feat/...` shoxida, `main` ga to'g'ridan-to'g'ri yozilmaydi. Commit xabarlari o'zbek tilida, qisqa.

## Hozirgi holat (qisqacha)

To'liq ro'yxat: `docs/STATUS.md`. Qisqasi: domen qoidalari, server va kassa yadrosi testlar bilan ishlaydi; ikkala
interfeys asosiy oqimlarda brauzerda sinalgan. **Hali yo'q:** haqiqiy fiskal integratsiya, desktop qobig'i (o'rnatuvchi,
chek printeri, pul qutisi), Didox bilan haqiqiy sinov, E-IMZO imzosi, elektron retsept API, lokal bazani shifrlash.
Shu sababli tizim **haqiqiy savdoda ishlatishga tayyor emas**.
