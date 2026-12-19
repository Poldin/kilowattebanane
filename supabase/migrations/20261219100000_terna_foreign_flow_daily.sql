-- Aggregato giornaliero per paese degli scambi fisici con l'estero (Terna).
-- Consente il bilancio degli ultimi 12 mesi (~2.900 righe/anno) senza leggere le righe a 15 minuti.

create table if not exists public.terna_foreign_flow_daily (
  delivery_date date not null,
  country text not null,
  import_mwh numeric not null,
  export_mwh numeric not null,
  net_mwh numeric not null,
  slots integer not null,
  fetched_at timestamptz not null default now(),
  primary key (delivery_date, country)
);

comment on table public.terna_foreign_flow_daily is
  'Aggregato giornaliero per paese degli scambi elettrici con l''estero (fonte Terna).';

alter table public.terna_foreign_flow_daily enable row level security;

drop policy if exists terna_foreign_flow_daily_select on public.terna_foreign_flow_daily;
create policy terna_foreign_flow_daily_select
  on public.terna_foreign_flow_daily
  for select
  to anon, authenticated
  using (true);
