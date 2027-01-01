-- Past electricity bills for Stima Luce. Additive only.
-- Access from the app is service-role after a verified session, same as owned forecasts.
-- Do not apply this from application deploys automatically.

create table if not exists public.kwb_anno_luce_bills (
  id uuid primary key default gen_random_uuid(),
  forecast_id uuid not null references public.kwb_anno_luce_forecasts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  bill_key text not null,
  period_from date not null,
  period_to date not null,
  kwh numeric not null,
  eur numeric not null,
  monthly_kwh jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kwb_anno_luce_bills_period_check check (period_from <= period_to),
  constraint kwb_anno_luce_bills_kwh_check check (kwh > 0),
  constraint kwb_anno_luce_bills_eur_check check (eur >= 0),
  constraint kwb_anno_luce_bills_key_check check (char_length(bill_key) between 1 and 40),
  constraint kwb_anno_luce_bills_monthly_object check (
    monthly_kwh is null or jsonb_typeof(monthly_kwh) = 'array'
  )
);

comment on table public.kwb_anno_luce_bills is
  'Real past bills for one owned Stima Luce forecast. Totals exclude canone RAI. Display also keeps the same bills on forecast_input.';

create unique index if not exists kwb_anno_luce_bills_forecast_key_idx
  on public.kwb_anno_luce_bills (forecast_id, bill_key);

create index if not exists kwb_anno_luce_bills_user_idx
  on public.kwb_anno_luce_bills (user_id, period_from);

alter table public.kwb_anno_luce_bills enable row level security;
alter table public.kwb_anno_luce_bills force row level security;

revoke all on table public.kwb_anno_luce_bills from public, anon, authenticated;
grant select, insert, update, delete on table public.kwb_anno_luce_bills to service_role;

create policy kwb_anno_luce_bills_owner_select
  on public.kwb_anno_luce_bills
  for select
  to authenticated
  using ((select auth.uid()) = user_id);
