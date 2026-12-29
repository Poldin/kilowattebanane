-- Anno Luce reminders, offer watches and estimate-variation alerts.
-- Additive only. RLS matches the other Anno Luce account tables.
-- Do not apply this from application deploys automatically.
-- Apply this file before merging the notifications PR:
--   supabase/migrations/20261229200000_kwb_anno_luce_notifications.sql

alter table public.kwb_anno_luce_forecasts
  add column if not exists variation_threshold_pct numeric,
  add column if not exists variation_checked_at timestamptz,
  add column if not exists variation_alert_key text;

alter table public.kwb_anno_luce_forecasts
  drop constraint if exists kwb_anno_luce_forecasts_variation_check;

alter table public.kwb_anno_luce_forecasts
  add constraint kwb_anno_luce_forecasts_variation_check check (
    variation_threshold_pct is null
    or (variation_threshold_pct >= 1 and variation_threshold_pct <= 80)
  );

comment on column public.kwb_anno_luce_forecasts.variation_threshold_pct is
  'When set, the daily job recomputes the estimate and notifies if it moved by more than this percent versus the last saved estimate.';

create table if not exists public.kwb_anno_luce_reminders (
  id uuid primary key default gen_random_uuid(),
  forecast_id uuid not null references public.kwb_anno_luce_forecasts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  action_text text not null,
  due_at timestamptz not null,
  recurrence text,
  last_sent_for timestamptz,
  active boolean not null default true,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kwb_anno_luce_reminders_action_check check (
    char_length(action_text) between 1 and 120
  ),
  constraint kwb_anno_luce_reminders_recurrence_check check (
    recurrence is null or recurrence in ('weekly', 'monthly', 'quarterly')
  )
);

comment on table public.kwb_anno_luce_reminders is
  'Dated Anno Luce reminders. The default row mirrors the previous periodic update.';

create unique index if not exists kwb_anno_luce_reminders_default_idx
  on public.kwb_anno_luce_reminders (forecast_id)
  where is_default and active;

create index if not exists kwb_anno_luce_reminders_due_idx
  on public.kwb_anno_luce_reminders (due_at)
  where active;

create index if not exists kwb_anno_luce_reminders_forecast_idx
  on public.kwb_anno_luce_reminders (forecast_id, due_at);

alter table public.kwb_anno_luce_reminders enable row level security;
alter table public.kwb_anno_luce_reminders force row level security;

revoke all on table public.kwb_anno_luce_reminders from public, anon, authenticated;
grant select, insert, update, delete on table public.kwb_anno_luce_reminders to service_role;

create policy kwb_anno_luce_reminders_owner_select
  on public.kwb_anno_luce_reminders
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create table if not exists public.kwb_anno_luce_offer_watches (
  id uuid primary key default gen_random_uuid(),
  forecast_id uuid not null references public.kwb_anno_luce_forecasts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  offer_code text not null,
  offer_name text not null,
  snapshot jsonb not null,
  sent_keys text[] not null default '{}',
  last_checked_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kwb_anno_luce_offer_watches_code_check check (
    char_length(offer_code) between 8 and 40
  ),
  constraint kwb_anno_luce_offer_watches_name_check check (
    char_length(offer_name) between 1 and 120
  ),
  constraint kwb_anno_luce_offer_watches_snapshot_object check (jsonb_typeof(snapshot) = 'object')
);

comment on table public.kwb_anno_luce_offer_watches is
  'Offers a signed-in forecast follows. Daily checks notify only on real changes.';

create unique index if not exists kwb_anno_luce_offer_watches_active_idx
  on public.kwb_anno_luce_offer_watches (forecast_id, offer_code)
  where active;

create index if not exists kwb_anno_luce_offer_watches_check_idx
  on public.kwb_anno_luce_offer_watches (last_checked_at)
  where active;

alter table public.kwb_anno_luce_offer_watches enable row level security;
alter table public.kwb_anno_luce_offer_watches force row level security;

revoke all on table public.kwb_anno_luce_offer_watches from public, anon, authenticated;
grant select, insert, update, delete on table public.kwb_anno_luce_offer_watches to service_role;

create policy kwb_anno_luce_offer_watches_owner_select
  on public.kwb_anno_luce_offer_watches
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- Existing forecasts keep the periodic update as the default reminder.
insert into public.kwb_anno_luce_reminders (
  forecast_id, user_id, action_text, due_at, recurrence, is_default, active
)
select
  f.id,
  f.user_id,
  'Aggiorna la stima con i nuovi consumi',
  f.next_update_at,
  f.update_frequency,
  true,
  true
from public.kwb_anno_luce_forecasts f
where not exists (
  select 1
  from public.kwb_anno_luce_reminders r
  where r.forecast_id = f.id
    and r.is_default
    and r.active
);
