-- Widen the "Prezzi di domani" enqueue window so late day-ahead prices still
-- trigger the digest. Price pull already runs until 21:30 Europe/Rome; the
-- digest used to stop at 17:30, so Nord arriving at 19:00-21:00 never mailed.
--
-- Design: keep enqueue on its own pg_cron job (enqueue-daily-digest, */15).
-- Do not fire the digest from the price-pull HTTP handler: pg_net calls are
-- fire-and-forget, and digest_runs already makes /api/mail/digest idempotent
-- (sent / in-progress sending). The next enqueue tick after prices land is
-- enough, and a failed digest HTTP call is retried inside this same window.
--
-- Safe / additive: CREATE OR REPLACE of the existing function only. Cron
-- schedule, completeness rules, and digest_runs guards stay unchanged.

create or replace function internal.try_enqueue_digest()
returns void
language plpgsql
security definer
set search_path to 'public', 'net', 'vault', 'internal', 'pg_temp'
as $function$
declare
  rome_now timestamp;
  rome_time time;
  target_tomorrow date;
  zones_needed integer;
  zones_ready_tomorrow integer;
  tomorrow_status text;
  tomorrow_started timestamptz;
begin
  rome_now := timezone('Europe/Rome', now());
  rome_time := rome_now::time;

  -- Every 15 minutes from 14:20 to 21:30 Europe/Rome (same end as price pull).
  if rome_time < time '14:20' or rome_time > time '21:30' then
    return;
  end if;

  target_tomorrow := rome_now::date + 1;

  select dr.status, dr.started_at
    into tomorrow_status, tomorrow_started
  from public.digest_runs dr
  where dr.delivery_date = target_tomorrow;

  if tomorrow_status = 'sent' then
    return;
  end if;
  if tomorrow_status = 'sending' and tomorrow_started > now() - interval '10 minutes' then
    return;
  end if;

  select count(distinct s.zone) into zones_needed
  from public.subscribers s
  where s.unsubscribed_at is null;

  if coalesce(zones_needed, 0) = 0 then
    return;
  end if;

  select count(*) into zones_ready_tomorrow
  from (
    select p.zone
    from public.day_ahead_prices p
    inner join (
      select distinct s.zone
      from public.subscribers s
      where s.unsubscribed_at is null
    ) needed on needed.zone = p.zone
    where p.delivery_date = target_tomorrow
    group by p.zone
    having count(*) >= 92
  ) complete_zones;

  if coalesce(zones_ready_tomorrow, 0) <> zones_needed then
    return;
  end if;

  perform internal.cron_app_get('enqueue_digest', '/api/mail/digest', 120000);
end;
$function$;

revoke all on function internal.try_enqueue_digest() from public;
grant execute on function internal.try_enqueue_digest() to postgres;

comment on function internal.try_enqueue_digest() is
  'Enqueue /api/mail/digest from 14:20 to 21:30 Europe/Rome once every active subscriber zone has tomorrow''s day-ahead prices (>= 92 slots). Idempotent via digest_runs.';
