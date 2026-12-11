-- Operator sessiyalari serverda yuritiladi (docs/XAVFSIZLIK.md X1, X2): «Chiqish», parol o'zgarishi, operator o'chirilishi yoki
-- roli o'zgarishi sessiyani darhol bekor qiladi.
create table operator_sessions (
  id uuid primary key default gen_random_uuid(),
  operator_id uuid not null references operators(id),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  ip text,
  user_agent text
);
create index on operator_sessions (operator_id) where revoked_at is null;
create index on operator_sessions (expires_at);
