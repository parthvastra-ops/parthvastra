alter table public.stores
  add column if not exists latitude numeric,
  add column if not exists longitude numeric,
  add column if not exists google_place_id text;

alter table public.stores
  drop constraint if exists stores_latitude_check,
  add constraint stores_latitude_check check (latitude between -90 and 90),
  drop constraint if exists stores_longitude_check,
  add constraint stores_longitude_check check (longitude between -180 and 180);

grant select, update on public.stores to service_role;
