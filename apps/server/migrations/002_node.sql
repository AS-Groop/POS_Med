-- Dorixona tuguni: markaziy serverga ulanish holati va ma'lumot nusxasini yuborish uchun tayyorgarlik.

-- Tugunning o'z holati (tashkilotga bog'liq emas): markaziy server manzili, tugun tokeni (shifrlangan),
-- litsenziya, oxirgi aloqa vaqti, nusxa kursori. Ilova roli (pos_app) bu jadvalga kira olmaydi.
create table node_state (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

-- Nusxa "o'zgargan qatorlar" bo'yicha yuboriladi, shuning uchun jurnal jadvallariga ham
-- o'zgarish belgisi (tranzaksiya raqami) qo'shiladi.
do $$
declare t text;
begin
  foreach t in array array['stock_movements', 'price_history', 'shifts', 'cash_operations', 'sales', 'alerts', 'audit_log'] loop
    execute format('alter table %I add column updated_at timestamptz not null default now()', t);
    execute format('alter table %I add column updated_xid xid8 not null default pg_current_xact_id()', t);
    execute format('create trigger touch before insert or update on %I for each row execute function touch_row()', t);
    execute format('create index on %I (updated_xid)', t);
  end loop;

  foreach t in array array[
    'organizations', 'branches', 'locations', 'users', 'registers', 'products', 'product_barcodes',
    'partners', 'documents', 'batches', 'stock_balances', 'marking_codes'
  ] loop
    execute format('create index if not exists %I on %I (updated_xid)', t || '_updated_xid', t);
  end loop;
end $$;
