-- Anonymous Anno Luce 12-month forecast snapshots.
-- No PII: no name, email, POD, or street address. Fetch is server-side by exact id.

create table if not exists public.kwb_anno_luce_snapshots (
  id text primary key,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  payload jsonb not null,
  constraint kwb_anno_luce_snapshots_id_check check (
    id ~ '^[A-Za-z0-9_-]{16,32}$'
  ),
  constraint kwb_anno_luce_snapshots_payload_object check (jsonb_typeof(payload) = 'object')
);

comment on table public.kwb_anno_luce_snapshots is
  'Anonymous Anno Luce forecast snapshots. Unguessable URL id, 30-day expiry. No personal data.';

create index if not exists kwb_anno_luce_snapshots_expires_at_idx
  on public.kwb_anno_luce_snapshots (expires_at);

alter table public.kwb_anno_luce_snapshots enable row level security;
alter table public.kwb_anno_luce_snapshots force row level security;

revoke all on table public.kwb_anno_luce_snapshots from public, anon, authenticated;
grant select, insert, update, delete on table public.kwb_anno_luce_snapshots to service_role;
