-- Didox muhiti: 'demo' (markazdagi namoyish Didox'i — soxta ma'lumot), 'test' yoki 'prod'.
-- Namoyish hujjatlari panelda alohida belgilanadi va haqiqiy hujjatlar bilan adashtirilmaydi.
alter table edo_connections add column environment text;
alter table edo_documents add column environment text;
