-- Anno Luce accounts. Additive only. RLS on every new table.
-- Access from the app is service-role after a verified Supabase Auth session.
-- Do not apply this from application deploys automatically.

-- Account row: welcome mail is sent at most once.
create table if not exists public.kwb_anno_luce_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  welcome_sent_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.kwb_anno_luce_accounts is
  'Anno Luce signed-in accounts. welcome_sent_at records the single welcome email.';

alter table public.kwb_anno_luce_accounts enable row level security;
alter table public.kwb_anno_luce_accounts force row level security;

revoke all on table public.kwb_anno_luce_accounts from public, anon, authenticated;
grant select, insert, update, delete on table public.kwb_anno_luce_accounts to service_role;

create policy kwb_anno_luce_accounts_owner_select
  on public.kwb_anno_luce_accounts
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- Short-lived, single-use codes that attach an MCP forecast to a signed-in account.
-- Only the SHA-256 hash is stored.
create table if not exists public.kwb_anno_luce_link_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  constraint kwb_anno_luce_link_codes_hash_check check (code_hash ~ '^[0-9a-f]{64}$')
);

comment on table public.kwb_anno_luce_link_codes is
  'Hashed, single-use Anno Luce linking codes. Plaintext codes are never stored.';

create unique index if not exists kwb_anno_luce_link_codes_hash_idx
  on public.kwb_anno_luce_link_codes (code_hash);

create index if not exists kwb_anno_luce_link_codes_user_created_idx
  on public.kwb_anno_luce_link_codes (user_id, created_at desc);

alter table public.kwb_anno_luce_link_codes enable row level security;
alter table public.kwb_anno_luce_link_codes force row level security;

revoke all on table public.kwb_anno_luce_link_codes from public, anon, authenticated;
grant select, insert, update, delete on table public.kwb_anno_luce_link_codes to service_role;

-- Owned forecasts. Email, webhook URL and share id stay off the public snapshot.
create table if not exists public.kwb_anno_luce_forecasts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  label text,
  forecast_input jsonb not null,
  latest_snapshot_id text not null,
  next_update_at timestamptz not null,
  update_frequency text not null default 'monthly',
  notify_email boolean not null default true,
  webhook_url text,
  public_share_id text,
  last_annual_eur numeric,
  last_update_at timestamptz,
  update_claimed_for timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kwb_anno_luce_forecasts_label_check check (
    label is null or (char_length(label) between 1 and 40)
  ),
  constraint kwb_anno_luce_forecasts_input_object check (jsonb_typeof(forecast_input) = 'object'),
  constraint kwb_anno_luce_forecasts_frequency_check check (
    update_frequency in ('weekly', 'monthly', 'quarterly')
  ),
  constraint kwb_anno_luce_forecasts_share_id_check check (
    public_share_id is null or public_share_id ~ '^[A-Za-z0-9_-]{16,32}$'
  ),
  constraint kwb_anno_luce_forecasts_webhook_check check (
    webhook_url is null
    or (
      webhook_url like 'https://%'
      and char_length(webhook_url) between 12 and 500
    )
  ),
  constraint kwb_anno_luce_forecasts_snapshot_fk
    foreign key (latest_snapshot_id) references public.kwb_anno_luce_snapshots (id)
);

comment on table public.kwb_anno_luce_forecasts is
  'Anno Luce forecasts owned by a signed-in account. Public share uses public_share_id only.';

create unique index if not exists kwb_anno_luce_forecasts_snapshot_idx
  on public.kwb_anno_luce_forecasts (latest_snapshot_id);

create unique index if not exists kwb_anno_luce_forecasts_share_idx
  on public.kwb_anno_luce_forecasts (public_share_id)
  where public_share_id is not null;

create index if not exists kwb_anno_luce_forecasts_user_idx
  on public.kwb_anno_luce_forecasts (user_id, created_at desc);

create index if not exists kwb_anno_luce_forecasts_due_idx
  on public.kwb_anno_luce_forecasts (next_update_at);

alter table public.kwb_anno_luce_forecasts enable row level security;
alter table public.kwb_anno_luce_forecasts force row level security;

revoke all on table public.kwb_anno_luce_forecasts from public, anon, authenticated;
grant select, insert, update, delete on table public.kwb_anno_luce_forecasts to service_role;

create policy kwb_anno_luce_forecasts_owner_select
  on public.kwb_anno_luce_forecasts
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy kwb_anno_luce_forecasts_owner_update
  on public.kwb_anno_luce_forecasts
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
