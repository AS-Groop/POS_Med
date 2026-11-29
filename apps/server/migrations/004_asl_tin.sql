-- Asl Belgisidagi ishtirokchi STIRi tashkilot STIRidan farq qilsa (masalan namoyish tashkilotida haqiqiy dorixona kaliti
-- bilan sinash yoki JShShIR bilan ro'yxatdan o'tgan YaTT). null — tashkilot STIRi ishlatiladi.
alter table asl_connections add column party_tin text check (party_tin is null or party_tin ~ '^(\d{9}|\d{14})$');
