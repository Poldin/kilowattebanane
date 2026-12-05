-- Newsletter addresses stay off the mailing list until the signup code is confirmed.
-- Existing rows are treated as already confirmed so the daily mail keeps going out.

alter table public.subscribers
  add column if not exists email_verified_at timestamptz;

update public.subscribers
  set email_verified_at = created_at
  where email_verified_at is null;

alter table public.subscribers
  alter column email_verified_at set default now();

comment on column public.subscribers.email_verified_at is
  'When this address confirmed the daily price mail. Null means not confirmed: do not send.';

create index if not exists subscribers_active_mailing_zone_idx
  on public.subscribers (zone)
  where unsubscribed_at is null
    and email_verified_at is not null;

drop index if exists public.subscribers_active_zone_idx;

create table if not exists public.subscriber_signup_otp (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  otp text not null,
  region text not null,
  contract_type text not null,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  invalidated_at timestamptz,
  constraint subscriber_signup_otp_email_check check (
    email = lower(email)
    and char_length(email) between 3 and 254
    and position('@' in email) > 1
    and email !~ '\s'
  ),
  constraint subscriber_signup_otp_otp_hash_check check (otp ~ '^[0-9a-f]{64}$'),
  constraint subscriber_signup_otp_attempts_check check (attempts >= 0),
  constraint subscriber_signup_otp_region_check check (
    region = any (array[
      'Abruzzo','Basilicata','Calabria','Campania','Emilia-Romagna',
      'Friuli-Venezia Giulia','Lazio','Liguria','Lombardia','Marche',
      'Molise','Piemonte','Puglia','Sardegna','Sicilia','Toscana',
      'Trentino-Alto Adige','Umbria','Valle d''Aosta','Veneto'
    ]::text[])
  ),
  constraint subscriber_signup_otp_contract_type_check check (
    contract_type = any (array['fasce','bioraria','monoraria','dinamica']::text[])
  )
);

create index if not exists subscriber_signup_otp_email_created_at_idx
  on public.subscriber_signup_otp (email, created_at desc);

create index if not exists subscriber_signup_otp_email_active_idx
  on public.subscriber_signup_otp (email, created_at desc)
  where invalidated_at is null;

alter table public.subscriber_signup_otp enable row level security;
alter table public.subscriber_signup_otp force row level security;

revoke all on table public.subscriber_signup_otp from public, anon, authenticated;
grant select, insert, update, delete on table public.subscriber_signup_otp to service_role;
