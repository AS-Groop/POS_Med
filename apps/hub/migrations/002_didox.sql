-- Didox (EHF operatori) bilan integratsiya: hamkorlik tokeni FAQAT shu yerda, markaziy serverda saqlanadi.
-- Didox kirishni IP manzilga bog'laydi (API ariza shakli sinov va ishchi muhit uchun IP so'raydi), shuning uchun
-- dorixona tugunlari Didox'ga to'g'ridan-to'g'ri emas, markaziy server orqali murojaat qiladi. docs/DIDOX.md

create table didox_settings (
  id boolean primary key default true check (id),           -- bitta qator
  environment text not null check (environment in ('test', 'prod')),
  partner_token_enc text,                                   -- AES-256-GCM (SECRETS_KEY), hech qachon qaytarilmaydi
  updated_by uuid references operators(id),
  updated_at timestamptz not null default now()
);

-- Foydalanish hisobi: Didox tarifida oylik so'rovlar chegarasi bor. Hujjat mazmuni va tokenlar bu yerga YOZILMAYDI.
create table didox_usage (
  tenant_id uuid not null references tenants(id),
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  requests integer not null default 0,
  errors integer not null default 0,
  last_at timestamptz,
  last_error text,
  primary key (tenant_id, month)
);
