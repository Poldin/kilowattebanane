-- Remember why an address left the daily price mail, and block future sends
-- after a hard bounce or a spam complaint.

alter table public.subscribers
  add column if not exists suppression_reason text;

alter table public.subscribers
  drop constraint if exists subscribers_suppression_reason_check;

alter table public.subscribers
  add constraint subscribers_suppression_reason_check
  check (
    suppression_reason is null
    or suppression_reason in ('unsubscribe', 'bounce', 'complaint')
  );

update public.subscribers
  set suppression_reason = 'unsubscribe'
  where unsubscribed_at is not null
    and suppression_reason is null;

comment on column public.subscribers.suppression_reason is
  'Why this address left the daily mail: unsubscribe, bounce, or complaint. Bounce and complaint are permanent.';

create table if not exists public.email_suppressions (
  email text primary key,
  reason text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint email_suppressions_email_check check (
    email = lower(email)
    and char_length(email) between 3 and 254
    and position('@' in email) > 1
    and email !~ '[[:space:]]'
  ),
  constraint email_suppressions_reason_check check (reason in ('bounce', 'complaint'))
);

comment on table public.email_suppressions is
  'Addresses that must never be mailed again after a hard bounce or a spam complaint.';

create table if not exists public.resend_webhook_events (
  svix_id text primary key,
  event_type text not null,
  email text,
  created_at timestamptz not null default now()
);

alter table public.email_suppressions enable row level security;
alter table public.email_suppressions force row level security;
alter table public.resend_webhook_events enable row level security;
alter table public.resend_webhook_events force row level security;

revoke all on table public.email_suppressions from public, anon, authenticated;
revoke all on table public.resend_webhook_events from public, anon, authenticated;
grant select, insert, update, delete on table public.email_suppressions to service_role;
grant select, insert, update, delete on table public.resend_webhook_events to service_role;
