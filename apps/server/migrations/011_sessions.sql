-- Panel sessiyalari serverda yuritiladi (docs/XAVFSIZLIK.md X1, X2): «Chiqish», parol o'zgarishi, foydalanuvchi o'chirilishi yoki
-- roli o'zgarishi sessiyani darhol bekor qiladi; token imzosi va muddati to'g'ri bo'lsa ham bekor qilingan sessiya ishlamaydi.
create table user_sessions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  user_id uuid not null references users(id),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  ip text,
  user_agent text
);
create index on user_sessions (user_id) where revoked_at is null;
create index on user_sessions (expires_at);

alter table user_sessions enable row level security;
create policy tenant on user_sessions using (org_id = app_org()) with check (org_id = app_org());
-- Ilova roli sessiyani ko'radi va bekor qiladi; yaratish va eskisini tozalash kirish bosqichida (tashkilot kontekstidan tashqarida).
grant select, update on user_sessions to pos_app;
