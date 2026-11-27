-- POS_Med markaziy serveri (operator tomoni): dorixonalar, tariflar, to'lovlar, litsenziyalar,
-- tugunlar holati va dorixona ma'lumotlarining nusxasi.
--
-- Bu baza faqat operatorga (xizmat ko'rsatuvchiga) tegishli. Dorixonaning ish ma'lumoti dorixona
-- tugunida yuritiladi; bu yerga uning NUSXASI keladi (zaxira va qo'llab-quvvatlash uchun).

create table hub_meta (
  key text primary key,
  value text not null
);

create table operators (
  id uuid primary key default gen_random_uuid(),
  login text not null unique check (login = lower(login) and length(login) >= 3),
  full_name text not null,
  password_hash text not null,
  -- admin: hammasi; billing: dorixonalar, tarif va to'lovlar; support: kuzatuv, ulash kodi, ma'lumotni ko'rish
  role text not null check (role in ('admin', 'billing', 'support')),
  active boolean not null default true,
  failed_logins integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);

create table plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  price_month bigint not null check (price_month >= 0),   -- tiyinda, bir oy uchun
  modules jsonb not null default '[]',                    -- ['edo', 'reports', 'multi_branch']
  max_registers integer not null check (max_registers >= 1),
  max_branches integer not null check (max_branches >= 1),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  tin text not null unique check (tin ~ '^(\d{9}|\d{14})$'),
  contact_name text,
  phone text,
  address text,
  plan_id uuid not null references plans(id),
  -- active: obuna muddatiga qarab ishlaydi; suspended: operator qo'lda to'xtatgan; closed: shartnoma tugagan
  status text not null default 'active' check (status in ('active', 'suspended', 'closed')),
  status_reason text,
  paid_until date not null,
  grace_days integer not null default 5 check (grace_days between 0 and 90),
  restrict_days integer not null default 10 check (restrict_days between 0 and 90),
  offline_limit_days integer not null default 30 check (offline_limit_days between 1 and 365),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  amount bigint not null check (amount >= 0),
  paid_at date not null,
  months integer not null check (months between 1 and 36),
  period_from date not null,
  period_to date not null,
  method text not null check (method in ('bank', 'cash', 'card', 'other')),
  reference text,
  note text,
  operator_id uuid not null references operators(id),
  created_at timestamptz not null default now()
);
create index on payments (tenant_id, created_at desc);

-- Tugun: dorixonadagi lokal server (ombor + panel + kassalar shu orqali ishlaydi)
create table nodes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  enroll_hash text,
  enroll_expires_at timestamptz,
  token_hash text unique,
  enrolled_at timestamptz,
  last_seen_at timestamptz,
  app_version text,
  -- Oxirgi yurak urishida kelgan holat (kassalar, navbat, ogohlantirishlar, bugungi savdo...)
  telemetry jsonb not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index on nodes (tenant_id);

create table licenses (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  node_id uuid not null references nodes(id),
  payload jsonb not null,
  token text not null,
  -- Mazmun o'zgarmaguncha yangi litsenziya chiqarilmaydi
  fingerprint text not null,
  issued_at timestamptz not null default now()
);
create index on licenses (node_id, issued_at desc);

-- Holat tarixi: grafik va "qachondan beri oflayn" savollari uchun
create table telemetry_log (
  id bigint generated always as identity primary key,
  node_id uuid not null references nodes(id),
  at timestamptz not null default now(),
  data jsonb not null
);
create index on telemetry_log (node_id, at desc);

-- Dorixona ma'lumotining nusxasi: jadval nomi + kalit bo'yicha oxirgi holat.
-- Sxemani takrorlamaslik uchun umumiy ko'rinishda (jsonb) saqlanadi.
create table replica_rows (
  node_id uuid not null references nodes(id),
  table_name text not null,
  pk text not null,
  data jsonb not null,
  received_at timestamptz not null default now(),
  primary key (node_id, table_name, pk)
);

-- Operatorlarning har bir amali, jumladan dorixona ma'lumotini KO'RISH ham (sababi bilan) yoziladi
create table hub_audit (
  id bigint generated always as identity primary key,
  operator_id uuid references operators(id),
  node_id uuid references nodes(id),
  action text not null,
  entity text not null,
  entity_id text,
  data jsonb not null default '{}',
  at timestamptz not null default now()
);
create index on hub_audit (at desc);
create index on hub_audit (entity, entity_id);
