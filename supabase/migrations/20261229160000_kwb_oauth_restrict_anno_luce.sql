-- Additive protection for Anno Luce tables once OAuth access tokens exist.
-- Those tokens use the authenticated role. The app keeps using the service role
-- and filters by user_id. Do not apply this from application deploys automatically.

revoke all on table public.kwb_anno_luce_accounts from public, anon, authenticated;
revoke all on table public.kwb_anno_luce_link_codes from public, anon, authenticated;
revoke all on table public.kwb_anno_luce_forecasts from public, anon, authenticated;
revoke all on table public.kwb_anno_luce_forecast_snapshots from public, anon, authenticated;
revoke all on table public.kwb_anno_luce_forecast_versions from public, anon, authenticated;
revoke all on table public.kwb_anno_luce_snapshots from public, anon, authenticated;
revoke all on table public.kwb_anno_luce_subscriptions from public, anon, authenticated;
revoke all on table public.kwb_anno_luce_confirm_sends from public, anon, authenticated;

-- Restrictive policies deny the Data API even if a later grant is added.
-- Service role bypasses RLS.

create policy kwb_anno_luce_accounts_no_client
  on public.kwb_anno_luce_accounts
  as restrictive
  for all
  to authenticated, anon
  using (false)
  with check (false);

create policy kwb_anno_luce_link_codes_no_client
  on public.kwb_anno_luce_link_codes
  as restrictive
  for all
  to authenticated, anon
  using (false)
  with check (false);

create policy kwb_anno_luce_forecasts_no_client
  on public.kwb_anno_luce_forecasts
  as restrictive
  for all
  to authenticated, anon
  using (false)
  with check (false);

create policy kwb_anno_luce_forecast_snapshots_no_client
  on public.kwb_anno_luce_forecast_snapshots
  as restrictive
  for all
  to authenticated, anon
  using (false)
  with check (false);

create policy kwb_anno_luce_forecast_versions_no_client
  on public.kwb_anno_luce_forecast_versions
  as restrictive
  for all
  to authenticated, anon
  using (false)
  with check (false);

create policy kwb_anno_luce_snapshots_no_client
  on public.kwb_anno_luce_snapshots
  as restrictive
  for all
  to authenticated, anon
  using (false)
  with check (false);

create policy kwb_anno_luce_subscriptions_no_client
  on public.kwb_anno_luce_subscriptions
  as restrictive
  for all
  to authenticated, anon
  using (false)
  with check (false);

create policy kwb_anno_luce_confirm_sends_no_client
  on public.kwb_anno_luce_confirm_sends
  as restrictive
  for all
  to authenticated, anon
  using (false)
  with check (false);
