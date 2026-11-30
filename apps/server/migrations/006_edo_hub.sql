-- Didox endi faqat markaziy server orqali (hamkorlik tokeni markazda, docs/DIDOX.md).
-- Dorixonada faqat foydalanuvchi seansi (user-key, 360 daqiqa) shifrlangan holda saqlanadi.

alter table edo_connections drop column partner_token_enc;
alter table edo_connections alter column base_url drop not null;
alter table edo_connections add column login_tin text;
alter table edo_connections add column login_method text check (login_method in ('eimzo', 'password'));
alter table edo_connections add column logged_in_by uuid references users(id);
alter table edo_connections add column logged_in_at timestamptz;
update edo_connections set user_token_enc = null, user_token_expires_at = null, base_url = null;

-- Didox'dagi oxirgi o'zgarish vaqti (updated_unix): o'zgarmagan hujjat qayta yuklanmaydi.
alter table edo_documents add column remote_updated bigint;
-- Bizning amalimiz (qabul qilish / rad etish) — Didox holatidan alohida, kim va qachon qilgani bilan.
alter table edo_documents add column action text check (action in ('accepted', 'rejected'));
alter table edo_documents add column action_at timestamptz;
alter table edo_documents add column action_by uuid references users(id);
alter table edo_documents add column action_comment text;
