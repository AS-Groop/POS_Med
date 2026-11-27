-- POS_Med: boshlang'ich sxema.
--
-- Asosiy qoidalar:
--  * Ko'p dorixona (multi-tenant): HAR BIR jadvalda org_id va PostgreSQL RLS siyosati.
--    Ilova tranzaksiya ichida "SET LOCAL ROLE pos_app" va app.org_id ni o'rnatadi,
--    shunda kodda WHERE org_id unutilsa ham boshqa tashkilot ma'lumoti ko'rinmaydi.
--  * Pul: tiyinda bigint. Miqdor: baza birlikda integer. Stavka: bazis punktda.
--  * Qoldiq to'g'ridan-to'g'ri tahrirlanmaydi: stock_movements — o'zgarmas jurnal,
--    stock_balances — shu jurnalning tranzaksiya ichida yuritiladigan yig'indisi.
--  * Kassa sinxronlashi: har bir sinxronlanadigan qatorda updated_xid (tranzaksiya raqami).
--    Kassa "kursor"dan keyin YAKUNLANGAN tranzaksiyalar o'zgarishini oladi, shuning uchun
--    parallel yozuvlar o'tkazib yuborilmaydi (oddiy ketma-ketlik raqamida bu xavf bor).

do $$ begin
  create role pos_app nologin;
exception when duplicate_object then null;
end $$;

create or replace function app_org() returns uuid
language sql stable as $$
  select nullif(current_setting('app.org_id', true), '')::uuid
$$;

create or replace function touch_row() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_xid := pg_current_xact_id();
  return new;
end $$;

create table app_meta (
  key text primary key,
  value text not null
);
-- Baza zaxiradan tiklanganda tranzaksiya raqamlari qayta boshlanadi: sync_epoch ni
-- o'zgartirish barcha kassalarni to'liq qayta sinxronlashga majbur qiladi.
insert into app_meta (key, value) values ('sync_epoch', gen_random_uuid()::text);

-- ---------------------------------------------------------------- tashkilot

create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  tin text not null unique check (tin ~ '^(\d{9}|\d{14})$'),
  vat_payer boolean not null default true,
  -- pricing, salePolicy, offline, receiptPolicy: qonunchilik o'zgarganda kodsiz sozlanadi
  settings jsonb not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_xid xid8 not null default pg_current_xact_id()
);

create table branches (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  name text not null,
  address text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_xid xid8 not null default pg_current_xact_id()
);

create table locations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  branch_id uuid not null references branches(id),
  name text not null,
  -- sale: vitrina (kassa shu yerdan sotadi); storage: zaxira ombor;
  -- quarantine: qaytgan/bloklangan tovar; fridge: sovuq zanjir
  kind text not null check (kind in ('sale', 'storage', 'quarantine', 'fridge')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_xid xid8 not null default pg_current_xact_id()
);
create index on locations (org_id, branch_id);

create table users (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  login text not null unique check (login = lower(login) and length(login) >= 3),
  full_name text not null,
  password_hash text not null,
  role text not null check (role in ('owner', 'manager', 'pharmacist', 'storekeeper', 'accountant', 'viewer')),
  -- null: barcha filiallar; aks holda faqat shu filial
  branch_id uuid references branches(id),
  active boolean not null default true,
  failed_logins integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_xid xid8 not null default pg_current_xact_id()
);
create index on users (org_id);

create table registers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  branch_id uuid not null references branches(id),
  name text not null,
  sale_location_id uuid not null references locations(id),
  quarantine_location_id uuid not null references locations(id),
  -- Faollashtirish kodi bir martalik; token faqat xesh holida saqlanadi
  activation_hash text,
  activation_expires_at timestamptz,
  token_hash text unique,
  activated_at timestamptz,
  last_seen_at timestamptz,
  app_version text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_xid xid8 not null default pg_current_xact_id()
);
create index on registers (org_id, branch_id);

-- ---------------------------------------------------------------- ma'lumotnomalar

