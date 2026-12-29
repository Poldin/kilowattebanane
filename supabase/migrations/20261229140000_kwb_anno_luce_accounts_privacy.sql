-- Additive follow-up for Anno Luce accounts.
-- Every snapshot that belonged to an owned forecast stays private.
-- Update codes are hashed and single-use. Do not apply from application deploys.

create table if not exists public.kwb_anno_luce_forecast_snapshots (
  snapshot_id text primary key references public.kwb_anno_luce_snapshots (id),
  forecast_id uuid not null references public.kwb_anno_luce_forecasts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

comment on table public.kwb_anno_luce_forecast_snapshots is
  'Maps every owned Anno Luce snapshot, including superseded ones, to its forecast.';

create index if not exists kwb_anno_luce_forecast_snapshots_forecast_idx
  on public.kwb_anno_luce_forecast_snapshots (forecast_id);

alter table public.kwb_anno_luce_forecast_snapshots enable row level security;
alter table public.kwb_anno_luce_forecast_snapshots force row level security;

revoke all on table public.kwb_anno_luce_forecast_snapshots from public, anon, authenticated;
grant select, insert, update, delete on table public.kwb_anno_luce_forecast_snapshots to service_role;

alter table public.kwb_anno_luce_link_codes
  add column if not exists forecast_id uuid references public.kwb_anno_luce_forecasts (id) on delete cascade;

comment on column public.kwb_anno_luce_link_codes.forecast_id is
  'When set, the code updates that owned forecast. When null, the code attaches a new forecast.';

create index if not exists kwb_anno_luce_link_codes_forecast_idx
  on public.kwb_anno_luce_link_codes (forecast_id)
  where forecast_id is not null;

-- Version history of an owned forecast. Owner-only, service role from the app.
create table if not exists public.kwb_anno_luce_forecast_versions (
  id uuid primary key default gen_random_uuid(),
  forecast_id uuid not null references public.kwb_anno_luce_forecasts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  snapshot_id text not null references public.kwb_anno_luce_snapshots (id),
  reason text not null,
  annual_eur numeric,
  annual_kwh numeric,
  best_offer_name text,
  created_at timestamptz not null default now(),
  constraint kwb_anno_luce_forecast_versions_reason_check check (
    reason in ('created', 'recalculated', 'mcp_update', 'scheduled')
  )
);

comment on table public.kwb_anno_luce_forecast_versions is
  'Owner-only history of an Anno Luce forecast. Each row points at the snapshot of that version and records the best offer estimate at that time.';

create index if not exists kwb_anno_luce_forecast_versions_forecast_idx
  on public.kwb_anno_luce_forecast_versions (forecast_id, created_at desc);

alter table public.kwb_anno_luce_forecast_versions enable row level security;
alter table public.kwb_anno_luce_forecast_versions force row level security;

revoke all on table public.kwb_anno_luce_forecast_versions from public, anon, authenticated;
grant select, insert, update, delete on table public.kwb_anno_luce_forecast_versions to service_role;

create policy kwb_anno_luce_forecast_versions_owner_select
  on public.kwb_anno_luce_forecast_versions
  for select
  to authenticated
  using ((select auth.uid()) = user_id);
