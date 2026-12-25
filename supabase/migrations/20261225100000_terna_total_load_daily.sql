-- Aggregato giornaliero del fabbisogno elettrico nazionale (Terna Total Load).
-- Consente il rapporto import/consumi sugli ultimi 12 mesi senza leggere le righe a 15 minuti.

create table if not exists public.terna_total_load_daily (
  delivery_date date primary key,
  consumption_gwh numeric not null,
  slots integer not null,
  fetched_at timestamptz not null default now()
);

comment on table public.terna_total_load_daily is
  'Consumo elettrico nazionale giornaliero in GWh (fonte Terna Total Load).';

alter table public.terna_total_load_daily enable row level security;

drop policy if exists terna_total_load_daily_select on public.terna_total_load_daily;
create policy terna_total_load_daily_select
  on public.terna_total_load_daily
  for select
  to anon, authenticated
  using (true);
