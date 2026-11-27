# POS_Med

O'zbekistondagi dorixonalar uchun tizim. Beshta dastur, ikki tomonda:

**Dorixonada (internetsiz ham ishlaydi)**

1. **Kassa (POS)** — skaner, partiya va muddat nazorati, markirovka kodlari, retsept, narx chegarasi; cheklarni navbatda saqlaydi.
2. **Dorixona tuguni** — dorixonadagi lokal server: ombor hisobi, kassalar bilan sinxron, EHF (Didox) orqali kirim.
3. **Boshqaruv paneli** — kirim-chiqim, inventarizatsiya, narxlar, hisobotlar, foydalanuvchilar; tugunning o'zidan ochiladi.

**Xizmat ko'rsatuvchida (operator)**

4. **Markaziy server** — dorixonalar, tariflar, to'lovlar, imzolangan litsenziya, tugunlar holati, ma'lumot nusxasi.
5. **Operator paneli** — barcha dorixonalarni kuzatish, obunani boshqarish.

Obuna to'lanmasa cheklash bosqichma-bosqich: avval ogohlantirish, keyin imtiyozli davr, keyin qo'shimcha bo'limlar yopiladi,
eng oxirida sotuv to'xtaydi. Dorixona o'z ma'lumotini har doim ko'ra oladi va yuklab ola oladi.

> **Muhim.** Tizim hali haqiqiy savdoda ishlatishga tayyor emas: fiskal modul bilan integratsiya yo'q (protokol operator bilan
> shartnomadan keyin beriladi). Sinov rejimida urilgan cheklar **fiskal chek emas** va shunday deb belgilanadi.
> Nima tayyor va nima qoralama ekani: [docs/STATUS.md](docs/STATUS.md).

## Tez boshlash (namoyish, PostgreSQL shart emas)

```
pnpm install
pnpm demo:hub        # markaziy server + operator paneli, http://127.0.0.1:3100
pnpm demo:server     # dorixona tuguni + boshqaruv paneli, http://127.0.0.1:3000
pnpm demo:pos        # kassa, http://127.0.0.1:4310
```

Kirish ma'lumotlari va kassani faollashtirish: [docs/RUNBOOK.md](docs/RUNBOOK.md).

Tekshiruv: `pnpm check` (typecheck, 65 ta test, yig'ish).

## Foydalanuvchi qo'llanmalari

Har bir sahifa va oyna surati bilan: [docs/qollanma](docs/qollanma/README.md).

| Qo'llanma | Kim uchun |
|---|---|
| [1. Kassa](docs/qollanma/1-kassa.md) | Provizor-kassir |
| [2. Boshqaruv paneli](docs/qollanma/2-boshqaruv-paneli.md) | Egasi, mudir, omborchi, buxgalter |
| [3. Operator paneli](docs/qollanma/3-operator-paneli.md) | Xizmat ko'rsatuvchi |

## Hujjatlar

| Fayl | Mazmuni |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Ishlash qoidalari, tuzilma, buyruqlar, kelishuvlar |
| [docs/STATUS.md](docs/STATUS.md) | Nima tayyor, nima qoralama, keyingi qadamlar |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Arxitektura, ma'lumotlar modeli, sinxron, xavfsizlik |
| [docs/DOMAIN.md](docs/DOMAIN.md) | Dorixonaga xos qoidalar va ochiq savollar |
| [docs/API.md](docs/API.md) | Server va kassa API yo'llari |
| [docs/RUNBOOK.md](docs/RUNBOOK.md) | Ishga tushirish, ishchi muhit, zaxira nusxa |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Qabul qilingan va kutilayotgan qarorlar |

## Ko'rinish

| Kassa | Boshqaruv paneli | Operator paneli |
|---|---|---|
| ![Kassa](docs/qollanma/img/kassa/09-savat-tayyor.jpg) | ![Panel](docs/qollanma/img/panel/02-bosh-sahifa.jpg) | ![Operator](docs/qollanma/img/operator/02-umumiy-holat.jpg) |
