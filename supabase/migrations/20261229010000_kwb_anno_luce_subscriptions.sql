-- Monthly Anno Luce subscriptions. Personal data (email, update/confirm tokens)
-- lives only here: RLS forced, no grants to anon/authenticated, service role only.
-- Snapshots stay anonymous. Do not apply this from application deploys automatically
-- until the operator runs it; this file is the source of truth.

create table if not exists public.kwb_anno_luce_subscriptions (
  id uuid primary key default gen_random_uuid(),
  email text,
  email_verified_at timestamptz,
  confirm_token_hash text,
  confirm_sent_at timestamptz,
  confirm_sends smallint not null default 0,
  unsubscribe_token uuid not null default gen_random_uuid(),
  update_token_hash text not null,
  forecast_input jsonb not null,
  latest_snapshot_id text not null,
  next_update_at timestamptz not null,
  reminder_sent_for timestamptz,
  unsubscribed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kwb_anno_luce_subscriptions_email_check check (
    email is null
    or (
      email = lower(email)
      and char_length(email) between 3 and 254
      and position('@' in email) > 1
      and email !~ '\s'
    )
  ),
  constraint kwb_anno_luce_subscriptions_confirm_hash_check check (
    confirm_token_hash is null or confirm_token_hash ~ '^[0-9a-f]{64}$'
  ),
  constraint kwb_anno_luce_subscriptions_update_hash_check check (
    update_token_hash ~ '^[0-9a-f]{64}$'
  ),
  constraint kwb_anno_luce_subscriptions_confirm_sends_check check (confirm_sends >= 0),
  constraint kwb_anno_luce_subscriptions_input_object check (jsonb_typeof(forecast_input) = 'object'),
  constraint kwb_anno_luce_subscriptions_snapshot_fk
    foreign key (latest_snapshot_id) references public.kwb_anno_luce_snapshots (id)
);

comment on table public.kwb_anno_luce_subscriptions is
  'Anno Luce monthly subscriptions. Email and tokens are private. Service role only.';

create unique index if not exists kwb_anno_luce_subscriptions_update_token_hash_idx
  on public.kwb_anno_luce_subscriptions (update_token_hash);

create unique index if not exists kwb_anno_luce_subscriptions_unsubscribe_token_idx
  on public.kwb_anno_luce_subscriptions (unsubscribe_token);

create unique index if not exists kwb_anno_luce_subscriptions_confirm_token_hash_idx
  on public.kwb_anno_luce_subscriptions (confirm_token_hash)
  where confirm_token_hash is not null;

create index if not exists kwb_anno_luce_subscriptions_latest_snapshot_idx
  on public.kwb_anno_luce_subscriptions (latest_snapshot_id);

create index if not exists kwb_anno_luce_subscriptions_due_idx
  on public.kwb_anno_luce_subscriptions (next_update_at)
  where unsubscribed_at is null
    and email_verified_at is not null
    and email is not null;

create index if not exists kwb_anno_luce_subscriptions_email_idx
  on public.kwb_anno_luce_subscriptions (email)
  where email is not null;

alter table public.kwb_anno_luce_subscriptions enable row level security;
alter table public.kwb_anno_luce_subscriptions force row level security;

revoke all on table public.kwb_anno_luce_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on table public.kwb_anno_luce_subscriptions to service_role;

-- Confirmation-mail rate limit per address (independent of how many subscriptions exist).
create table if not exists public.kwb_anno_luce_confirm_sends (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  sent_at timestamptz not null default now(),
  constraint kwb_anno_luce_confirm_sends_email_check check (
    email = lower(email)
    and char_length(email) between 3 and 254
    and position('@' in email) > 1
    and email !~ '\s'
  )
);

comment on table public.kwb_anno_luce_confirm_sends is
  'Anno Luce confirmation-email send log for per-address rate limits. Service role only.';

create index if not exists kwb_anno_luce_confirm_sends_email_sent_at_idx
  on public.kwb_anno_luce_confirm_sends (email, sent_at desc);

alter table public.kwb_anno_luce_confirm_sends enable row level security;
alter table public.kwb_anno_luce_confirm_sends force row level security;

revoke all on table public.kwb_anno_luce_confirm_sends from public, anon, authenticated;
grant select, insert, update, delete on table public.kwb_anno_luce_confirm_sends to service_role;
