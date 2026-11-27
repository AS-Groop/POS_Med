# POS_Med

O'zbekistondagi dorixonalar uchun tizim. Uch qism bitta platformada:

1. **Kassa (POS)** — dorixona kompyuterida lokal ishlaydi: skaner, partiya va muddat nazorati, markirovka kodlari, retsept,
   narx chegarasi; internet uzilganda ham sotadi va cheklarni navbatda saqlaydi.
2. **Markaziy server** — ko'p dorixona uchun: ombor hisobi, kassalar bilan sinxron, EHF (Didox) orqali kirim.
3. **Boshqaruv veb-paneli** — kirim-chiqim, inventarizatsiya, narxlar, hisobotlar, foydalanuvchilar va kassalar.

> **Muhim.** Tizim hali haqiqiy savdoda ishlatishga tayyor emas: fiskal modul bilan integratsiya yo'q (protokol operator bilan
> shartnomadan keyin beriladi). Sinov rejimida urilgan cheklar **fiskal chek emas** va shunday deb belgilanadi.
> Nima tayyor va nima qoralama ekani: [docs/STATUS.md](docs/STATUS.md).

## Tez boshlash (namoyish, PostgreSQL shart emas)

```
pnpm install
pnpm demo:server     # 1-terminal: server, http://127.0.0.1:3000
pnpm dev:web         # 2-terminal: boshqaruv paneli, http://127.0.0.1:5173
pnpm demo:pos        # 3-terminal: kassa, http://127.0.0.1:4310
```

Kirish ma'lumotlari va kassani faollashtirish: [docs/RUNBOOK.md](docs/RUNBOOK.md).

Tekshiruv: `pnpm check` (typecheck, 50 ta test, yig'ish).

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

| Kassa: tekshiruvlar | Kassa: sinov cheki | Panel: kirim hujjati |
|---|---|---|
| ![Kassa savati](docs/screenshots/kassa-savat-tekshiruvlar.jpg) | ![Sinov cheki](docs/screenshots/kassa-chek-sinov-rejimi.jpg) | ![Kirim](docs/screenshots/panel-kirim-hujjati.jpg) |
