-- Didox namoyish rejimi (markaz ichidagi soxta Didox, apps/hub/src/didox-demo.ts): hamkorlik tokeni olinguncha butun oqimni ko'rsatish uchun.
alter table didox_settings drop constraint didox_settings_environment_check;
alter table didox_settings add constraint didox_settings_environment_check check (environment in ('demo', 'test', 'prod'));
