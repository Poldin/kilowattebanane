-- Fast daily MCP usage snapshot for the evening KPI mail.
-- The live view kwb_private.kwb_mcp_usage_daily stays in place; this table stores
-- the same columns so rpc/kwb_mcp_usage_day can answer in milliseconds.

-- Session classification used IS NOT DISTINCT FROM, which forced nested loops
-- (~38M discarded pairs). Hash joins on a null-safe sid keep the same result.
create or replace view kwb_private.kwb_mcp_calls_classified
with (security_invoker = true) as
with sess as (
  select
    coalesce(c_1.sid, ''::text) as sid,
    string_agg(distinct c_1.client, ' | '::text) as session_clients,
    string_agg(distinct c_1.ua, ' | '::text) as session_uas,
    string_agg(distinct c_1.tool, ' | '::text) filter (where c_1.tool is not null) as session_tools,
    string_agg(distinct c_1.method, ' | '::text) as session_methods,
    bool_or(c_1.client is not null and btrim(c_1.client) <> ''::text) as has_client,
    bool_or(c_1.ua is not null and btrim(c_1.ua) <> ''::text) as has_ua
  from public.kwb_mcp_calls c_1
  group by coalesce(c_1.sid, ''::text)
), ident as (
  select
    s.sid,
    s.session_clients,
    s.session_uas,
    s.session_tools,
    s.session_methods,
    s.has_client,
    s.has_ua,
    (coalesce(s.session_clients, ''::text) || ' | '::text) || coalesce(s.session_uas, ''::text) as identity_text,
    coalesce(s.session_clients, s.session_uas, '(nessun nome/UA)'::text) as client_label
  from sess s
), matched as (
  select
    i_1.sid,
    r.category,
    r.pattern,
    r.priority,
    row_number() over (
      partition by i_1.sid
      order by r.priority, case when r.category = 'bot'::text then 0 else 1 end, r.id
    ) as rn
  from ident i_1
  join kwb_private.kwb_mcp_client_rules r
    on r.enabled
   and (
     (r.match_on = 'identity'::text and i_1.identity_text ~* r.pattern)
     or (r.match_on = 'client'::text and coalesce(i_1.session_clients, ''::text) ~* r.pattern)
     or (r.match_on = 'ua'::text and coalesce(i_1.session_uas, ''::text) ~* r.pattern)
     or (r.match_on = 'tool'::text and ((coalesce(i_1.session_tools, ''::text) || ' | '::text) || coalesce(i_1.session_methods, ''::text)) ~* r.pattern)
   )
)
select
  c.id,
  c.ts,
  (c.ts at time zone 'Europe/Rome'::text)::date as day,
  c.method,
  c.tool,
  c.ok,
  c.err,
  c.ms,
  c.client,
  c.ua,
  c.country,
  c.sid,
  i.session_clients,
  i.session_uas,
  i.client_label,
  case
    when c.is_internal_test then 'internal'::text
    when m.category is not null then m.category
    when not i.has_client and not i.has_ua then 'bot'::text
    else 'review'::text
  end as category,
  coalesce(
    case when c.is_internal_test then 'is_internal_test'::text else null::text end,
    m.pattern,
    case when not i.has_client and not i.has_ua then '(nessun nome e nessun UA)'::text else null::text end
  ) as matched_rule,
  c.err_msg,
  c.is_internal_test
from public.kwb_mcp_calls c
join ident i on i.sid = coalesce(c.sid, ''::text)
left join matched m on m.sid = i.sid and m.rn = 1;

comment on view kwb_private.kwb_mcp_calls_classified is
  'MCP calls classified by session identity. Joins use a null-safe sid so Postgres can hash-join.';

create index if not exists kwb_mcp_calls_sid_idx on public.kwb_mcp_calls (sid);

create table if not exists kwb_private.kwb_mcp_usage_daily_agg (
  day date primary key,
  requests bigint not null default 0,
  distinct_clients bigint not null default 0,
  sessions bigint not null default 0,
  clients_bot bigint not null default 0,
  clients_assistant bigint not null default 0,
  clients_review bigint not null default 0,
  tool_calls bigint not null default 0,
  tool_calls_bot bigint not null default 0,
  tool_calls_assistant bigint not null default 0,
  tool_calls_review bigint not null default 0,
  tools_assistant jsonb,
  tools_review jsonb,
  new_offer_alert_signups bigint not null default 0,
  new_feedback bigint not null default 0,
  new_subscribers bigint not null default 0,
  new_cer_signup_requests bigint not null default 0,
  requests_internal bigint not null default 0,
  tool_calls_internal bigint not null default 0,
  refreshed_at timestamptz not null default now()
);

comment on table kwb_private.kwb_mcp_usage_daily_agg is
  'Snapshot giornaliero dell''uso MCP, stesse colonne di kwb_mcp_usage_daily. Aggiornato da kwb_mcp_usage_daily_refresh.';

alter table kwb_private.kwb_mcp_usage_daily_agg enable row level security;

grant select on kwb_private.kwb_mcp_usage_daily_agg to service_role;

create or replace function kwb_private.kwb_mcp_usage_daily_refresh(
  p_from date default ((now() at time zone 'Europe/Rome')::date - 1),
  p_to date default (now() at time zone 'Europe/Rome')::date
) returns integer
language plpgsql
security definer
set search_path to 'kwb_private', 'public', 'pg_temp'
as $$
declare
  v_from date := coalesce(p_from, ((now() at time zone 'Europe/Rome')::date - 1));
  v_to date := coalesce(p_to, (now() at time zone 'Europe/Rome')::date);
  v_min_raw date;
  n integer;