create table products (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  trade_name text not null,
  inn text,                      -- xalqaro patentlanmagan nom (MNN)
  form text,                     -- dori shakli
  dosage text,
  manufacturer text,
  country text,
  mxik_code text check (mxik_code is null or mxik_code ~ '^\d{17}$'),
  package_code text,
  unit_name text not null default 'dona',   -- baza birlik nomi (tabletka, ampula...)
  pack_size integer not null default 1 check (pack_size >= 1),
  divisible boolean not null default false, -- qadoqni bo'lib sotish mumkinmi
  vat_rate_bp integer not null default 1200 check (vat_rate_bp between 0 and 10000),
  rx boolean not null default false,        -- retsept bo'yicha
  marked boolean not null default false,    -- majburiy raqamli markirovka
  controlled text not null default 'none' check (controlled in ('none', 'narcotic', 'psychotropic', 'potent')),
  storage text not null default 'room' check (storage in ('room', 'cool', 'fridge', 'freezer')),
  referent_price bigint check (referent_price is null or referent_price > 0),
  min_stock_units integer not null default 0 check (min_stock_units >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_xid xid8 not null default pg_current_xact_id()
);
create index on products (org_id, lower(trade_name));
create index on products (org_id, lower(inn));
create index on products (org_id, mxik_code);

create table product_barcodes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  product_id uuid not null references products(id),
  gtin text not null check (gtin ~ '^\d{14}$'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_xid xid8 not null default pg_current_xact_id(),
  unique (org_id, gtin)
);
create index on product_barcodes (product_id);

create table partners (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  name text not null,
  tin text not null check (tin ~ '^(\d{9}|\d{14})$'),
  vat_code text,
  address text,
  bank_account text,
  bank_mfo text,
  phone text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_xid xid8 not null default pg_current_xact_id(),
  unique (org_id, tin)
);

-- ---------------------------------------------------------------- hujjatlar

create table doc_counters (
  org_id uuid not null references organizations(id),
  kind text not null,
  year integer not null,
  last integer not null default 0,
  primary key (org_id, kind, year)
);

create table documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  branch_id uuid not null references branches(id),
  kind text not null check (kind in ('receipt', 'transfer', 'write_off', 'supplier_return', 'inventory')),
  status text not null default 'draft' check (status in ('draft', 'posted', 'cancelled')),
  number text not null,
  doc_date date not null,
  -- receipt: qabul qiluvchi joy; boshqalar: tovar chiqadigan joy
  location_id uuid not null references locations(id),
  to_location_id uuid references locations(id),      -- transfer
  partner_id uuid references partners(id),           -- receipt, supplier_return
  supplier_doc_no text,
  supplier_doc_date date,
  source text not null default 'manual' check (source in ('manual', 'edo', 'import')),
  edo_document_id uuid,
  reason text,                                       -- write_off sababi
  note text,
  total_purchase bigint not null default 0,
  total_retail bigint not null default 0,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  posted_by uuid references users(id),
  posted_at timestamptz,
  cancelled_by uuid references users(id),
  cancelled_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_xid xid8 not null default pg_current_xact_id(),
  unique (org_id, kind, number),
  check (kind <> 'transfer' or to_location_id is not null)
);
create index on documents (org_id, kind, doc_date desc);

create table batches (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  product_id uuid not null references products(id),
  series text not null,
  expiry_date date not null,
  manufacture_date date,
  base_price bigint check (base_price is null or base_price > 0),   -- 1 qadoq, QQSsiz (EHF BaseSumma)
  purchase_price bigint not null check (purchase_price >= 0),       -- 1 qadoq, QQS bilan
  retail_price bigint not null check (retail_price > 0),            -- 1 qadoq, QQS bilan
  certificate_no text,
  blocked boolean not null default false,
  block_reason text,
  receipt_document_id uuid references documents(id),
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_xid xid8 not null default pg_current_xact_id()
);
create index on batches (org_id, product_id, expiry_date);
create index on batches (org_id, product_id, series);

create table document_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  document_id uuid not null references documents(id) on delete cascade,
  line_no integer not null,
  product_id uuid not null references products(id),
  batch_id uuid references batches(id),      -- receipt: o'tkazilganda yaratiladi; qolganlarda majburiy
  series text,
  expiry_date date,
  manufacture_date date,
  units integer not null check (units >= 0), -- baza birlikda (inventory: sanalgan miqdor)
  book_units integer,                        -- inventory: sanoq boshidagi hisob qoldig'i
  base_price bigint,
  purchase_price bigint,
  retail_price bigint,
  certificate_no text,
  codes jsonb not null default '[]',         -- markirovka kodlari (asl satrlar)
  note text,
  unique (document_id, line_no)
);
create index on document_lines (org_id, document_id);

