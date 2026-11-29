-- Dorilar ma'lumotnomasi: Milliy katalog (tasnif.soliq.uz, 030 guruh) + Davlat reyestrining tasdiqlangan ma'lumoti.
-- UMUMIY jadval: org_id yo'q, barcha tashkilotlar uchun bir xil, ilova roli faqat o'qiydi. Ma'lumot migratsiyada emas,
-- ishga tushishda `apps/server/reference/drug-catalog.jsonl.gz` dan yuklanadi (src/drug-catalog.ts) — fayl yangilansa
-- jadval to'liq almashtiriladi. Tovar kartochkalari (`products`) bu jadvalga bog'lanmagan: u faqat to'ldirish manbai.
-- Batafsil: docs/DORILAR-MALUMOTNOMASI.md

create table drug_catalog (
  mxik_code text primary key check (mxik_code ~ '^\d{17}$'),
  name text not null,                -- savdo nomi (katalog brendi)
  maker text,                        -- katalogdagi ishlab chiqaruvchi
  form text,                         -- shakl, doza, qadoq tavsifi (katalog matni)
  inn text,                          -- katalog bo'yicha xalqaro nom
  atc text,
  cls text,                          -- katalog sinfi (03004 — qadoqlangan dori vositalari ...)
  gtin text check (gtin is null or gtin ~ '^\d{14}$'),
  unit_name text,                    -- taklif: baza birlik nomi
  pack_size integer check (pack_size is null or pack_size >= 1),   -- taklif: qadoqdagi birliklar soni
  pack_text text,                    -- katalogdagi qadoq yozuvi (asl matn)
  benefit_id text,                   -- soliq imtiyozi identifikatori (katalogdan)
  reg_number text,                   -- Davlat reyestri guvohnomasi (faqat tasdiqlangan bog'lanish)
  reg_check text check (reg_check in ('ok', 'maker')),
  reg_name text,
  reg_inn text,
  reg_atc text,
  reg_dosage text,
  reg_maker text,
  reg_country text,
  rx text check (rx in ('rx', 'otc')),
  reg_valid_until date,
  annulled boolean not null default false,
  search text not null               -- qidiruv uchun: kichik harfli nom, MNN, ishlab chiqaruvchi
);
create unique index drug_catalog_gtin on drug_catalog (gtin) where gtin is not null;

grant select on drug_catalog to pos_app;
