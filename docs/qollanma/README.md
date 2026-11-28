# Foydalanuvchi qo'llanmalari

Uchta qo'llanma — foydalanuvchi ko'radigan uchta dastur uchun. Har birida barcha sahifa va oynalar surati bilan tushuntirilgan.

| № | Qo'llanma | Kim uchun | Suratlar |
|---|---|---|---|
| 1 | [Kassa (POS)](1-kassa.md) | Provizor-kassir | 34 |
| 2 | [Boshqaruv paneli](2-boshqaruv-paneli.md) | Dorixona egasi, mudir, omborchi, buxgalter | 58 |
| 3 | [Operator paneli](3-operator-paneli.md) | Xizmat ko'rsatuvchi: administrator, hisob-kitob, qo'llab-quvvatlash | 23 |

Qolgan ikki dastur (dorixona serveri va markaziy server) foydalanuvchi ekraniga ega emas; ularni o'rnatish va ishga tushirish
[RUNBOOK.md](../RUNBOOK.md) da.

## Dasturlar qanday bog'langan

```
Dorixonada:   Kassa  ⇄  Dorixona serveri (+ Boshqaruv paneli)
                                 ⇅  internet (uzilsa ham dorixona ishlaydi)
Operatorda:           Markaziy server (+ Operator paneli)
```

- Omborchi panelda kirim qiladi → kassa shu tovarni ko'radi va sotadi → chek panelga qaytadi.
- Dorixona serveri markaziy serverdan obuna litsenziyasini oladi va unga o'z holatini yuboradi.

## PDF ko'rinishi

```
node scripts/qollanma-pdf.mjs
```

Uchta fayl `docs/qollanma/pdf/` papkasida paydo bo'ladi (muqova, raqamlangan rasmlar, sahifa raqamlari bilan). PDF fayllar git'ga
kiritilmaydi: ular har doim shu papkadagi `.md` fayllardan qayta yaratiladi, shuning uchun matnni faqat `.md` da tahrirlang.

## Suratlar haqida

Suratlar `img/` papkasida, namoyish ma'lumotlarida olingan. Tovar nomlari tanish xalqaro nomlarga asoslangan, lekin narxlar, kodlar,
dorixonalar va shaxslar o'ylab topilgan. Barcha kassa suratlarida sariq «SINOV REJIMI» yo'lagi bor: fiskal modul hali ulanmagan.

### Suratlarni qayta olish

Interfeys o'zgarganda suratlar skript bilan yangilanadi (tizimdagi Microsoft Edge ishlatiladi):

```
# 1) Uchala namoyish xizmatini YANGI ma'lumot bilan ishga tushiring
#    (apps/hub/data, apps/server/data, apps/pos/data papkalari bo'lmasligi kerak):
pnpm demo:hub
pnpm demo:server
pnpm demo:pos

# 2) Asosiy suratlar (113 ta):
node scripts/screenshots.mjs

# 3) Fiskal modul ulanmagan holat: kassa ma'lumotidan nusxa olib, ikkinchi kassani 4311-portda sinov rejimisiz ishga tushiring:
#    (apps/pos ichida)  POS_DATA_DIR=data-fiskal POS_PORT=4311 npx tsx src/core/main.ts
node scripts/screenshots.mjs fiscal

# 4) Oflayn holat: dorixona serverini (3000-port) to'xtating, so'ng:
node scripts/screenshots.mjs offline
```

Yangi sahifa yoki oyna qo'shilganda: `scripts/screenshots.mjs` ga qadam, tegishli qo'llanmaga bo'lim qo'shing.
