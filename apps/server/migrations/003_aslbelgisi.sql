-- Asl Belgisi (milliy markirovka tizimi) Open API bilan bog'lanish. Batafsil: docs/ASL-BELGISI.md

-- Tashkilotning API kaliti (biznes foydalanuvchi kaliti, LK da yaratiladi, ≤ 90 kun). Kalit faqat shifrlangan holda
-- (AES-256-GCM, SECRETS_KEY) saqlanadi va hech qachon qaytarib berilmaydi.
create table asl_connections (
  org_id uuid primary key references organizations(id),
  env text not null check (env in ('stage', 'prod')),
  base_url text not null,
  api_key_enc text,
  key_expires_on timestamptz,        -- §2.1.4 `expiresOn`
  last_check_at timestamptz,
  last_check_ok boolean,
  last_error text,
  updated_at timestamptz not null default now()
);

-- Kod bo'yicha oxirgi tekshiruv natijasi (kesh). Kassa va kirim tekshiruvi shu yerga yozadi; kirimni o'tkazish va
-- kassadan kelgan sotuvni qayd qilish tarmoqqa chiqmasdan shu jadvalga qaraydi (dorixona internetga bog'liq emas).
create table asl_code_checks (
  org_id uuid not null references organizations(id),
  identity text not null,            -- GTIN + seriya (marking_codes kaliti); quti kodi uchun kodning o'zi
  code text not null,                -- so'ralgan identifikatsiya kodi
  context text not null check (context in ('sale', 'receipt', 'manual')),
  verdict text not null check (verdict in ('ok', 'negative')),
  issues jsonb not null default '[]',
  info jsonb not null default '{}',  -- AslCodeInfo (holat, egalik, muddat, seriya...)
  checked_at timestamptz not null default now(),
  primary key (org_id, identity)
);
create index on asl_code_checks (org_id, checked_at);

alter table asl_connections enable row level security;
create policy tenant on asl_connections using (org_id = app_org()) with check (org_id = app_org());
grant select, insert, update, delete on asl_connections to pos_app;

alter table asl_code_checks enable row level security;
create policy tenant on asl_code_checks using (org_id = app_org()) with check (org_id = app_org());
grant select, insert, update, delete on asl_code_checks to pos_app;
