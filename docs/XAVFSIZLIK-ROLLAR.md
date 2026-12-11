# Yo'llar va rollar jadvali

> Bu fayl avtomatik yaratiladi: `npx tsx scripts/rollar-jadvali.mts`. Qo'lda tahrirlanmaydi — `apps/server/test/roles.test.ts` uni har safar
> haqiqiy javoblar bilan solishtiradi, shuning uchun yangi yo'l yoki o'zgargan huquq jadval yangilanmasa testdan o'tmaydi (docs/XAVFSIZLIK.md, X3).

`✓` — huquq bor; `—` — 403; `ochiq` — kirishsiz ishlaydi (o'z himoyasi pastda); `qurilma` — foydalanuvchi tokeni o'tmaydi (401), faqat kassa
(`Register`) yoki tugun (`Node`) tokeni. `ochiq` dan boshqa har bir yo'l tokensiz 401 qaytaradi. Filial cheklovi (`assertBranch`) jadvalga kirmaydi.

## Dorixona tuguni (`apps/server`)

| Yo'l | owner | manager | pharmacist | storekeeper | accountant | viewer |
|---|---|---|---|---|---|---|
| `GET /alerts` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `POST /alerts/:id/resolve` | ✓ | ✓ | — | ✓ | — | — |
| `POST /asl/codes/check` | ✓ | ✓ | — | ✓ | — | — |
| `DELETE /asl/connection` | ✓ | — | — | — | — | — |
| `GET /asl/connection` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `PUT /asl/connection` | ✓ | — | — | — | — | — |
| `POST /asl/connection/check` | ✓ | — | — | — | — | — |
| `POST /asl/expand` | ✓ | ✓ | — | ✓ | — | — |
| `POST /asl/inspect` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /asl/party/:tin` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /asl/product` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /asl/product-file/:id` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /audit` | ✓ | ✓ | — | — | ✓ | — |
| `POST /auth/change-password` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `POST /auth/login` | ochiq | ochiq | ochiq | ochiq | ochiq | ochiq |
| `POST /auth/logout` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /auth/me` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /batches/:id/movements` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `PATCH /batches/:id/price` | ✓ | ✓ | — | — | — | — |
| `GET /branches` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `POST /branches` | ✓ | — | — | — | — | — |
| `GET /dashboard` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /dashboard/overview` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /documents` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `POST /documents` | ✓ | ✓ | — | ✓ | — | — |
| `GET /documents/:id` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `PUT /documents/:id` | ✓ | ✓ | — | ✓ | — | — |
| `POST /documents/:id/asl-check` | ✓ | ✓ | — | ✓ | — | — |
| `POST /documents/:id/cancel` | ✓ | ✓ | — | ✓ | — | — |
| `POST /documents/:id/post` | ✓ | ✓ | — | ✓ | — | — |
| `GET /drug-catalog` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /drug-catalog/status` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /edo/connection` | ✓ | ✓ | — | ✓ | ✓ | — |
| `GET /edo/documents` | ✓ | ✓ | — | ✓ | ✓ | — |
| `GET /edo/documents/:id` | ✓ | ✓ | — | ✓ | ✓ | — |
| `POST /edo/documents/:id/accept` | ✓ | ✓ | — | — | ✓ | — |
| `POST /edo/documents/:id/accept/prepare` | ✓ | ✓ | — | — | ✓ | — |
| `POST /edo/documents/:id/create-receipt` | ✓ | ✓ | — | ✓ | — | — |
| `GET /edo/documents/:id/pdf` | ✓ | ✓ | — | ✓ | ✓ | — |
| `POST /edo/documents/:id/refresh` | ✓ | ✓ | — | ✓ | ✓ | — |
| `POST /edo/documents/:id/reject` | ✓ | ✓ | — | — | ✓ | — |
| `POST /edo/documents/:id/reject/prepare` | ✓ | ✓ | — | — | ✓ | — |
| `POST /edo/fetch` | ✓ | ✓ | — | ✓ | ✓ | — |
| `POST /edo/import-json` | ✓ | ✓ | — | ✓ | ✓ | — |
| `POST /edo/links` | ✓ | ✓ | — | ✓ | ✓ | — |
| `POST /edo/login` | ✓ | ✓ | — | ✓ | ✓ | — |
| `POST /edo/logout` | ✓ | ✓ | — | ✓ | ✓ | — |
| `GET /export/products.csv` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /export/sales.csv` | ✓ | ✓ | ✓ | — | ✓ | ✓ |
| `GET /export/stock.csv` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /health` | ochiq | ochiq | ochiq | ochiq | ochiq | ochiq |
| `POST /inventory/start` | ✓ | ✓ | — | ✓ | — | — |
| `POST /locations` | ✓ | — | — | — | — | — |
| `POST /node/enroll` | ✓ | — | — | — | — | — |
| `GET /node/status` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `POST /node/sync` | ✓ | — | — | — | — | — |
| `GET /orders` | ✓ | ✓ | — | ✓ | — | — |
| `POST /orders` | ✓ | ✓ | — | ✓ | — | — |
| `GET /orders-meta` | ✓ | ✓ | — | ✓ | — | — |
| `DELETE /orders/:id` | ✓ | ✓ | — | ✓ | — | — |
| `GET /orders/:id` | ✓ | ✓ | — | ✓ | — | — |
| `PUT /orders/:id` | ✓ | ✓ | — | ✓ | — | — |
| `POST /orders/:id/cancel` | ✓ | ✓ | — | ✓ | — | — |
| `GET /orders/:id/compare` | ✓ | ✓ | — | ✓ | — | — |
| `POST /orders/:id/create-receipt` | ✓ | ✓ | — | ✓ | — | — |
| `POST /orders/:id/link-edo` | ✓ | ✓ | — | ✓ | — | — |
| `POST /orders/:id/send` | ✓ | ✓ | — | ✓ | — | — |
| `POST /orders/catalog` | ✓ | ✓ | — | ✓ | — | — |
| `GET /orders/distributors` | ✓ | ✓ | — | ✓ | — | — |
| `GET /orders/needs` | ✓ | ✓ | — | ✓ | — | — |
| `POST /orders/offers` | ✓ | ✓ | — | ✓ | — | — |
| `POST /orders/refresh` | ✓ | ✓ | — | ✓ | — | — |
| `PATCH /org/settings` | ✓ | — | — | — | — | — |
| `GET /partners` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `POST /partners` | ✓ | ✓ | — | ✓ | — | — |
| `PUT /partners/:id` | ✓ | ✓ | — | ✓ | — | — |
| `POST /pos/activate` | ochiq | ochiq | ochiq | ochiq | ochiq | ochiq |
| `POST /pos/asl-check` | qurilma | qurilma | qurilma | qurilma | qurilma | qurilma |
| `GET /pos/drug-catalog` | qurilma | qurilma | qurilma | qurilma | qurilma | qurilma |
| `GET /pos/drug-catalog/search` | qurilma | qurilma | qurilma | qurilma | qurilma | qurilma |
| `POST /pos/push` | qurilma | qurilma | qurilma | qurilma | qurilma | qurilma |
| `GET /pos/sync` | qurilma | qurilma | qurilma | qurilma | qurilma | qurilma |
| `GET /products` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `POST /products` | ✓ | ✓ | — | ✓ | — | — |
| `GET /products/:id` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `PUT /products/:id` | ✓ | ✓ | — | ✓ | — | — |
| `GET /products/unit-names` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `POST /recalls` | ✓ | ✓ | — | — | — | — |
| `GET /registers` | ✓ | — | — | — | — | — |
| `POST /registers` | ✓ | — | — | — | — | — |
| `PATCH /registers/:id` | ✓ | — | — | — | — | — |
| `POST /registers/:id/activation-code` | ✓ | — | — | — | — | — |
| `GET /reports/controlled-journal` | ✓ | ✓ | — | — | ✓ | ✓ |
| `GET /reports/low-stock` | ✓ | ✓ | — | — | ✓ | ✓ |
| `GET /reports/profit` | ✓ | ✓ | — | — | ✓ | ✓ |
| `GET /reports/sales-summary` | ✓ | ✓ | — | — | ✓ | ✓ |
| `GET /sales` | ✓ | ✓ | ✓ | — | ✓ | ✓ |
| `GET /sales/:id` | ✓ | ✓ | ✓ | — | ✓ | ✓ |
| `POST /setup` | ochiq | ochiq | ochiq | ochiq | ochiq | ochiq |
| `GET /stock` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `GET /users` | ✓ | — | — | — | — | — |
| `POST /users` | ✓ | — | — | — | — | — |
| `PATCH /users/:id` | ✓ | — | — | — | — | — |

Ochiq yo'llarning himoyasi:

- `GET /health` — holat (versiyasiz)
- `POST /setup` — kalit yoki faqat shu kompyuterdan; IP bo'yicha cheklov
- `POST /auth/login` — IP bo'yicha cheklov, hisob bloki
- `POST /pos/activate` — bir martalik kod, IP bo'yicha cheklov

## Markaziy server (`apps/hub`)

| Yo'l | admin | billing | support |
|---|---|---|---|
| `GET /audit` | ✓ | — | — |
| `POST /auth/login` | ochiq | ochiq | ochiq |
| `POST /auth/logout` | ✓ | ✓ | ✓ |
| `GET /auth/me` | ✓ | ✓ | ✓ |
| `PATCH /contacts/:id` | ✓ | — | ✓ |
| `POST /contacts/:id/link-code` | ✓ | — | ✓ |
| `GET /didox/settings` | ✓ | ✓ | ✓ |
| `PUT /didox/settings` | ✓ | — | — |
| `GET /distributors` | ✓ | ✓ | ✓ |
| `POST /distributors` | ✓ | — | ✓ |
| `GET /distributors/:id` | ✓ | ✓ | ✓ |
| `PUT /distributors/:id` | ✓ | — | ✓ |
| `PUT /distributors/:id/clients` | ✓ | — | ✓ |
| `POST /distributors/:id/contacts` | ✓ | — | ✓ |
| `POST /distributors/:id/price-lists` | ✓ | — | ✓ |
| `POST /distributors/:id/price-lists/preview` | ✓ | — | ✓ |
| `GET /health` | ochiq | ochiq | ochiq |
| `POST /node/didox/:op` | qurilma | qurilma | qurilma |
| `POST /node/enroll` | ochiq | ochiq | ochiq |
| `POST /node/heartbeat` | qurilma | qurilma | qurilma |
| `POST /node/orders/:op` | qurilma | qurilma | qurilma |
| `POST /node/replicate` | qurilma | qurilma | qurilma |
| `PATCH /nodes/:id` | ✓ | ✓ | ✓ |
| `POST /nodes/:id/enroll-code` | ✓ | ✓ | ✓ |
| `GET /nodes/:id/telemetry` | ✓ | ✓ | ✓ |
| `GET /operators` | ✓ | — | — |
| `POST /operators` | ✓ | — | — |
| `PATCH /operators/:id` | ✓ | — | — |
| `GET /orders` | ✓ | ✓ | ✓ |
| `GET /orders/:id` | ✓ | ✓ | ✓ |
| `GET /orders/:id/file` | ✓ | ✓ | ✓ |
| `POST /orders/:id/resend` | ✓ | — | ✓ |
| `GET /overview` | ✓ | ✓ | ✓ |
| `GET /plans` | ✓ | ✓ | ✓ |
| `POST /plans` | ✓ | ✓ | — |
| `PUT /plans/:id` | ✓ | ✓ | — |
| `GET /price-items/:id/candidates` | ✓ | ✓ | ✓ |
| `POST /price-items/:id/link` | ✓ | — | ✓ |
| `GET /price-lists/:id/items` | ✓ | ✓ | ✓ |
| `POST /setup` | ochiq | ochiq | ochiq |
| `POST /telegram/demo/message` | ✓ | — | ✓ |
| `POST /telegram/demo/press` | ✓ | — | ✓ |
| `GET /telegram/messages` | ✓ | ✓ | ✓ |
| `GET /telegram/settings` | ✓ | ✓ | ✓ |
| `PUT /telegram/settings` | ✓ | — | — |
| `POST /telegram/webhook` | ochiq | ochiq | ochiq |
| `GET /tenants` | ✓ | ✓ | ✓ |
| `POST /tenants` | ✓ | ✓ | — |
| `GET /tenants/:id` | ✓ | ✓ | ✓ |
| `PATCH /tenants/:id` | ✓ | ✓ | — |
| `GET /tenants/:id/data` | ✓ | ✓ | ✓ |
| `GET /tenants/:id/data/:table` | ✓ | — | ✓ |
| `POST /tenants/:id/nodes` | ✓ | ✓ | ✓ |
| `POST /tenants/:id/payments` | ✓ | ✓ | — |

Ochiq yo'llarning himoyasi:

- `GET /health` — holat (versiyasiz)
- `POST /setup` — kalit yoki faqat shu kompyuterdan; IP bo'yicha cheklov
- `POST /auth/login` — IP bo'yicha cheklov, hisob bloki
- `POST /node/enroll` — bir martalik kod, IP bo'yicha cheklov
- `POST /telegram/webhook` — Telegram maxfiy sarlavhasi bilan