create table stock_balances (
  org_id uuid not null references organizations(id),
  location_id uuid not null references locations(id),
  batch_id uuid not null references batches(id),
  product_id uuid not null references products(id),
  -- Manfiy qoldiq faqat kassa sotuvlaridan paydo bo'lishi mumkin (ikki kassa bitta
  -- partiyadan oflayn sotganda): u taqiqlanmaydi, balki ogohlantirish yaratadi.
  units integer not null,
  updated_at timestamptz not null default now(),
  updated_xid xid8 not null default pg_current_xact_id(),
  primary key (location_id, batch_id)
);
create index on stock_balances (org_id, product_id);

create table stock_movements (
  id bigint generated always as identity primary key,
  org_id uuid not null references organizations(id),
  branch_id uuid not null references branches(id),
  location_id uuid not null references locations(id),
  batch_id uuid not null references batches(id),
  product_id uuid not null references products(id),
  units_delta integer not null check (units_delta <> 0),
  kind text not null check (kind in (
    'receipt', 'receipt_cancel', 'transfer_out', 'transfer_in', 'write_off',
    'supplier_return', 'inventory_surplus', 'inventory_shortage', 'sale', 'sale_refund')),
  document_id uuid references documents(id),
  sale_id uuid,
  occurred_at timestamptz not null default now(),
  created_by uuid references users(id)
);
create index on stock_movements (org_id, batch_id, occurred_at);
create index on stock_movements (org_id, product_id, occurred_at);
create index on stock_movements (document_id);
create index on stock_movements (sale_id);

create table marking_codes (
  org_id uuid not null references organizations(id),
  identity text not null,                 -- GTIN + seriya raqami
  code text not null,                     -- to'liq kod, skanerdan o'qilganidek
  product_id uuid not null references products(id),
  batch_id uuid not null references batches(id),
  location_id uuid references locations(id),
  status text not null default 'in_stock' check (status in (
    'in_stock', 'opened', 'sold', 'returned', 'written_off', 'supplier_returned')),
  units_left integer not null check (units_left >= 0),
  sale_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_xid xid8 not null default pg_current_xact_id(),
  primary key (org_id, identity)
);
create index on marking_codes (org_id, batch_id);

