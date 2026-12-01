-- Defektura: xaridor so'radi, lekin dori yo'q edi (kassada qayd qilinadi). Buyurtma taklifida ishlatiladi (docs/BUYURTMA.md).
create table defectura (
  id uuid primary key,                          -- kassa yaratadi: takroriy yuborish xavfsiz
  org_id uuid not null references organizations(id),
  branch_id uuid not null references branches(id),
  register_id uuid references registers(id),
  cashier_id uuid references users(id),
  product_id uuid references products(id),      -- dorixonada kartochkasi bo'lsa
  mxik_code text check (mxik_code is null or mxik_code ~ '^\d{17}$'),   -- ma'lumotnomadan tanlangan bo'lsa
  name text not null,
  at timestamptz not null,                      -- kassadagi vaqt
  received_at timestamptz not null default now()
);
create index on defectura (org_id, branch_id, at desc);

alter table defectura enable row level security;
create policy tenant on defectura using (org_id = app_org()) with check (org_id = app_org());
grant select, insert on defectura to pos_app;

-- Buyurtmani distribyutor yuborgan EHF ga bog'lash (buyurtma / EHF / kirim solishtiruvi uchun).
alter table purchase_orders add column edo_document_id uuid references edo_documents(id);