begin
  if v_from > v_to then
    raise exception 'kwb_mcp_usage_daily_refresh: p_from % is after p_to %', v_from, v_to;
  end if;

  -- Do not rebuild days whose raw calls have already been purged: keep the last snapshot.
  select min((ts at time zone 'Europe/Rome')::date) into v_min_raw from public.kwb_mcp_calls;
  if v_min_raw is not null and v_from < v_min_raw then
    v_from := v_min_raw;
  end if;
  if v_min_raw is null or v_from > v_to then
    return 0;
  end if;

  insert into kwb_private.kwb_mcp_usage_daily_agg as t (
    day, requests, distinct_clients, sessions, clients_bot, clients_assistant, clients_review,
    tool_calls, tool_calls_bot, tool_calls_assistant, tool_calls_review,
    tools_assistant, tools_review, new_offer_alert_signups, new_feedback,
    new_subscribers, new_cer_signup_requests, requests_internal, tool_calls_internal, refreshed_at
  )
  select
    u.day, u.requests, u.distinct_clients, u.sessions, u.clients_bot, u.clients_assistant, u.clients_review,
    u.tool_calls, u.tool_calls_bot, u.tool_calls_assistant, u.tool_calls_review,
    u.tools_assistant, u.tools_review, u.new_offer_alert_signups, u.new_feedback,
    u.new_subscribers, u.new_cer_signup_requests, u.requests_internal, u.tool_calls_internal, now()
  from kwb_private.kwb_mcp_usage_daily u
  where u.day between v_from and v_to
  on conflict (day) do update set
    requests = excluded.requests,
    distinct_clients = excluded.distinct_clients,
    sessions = excluded.sessions,
    clients_bot = excluded.clients_bot,
    clients_assistant = excluded.clients_assistant,
    clients_review = excluded.clients_review,
    tool_calls = excluded.tool_calls,
    tool_calls_bot = excluded.tool_calls_bot,
    tool_calls_assistant = excluded.tool_calls_assistant,
    tool_calls_review = excluded.tool_calls_review,
    tools_assistant = excluded.tools_assistant,
    tools_review = excluded.tools_review,
    new_offer_alert_signups = excluded.new_offer_alert_signups,
    new_feedback = excluded.new_feedback,
    new_subscribers = excluded.new_subscribers,
    new_cer_signup_requests = excluded.new_cer_signup_requests,
    requests_internal = excluded.requests_internal,
    tool_calls_internal = excluded.tool_calls_internal,
    refreshed_at = excluded.refreshed_at;

  get diagnostics n = row_count;
  return n;
end;
$$;

comment on function kwb_private.kwb_mcp_usage_daily_refresh(date, date) is
  'Upsert kwb_mcp_usage_daily_agg from the live daily view for [p_from, p_to]. Default: yesterday and today (Europe/Rome).';

revoke all on function kwb_private.kwb_mcp_usage_daily_refresh(date, date) from public;
grant execute on function kwb_private.kwb_mcp_usage_daily_refresh(date, date) to postgres;

-- Nightly rebuild of the retained raw window, so rule changes apply to stored days.
create or replace function kwb_private.kwb_mcp_usage_daily_refresh_retained()
returns integer
language sql
security definer
set search_path to 'kwb_private', 'public', 'pg_temp'
as $$
  select kwb_private.kwb_mcp_usage_daily_refresh(
    (now() at time zone 'Europe/Rome')::date - 90,
    (now() at time zone 'Europe/Rome')::date
  );
$$;

revoke all on function kwb_private.kwb_mcp_usage_daily_refresh_retained() from public;
grant execute on function kwb_private.kwb_mcp_usage_daily_refresh_retained() to postgres;

create or replace function public.kwb_mcp_usage_day(p_day date)
returns jsonb
language plpgsql
security definer
set search_path to 'kwb_private', 'public', 'pg_temp'
as $$
declare
  rec kwb_private.kwb_mcp_usage_daily_agg%rowtype;
begin
  select * into rec
  from kwb_private.kwb_mcp_usage_daily_agg
  where day = p_day;

  -- Read the snapshot. Refresh only on a miss so the RPC stays in milliseconds
  -- even if classification of the live view grows past the API timeout.
  if not found then
    perform kwb_private.kwb_mcp_usage_daily_refresh(p_day, p_day);
    select * into rec
    from kwb_private.kwb_mcp_usage_daily_agg
    where day = p_day;
  end if;

  if not found then
    return null;
  end if;

  return to_jsonb(rec) - 'refreshed_at';
end;
$$;

comment on function public.kwb_mcp_usage_day(date) is
  'Daily MCP usage for one Europe/Rome day, read from kwb_private.kwb_mcp_usage_daily_agg. service_role only.';

revoke all on function public.kwb_mcp_usage_day(date) from public;
revoke all on function public.kwb_mcp_usage_day(date) from anon, authenticated;
grant execute on function public.kwb_mcp_usage_day(date) to service_role;

-- Backfill every day still covered by the live view.
select kwb_private.kwb_mcp_usage_daily_refresh(
  (select min(day) from kwb_private.kwb_mcp_usage_daily),
  (now() at time zone 'Europe/Rome')::date
);

do $$
begin
  perform cron.unschedule('refresh-mcp-usage-daily');
exception
  when others then
    null;
end $$;

do $$
begin
  perform cron.unschedule('refresh-mcp-usage-daily-retained');
exception
  when others then
    null;
end $$;

select cron.schedule(
  'refresh-mcp-usage-daily',
  '*/10 * * * *',
  $$select kwb_private.kwb_mcp_usage_daily_refresh()$$
);

select cron.schedule(
  'refresh-mcp-usage-daily-retained',
  '20 3 * * *',
  $$select kwb_private.kwb_mcp_usage_daily_refresh_retained()$$
);
