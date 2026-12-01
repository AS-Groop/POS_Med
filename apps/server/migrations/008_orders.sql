-- Distribyutorlarga buyurtma — dorixona tomonidagi nusxa (docs/BUYURTMA.md).
-- Buyurtma shu yerda internetsiz tuziladi (qoralama), markaziy server orqali distribyutorga yuboriladi, holati markazdan olinadi.
-- Narxlar markazdagi prays-listdan; buyurtma qatoriga yuborish paytidagi narx yoziladi (keyin o'zgarmaydi).

create table purchase_orders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  branch_id uuid not null references branches(id),
  seq integer not null,
  number text not null,
  distributor_id uuid not null,                 -- markazdagi distribyutor identifikatori
  distributor_name text not null,
  distributor_tin text,
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'delivered', 'accepted', 'rejected', 'shipped', 'received', 'cancelled')),
  total bigint not null default 0 check (total >= 0),
  comment text,
  response_comment text,
  responded_by text,
  overdue boolean not null default false,
  hub_order_id uuid,
  send_error text,                              -- oxirgi yuborish xatosi (masalan, prays yangilangan)
  receipt_document_id uuid references documents(id),
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  status_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (org_id, seq)
);
create index on purchase_orders (org_id, created_at desc);

create table purchase_order_lines (
  org_id uuid not null references organizations(id),
  order_id uuid not null references purchase_orders(id) on delete cascade,
  line_no integer not null,
  price_item_id uuid not null,                  -- markazdagi prays qatori
  product_id uuid references products(id),      -- dorixonadagi tovar kartochkasi (bo'lsa)
  mxik_code text,
  gtin text,
  code text,
  name text not null,
  manufacturer text,
  qty integer not null check (qty > 0),         -- qadoq
  price bigint not null check (price > 0),      -- bir qadoq narxi, tiyinda
  expiry date,
  primary key (order_id, line_no)
);

do $$
declare t text;
begin
  foreach t in array array['purchase_orders', 'purchase_order_lines'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant on %I using (org_id = app_org()) with check (org_id = app_org())', t);
    execute format('grant select, insert, update, delete on %I to pos_app', t);
  end loop;
end $$;
