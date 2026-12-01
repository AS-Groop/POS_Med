-- Distribyutorlarga buyurtma (docs/BUYURTMA.md).
-- Markazda: distribyutorlar, ularning kunlik prays-listlari, dorixonalardan kelgan buyurtmalar va Telegram bot.
-- Dorixona savdo ma'lumoti bu yerga YOZILMAYDI — faqat dorixona o'zi yuborgan buyurtma.

-- Dorilar ma'lumotnomasining markazdagi nusxasi (prays qatorlarini dori bilan bog'lash uchun). Manba fayl tugunniki bilan
-- bir xil: apps/server/reference/drug-catalog.jsonl.gz (src/catalog.ts ishga tushishda yuklaydi).
create table drug_catalog (
  mxik_code text primary key check (mxik_code ~ '^\d{17}$'),
  name text not null,
  maker text,
  form text,
  inn text,
  gtin text check (gtin is null or gtin ~ '^\d{14}$'),
  pack_size integer,
  rx text,
  annulled boolean not null default false,
  search text not null
);
create unique index drug_catalog_gtin on drug_catalog (gtin) where gtin is not null;

create table distributors (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  tin text not null unique check (tin ~ '^(\d{9}|\d{14})$'),
  phone text,
  address text,
  license_no text,                               -- farmatsevtik faoliyat litsenziyasi
  license_until date,
  min_order_amount bigint not null default 0 check (min_order_amount >= 0),   -- tiyinda
  -- all: obunasi bor barcha dorixonalar narxni ko'radi va buyurtma bera oladi; clients: faqat distributor_clients dagilar
  visibility text not null default 'all' check (visibility in ('all', 'clients')),
  response_minutes integer not null default 60 check (response_minutes between 5 and 1440),
  price_mapping jsonb,                           -- oxirgi tasdiqlangan ustunlar (keyingi yuklashda taklif qilinadi)
  active boolean not null default true,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table distributor_clients (
  distributor_id uuid not null references distributors(id),
  tenant_id uuid not null references tenants(id),
  created_at timestamptz not null default now(),
  primary key (distributor_id, tenant_id)
);

-- Buyurtma oladigan xodimlar (sotuv menejeri). Telegram faqat bir martalik havola orqali bog'lanadi.
create table distributor_contacts (
  id uuid primary key default gen_random_uuid(),
  distributor_id uuid not null references distributors(id),
  full_name text not null,
  phone text,
  telegram_chat_id bigint,
  telegram_name text,                            -- bog'langanda Telegram'dagi ko'rinadigan ism (faqat ma'lumot)
  link_code_hash text unique,                    -- bir martalik kodning xeshi (kodning o'zi saqlanmaydi)
  link_expires_at timestamptz,
  linked_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index distributor_contacts_chat on distributor_contacts (distributor_id, telegram_chat_id) where telegram_chat_id is not null;

create table price_lists (
  id uuid primary key default gen_random_uuid(),
  distributor_id uuid not null references distributors(id),
  valid_date date not null,
  source text not null check (source in ('excel', 'csv', 'manual', 'telegram')),
  file_name text,
  rows integer not null default 0,
  matched integer not null default 0,
  skipped integer not null default 0,
  -- har bir distribyutorda bitta joriy prays; eskilari tarix uchun qoladi
  current boolean not null default true,
  uploaded_by uuid references operators(id),
  uploaded_at timestamptz not null default now()
);
create unique index price_lists_current on price_lists (distributor_id) where current;

create table price_items (
  id uuid primary key default gen_random_uuid(),
  price_list_id uuid not null references price_lists(id),
  distributor_id uuid not null references distributors(id),
  row_no integer not null,
  code text,                                     -- distribyutorning o'z kodi
  name text not null,
  manufacturer text,
  gtin text check (gtin is null or gtin ~ '^\d{14}$'),
  mxik_code text check (mxik_code is null or mxik_code ~ '^\d{17}$'),
  price bigint not null check (price > 0),       -- tiyinda, bir qadoq uchun
  vat_bp integer check (vat_bp is null or vat_bp between 0 and 10000),
  stock integer check (stock is null or stock >= 0),   -- qadoq
  expiry date,
  -- ma'lumotnoma bilan bog'lanish natijasi
  match_mxik text references drug_catalog(mxik_code) on delete set null,
  match_method text check (match_method in ('gtin', 'mxik', 'link', 'name')),
  search text not null
);
create index on price_items (price_list_id);
create index on price_items (match_mxik);
create index on price_items (gtin);

-- Operator tasdiqlagan bog'lanish: ertangi praysda shu kod yoki nom avtomatik bog'lanadi.
create table price_links (
  distributor_id uuid not null references distributors(id),
  match_key text not null,                       -- 'code:...' | 'name:...'
  mxik_code text not null references drug_catalog(mxik_code) on delete cascade,
  created_by uuid references operators(id),
  created_at timestamptz not null default now(),
  primary key (distributor_id, match_key)
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  node_id uuid not null references nodes(id),
  client_order_id uuid not null,                 -- tugundagi buyurtma identifikatori (takroriy yuborishdan himoya)
  number text not null,                          -- dorixonadagi buyurtma raqami
  distributor_id uuid not null references distributors(id),
  status text not null check (status in ('sent', 'delivered', 'accepted', 'rejected', 'shipped', 'received', 'cancelled')),
  total bigint not null check (total >= 0),
  lines_count integer not null,
  comment text,
  branch_name text,
  delivery_address text,
  contact_name text,
  contact_phone text,
  response_comment text,
  responded_by uuid references distributor_contacts(id),
  responded_at timestamptz,
  respond_by timestamptz not null,               -- javob muddati: o'tsa «kechikmoqda» deb ko'rsatiladi (holat o'zgarmaydi)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, client_order_id)
);
create index on orders (distributor_id, created_at desc);
create index on orders (tenant_id, updated_at);

create table order_lines (
  order_id uuid not null references orders(id),
  line_no integer not null,
  price_item_id uuid references price_items(id),
  mxik_code text,
  gtin text,
  code text,
  name text not null,
  manufacturer text,
  qty integer not null check (qty > 0),          -- qadoq
  price bigint not null check (price > 0),       -- buyurtma paytidagi narx (muzlatilgan)
  expiry date,
  primary key (order_id, line_no)
);

create table order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references orders(id),
  at timestamptz not null default now(),
  status text not null,
  actor text not null check (actor in ('node', 'telegram', 'operator', 'system')),
  actor_name text,
  note text
);
create index on order_events (order_id, id);

create table telegram_settings (
  id boolean primary key default true check (id),
  -- demo: Telegram'ga hech narsa yuborilmaydi, xabarlar operator panelida ko'rinadi va tugmalar u yerdan bosiladi
  mode text not null check (mode in ('demo', 'live')),
  bot_token_enc text,                            -- AES-256-GCM (SECRETS_KEY), hech qachon qaytarilmaydi
  bot_username text,
  webhook_secret_enc text,                       -- Telegram X-Telegram-Bot-Api-Secret-Token
  delivery text not null default 'polling' check (delivery in ('polling', 'webhook')),
  updated_by uuid references operators(id),
  updated_at timestamptz not null default now()
);

-- Chiquvchi xabarlar navbati (qayta urinish bilan) va kiruvchi amallar jurnali.
create table telegram_messages (
  id bigint generated always as identity primary key,
  direction text not null check (direction in ('out', 'in')),
  chat_id bigint not null,
  contact_id uuid references distributor_contacts(id),
  order_id uuid references orders(id),
  kind text not null,                            -- order | status | link | reply | callback
  text text not null,
  buttons jsonb,
  attachment text,                               -- 'order_xlsx'
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'done')),
  attempts integer not null default 0,
  error text,
  telegram_message_id bigint,
  demo boolean not null default false,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index on telegram_messages (status, id) where status = 'pending';
create index on telegram_messages (order_id);