create table price_history (
  id bigint generated always as identity primary key,
  org_id uuid not null references organizations(id),
  batch_id uuid not null references batches(id),
  old_price bigint not null,
  new_price bigint not null,
  reason text,
  changed_by uuid not null references users(id),
  changed_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- kassa

create table shifts (
  id uuid primary key,                    -- kassa yaratadi
  org_id uuid not null references organizations(id),
  branch_id uuid not null references branches(id),
  register_id uuid not null references registers(id),
  cashier_id uuid not null references users(id),
  opened_at timestamptz not null,
  opening_cash bigint not null default 0,
  closed_at timestamptz,
  counted_cash bigint,
  expected_cash bigint
);
create index on shifts (org_id, register_id, opened_at desc);

create table cash_operations (
  id uuid primary key,
  org_id uuid not null references organizations(id),
  shift_id uuid not null references shifts(id),
  register_id uuid not null references registers(id),
  cashier_id uuid not null references users(id),
  at timestamptz not null,
  direction text not null check (direction in ('in', 'out')),
  amount bigint not null check (amount > 0),
  reason text not null
);

create table sales (
  id uuid primary key,                    -- kassa yaratadi: takroriy yuborish xavfsiz
  org_id uuid not null references organizations(id),
  branch_id uuid not null references branches(id),
  register_id uuid not null references registers(id),
  shift_id uuid not null references shifts(id),
  cashier_id uuid not null references users(id),
  type text not null check (type in ('sale', 'refund')),
  number integer not null,
  created_at timestamptz not null,        -- kassadagi vaqt
  received_at timestamptz not null default now(),
  subtotal bigint not null,
  discount_total bigint not null,
  total bigint not null,
  vat_total bigint not null,
  change bigint not null default 0,
  payments jsonb not null,
  original_sale_id uuid references sales(id),
  -- fiscal_mode = 'test': fiskal modul ulanmagan sinov cheki. U FISKAL CHEK EMAS.
  fiscal_mode text not null check (fiscal_mode in ('fiscal', 'test')),
  fiscal_status text not null check (fiscal_status in ('registered', 'queued', 'not_fiscal')),
  fiscal_sign text,
  fiscal_receipt_seq text,
  fiscal_module_serial text,
  fiscal_qr_url text,
  offline boolean not null default false,
  unique (register_id, number),
  check ((fiscal_mode = 'test') = (fiscal_status = 'not_fiscal')),
  check (fiscal_mode = 'test' or fiscal_sign is not null)
);
create index on sales (org_id, branch_id, created_at desc);

create table sale_lines (
  id uuid primary key,
  org_id uuid not null references organizations(id),
  sale_id uuid not null references sales(id) on delete cascade,
  line_no integer not null,
  product_id uuid not null references products(id),
  batch_id uuid not null references batches(id),
  units integer not null check (units > 0),
  pack_size integer not null,
  pack_price bigint not null,
  vat_rate_bp integer not null,
  gross bigint not null,
  discount bigint not null,
  total bigint not null,
  vat bigint not null,
  marking_codes jsonb not null default '[]',
  prescription jsonb,
  original_line_id uuid references sale_lines(id)
);
create index on sale_lines (org_id, sale_id);
create index on sale_lines (org_id, product_id);

-- Kassadan kelgan har bir hodisa: idempotentlik kaliti
create table pos_events (
  id uuid primary key,
  org_id uuid not null references organizations(id),
  register_id uuid not null references registers(id),
  kind text not null,
  received_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- nazorat

create table alerts (
  id bigint generated always as identity primary key,
  org_id uuid not null references organizations(id),
  branch_id uuid references branches(id),
  kind text not null,
  severity text not null check (severity in ('info', 'warning', 'critical')),
  message text not null,
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references users(id)
);
create index on alerts (org_id, resolved_at, created_at desc);

create table audit_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references organizations(id),
  user_id uuid references users(id),
  register_id uuid references registers(id),
  action text not null,
  entity text not null,
  entity_id text,
  data jsonb not null default '{}',
  at timestamptz not null default now()
);
create index on audit_log (org_id, at desc);
create index on audit_log (org_id, entity, entity_id);

-- ---------------------------------------------------------------- EHF (Didox va boshqalar)

create table edo_connections (
  org_id uuid primary key references organizations(id),
  provider text not null,
  base_url text not null,
  -- Tokenlar AES-256-GCM bilan shifrlangan holda saqlanadi (kalit: SECRETS_KEY)
  partner_token_enc text,
  user_token_enc text,
  user_token_expires_at timestamptz,
  updated_at timestamptz not null default now()
);

create table edo_documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  provider text not null,
  external_id text not null,
  doc_type text not null,
  number text,
  doc_date date,
  seller_tin text,
  seller_name text,
  total bigint,
  status text,
  raw jsonb not null,
  fetched_at timestamptz not null default now(),
  receipt_document_id uuid references documents(id),
  unique (org_id, provider, external_id)
);

-- EHF qatorini tovar kartochkasiga bog'lash "xotirasi": bir marta qo'lda bog'langach eslab qolinadi
create table edo_product_links (
  org_id uuid not null references organizations(id),
  match_key text not null,               -- 'gtin:...' | 'mxik:...|pkg:...' | 'name:...'
  product_id uuid not null references products(id),
  created_at timestamptz not null default now(),
  primary key (org_id, match_key)
);

-- ---------------------------------------------------------------- triggerlar, RLS, huquqlar

do $$
declare t text;
begin
  foreach t in array array[
    'organizations', 'branches', 'locations', 'users', 'registers', 'products',
    'product_barcodes', 'partners', 'documents', 'batches', 'stock_balances', 'marking_codes'
  ] loop
    execute format('create trigger touch before insert or update on %I for each row execute function touch_row()', t);
  end loop;

  foreach t in array array[
    'branches', 'locations', 'users', 'registers', 'products', 'product_barcodes', 'partners',
    'doc_counters', 'documents', 'batches', 'document_lines', 'stock_balances', 'stock_movements',
    'marking_codes', 'price_history', 'shifts', 'cash_operations', 'sales', 'sale_lines',
    'pos_events', 'alerts', 'audit_log', 'edo_connections', 'edo_documents', 'edo_product_links'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant on %I using (org_id = app_org()) with check (org_id = app_org())', t);
    execute format('grant select, insert, update, delete on %I to pos_app', t);
  end loop;
end $$;

alter table organizations enable row level security;
create policy tenant on organizations using (id = app_org()) with check (id = app_org());
grant select, update on organizations to pos_app;
grant select on app_meta to pos_app;

-- Jurnallar o'zgarmas: ilova roli ularni tahrirlay yoki o'chira olmaydi
revoke update, delete on stock_movements, audit_log, price_history, pos_events from pos_app;
revoke delete on sales, sale_lines, shifts, cash_operations from pos_app;
