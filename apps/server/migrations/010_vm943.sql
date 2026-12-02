-- 943-son qaror (onlayn-NKM va virtual kassa) talablari bo'yicha kassa chekining qo'shimcha ma'lumotlari.
-- Tuzatuvchi chek asosi (1-ilova 38¹-band): {reason, basis, settledOn}; oddiy chekda null.
alter table sales add column correction jsonb;
-- Qaytarish chekida pulni olgan xaridorning F.I.O. (1-ilova 37-band — yozma ariza asosida).
alter table sales add column refund_buyer text;
