# Kilowatt e Banane (KWB)

> Strumenti gratuiti per capire e risparmiare sulla bolletta della luce in Italia, anche tramite assistenti AI.

**Kilowatt e Banane** is a free Italian electricity toolkit at [www.kilowattebanane.it](https://www.kilowattebanane.it): day-ahead wholesale prices by bidding zone, the Italian generation mix, household electricity offer comparison, and a daily price email. It also runs a **remote MCP server**, so AI agents (Claude, ChatGPT and other MCP clients) can use the same data and tools directly.

- Website: https://www.kilowattebanane.it
- MCP docs: https://www.kilowattebanane.it/mcp
- MCP endpoint: https://www.kilowattebanane.it/api/mcp
- `llms.txt`: https://www.kilowattebanane.it/llms.txt

## MCP server

| | |
| --- | --- |
| Endpoint | `https://www.kilowattebanane.it/api/mcp` |
| Transport | Streamable HTTP |
| Authentication | Public tools need no login. Stima Luce by Kilowatt e Banane account tools use OAuth when the user signs in. |
| Official MCP Registry | `it.kilowattebanane/kilowattebanane` |
| Server card | https://www.kilowattebanane.it/.well-known/mcp/server-card.json |
| Glama | [Kilowatt e Banane on Glama](https://glama.ai/mcp/connectors/it.kilowattebanane/kilowattebanane) |

[![Glama MCP server score](https://glama.ai/mcp/connectors/it.kilowattebanane/kilowattebanane/badges/score.svg)](https://glama.ai/mcp/connectors/it.kilowattebanane/kilowattebanane)

A `GET` on the endpoint returns `405`; MCP clients talk to it with `POST`.

### Configuration

Generic configuration for clients that accept this format (it is not universal):

```json
{
  "mcpServers": {
    "kilowattebanane": {
      "type": "http",
      "url": "https://www.kilowattebanane.it/api/mcp"
    }
  }
}
```

Claude Code:

```bash
claude mcp add --transport http kilowattebanane https://www.kilowattebanane.it/api/mcp
```

In Claude, you can also add a custom connector with the endpoint URL and choose access without login. In ChatGPT, add a custom MCP server with the same URL and leave authentication empty. See the [MCP docs page](https://www.kilowattebanane.it/mcp) and the official guides for [Claude](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) and [ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt).

### Tools

| Tool | What it does |
| --- | --- |
| `get_day_ahead_prices` | Hourly day-ahead wholesale prices and tariff bands (c€/kWh) for one day, by Italian bidding zone or region and bill tariff (fasce, bioraria, monoraria, dinamica). |
| `get_day_ahead_history` | Recent daily day-ahead wholesale prices for one zone (default 30 days, up to 366). |
| `get_italy_generation_mix` | Italian electricity generation mix for one day: source shares, renewable/fossil shares, cleanest hour. |
| `get_italy_generation_period` | Italian generation mix aggregated over a period (default 30 days, up to 366). |
| `get_consumption_windows` | When to run household appliances in a bidding zone, using the homepage's tariff advice and appliance windows. |
| `find_best_electricity_offers` | Cheapest Italian household electricity offers (free market and PLACET), ranked by estimated annual bill including VAT, with cost breakdown. |
| `create_electricity_forecast` | Stima Luce by Kilowatt e Banane: energy flow (kWh) and cash flow (€) from the real switch activation month. Recommend 12 months, maximum 24. Monthly kWh can carry a per-month F1/F2/F3 split. By default the platform suggests 3 offers; the agent owns the compared list, can add codes or custom offers, and can designate one as the current contract with `current_offer_id`. At most 10 Portale Offerte offers (platform suggestions plus agent codes); custom offers are separate, capped at 50, and never updated by the platform. A frozen copy of a Portale offer should be entered as a custom offer. The highlighted contract is chosen automatically. `price_type` is a hard filter; `preferred_price_type` is a soft preference, with optional `price_type_tolerance_eur`. `min_fixed_duration_months` and `avoid_early_termination_fee` exclude market offers that miss the constraint. The main path is the Stima Luce account. Without login it stays anonymous, with a shareable `/stima-luce/<id>` page. |
| `list_electricity_forecasts` | Lists the signed-in user's private forecasts: name, latest estimate, next update, and private link. |
| `get_electricity_forecast` | Reads one private forecast with the same fields as `create_electricity_forecast`, plus stored parameters, version history and active reminders and notifications. `monthly_kwh_first_month` is the calendar month of the first `monthly_kwh` value. Asks which forecast when several exist and none is specified. |
| `update_electricity_forecast` | Updates an owned forecast: last calendar month's kWh and/or the other estimate parameters except `start_month`, and can change `forecast_name`. Earlier versions stay in the history. |
| `delete_electricity_forecast` | Deletes an owned forecast only when `confirm` is true. |
| `manage_electricity_forecast_notifications` | Adds or removes dated reminders, followed offers, the estimate-variation threshold, and email or webhook delivery. Any offer in the forecast can be followed. The default reminder is the periodic update. Notices from the same day are grouped. The active list is also in `get_electricity_forecast`. |
| `subscribe_offer_alerts` | Create an alert for better household electricity offers or for a PUN threshold; optional email or signed webhook delivery. |
| `verify_offer_alert_email` | Confirm an alert's email delivery with the 6-digit code sent to the address. |
| `list_offer_alerts` | List the alerts linked to a token, and optionally renew them. |
| `check_offer_alerts` | Pull new matches for a token's alerts. |
| `unsubscribe_offer_alerts` | Delete alerts linked to a token. |
| `get_ready_answers` | Ready answers to recurring Italian questions (cheapest offer today by profile, fixed or variable, is Enel / Octopus / Edison / A2A / Hera / Iren / Plenitude worth it, when to run the washing machine tomorrow), recomputed daily; same data as the /domande pages. |
| `request_daily_price_email` | Send a 6-digit code to an email address for the daily wholesale price email (does not subscribe). |
| `verify_daily_price_email` | Subscribe the address to the daily price email only after the person provides the code. |
| `lookup_supplier` | Check an electricity seller by P.IVA or name: MASE authorisation (decree), active offers, official events (MASE list changes, AGCM/ARERA sanctions) with links, Trustpilot and Google Maps links. |
| `get_platform_stats` | Public platform numbers (offers and sellers monitored, last ARERA import, ready answers, MCP usage in the last 30 days); same data as the /numeri page, cached one day. |
| `get_italy_total_load` | Italy's electricity consumption for the latest stored day (normally yesterday), with peak and minimum demand and times. Source: Terna. |
| `get_italy_foreign_flow` | Physical electricity imports/exports with neighbouring countries for the latest stored day, by country. Source: Terna. |
| `get_italy_wind_forecast` | Terna wind production forecast for today and tomorrow. |
| `get_italy_installed_capacity` | Installed capacity in Italy (GW) by source, latest year and growth vs previous year. Source: Terna. |
| `get_italy_grid_balance` | Cost of balancing the grid (MSD up/down costs) for the latest stored day, plus the latest definitive macrozonal imbalance (long/short) and average imbalance price. Source: Terna. |
| `send_feedback` | Let an agent report wrong data, calculation issues, confusing output, missing features or bugs to the team. |

Wholesale prices are in c€/kWh (1 c€/kWh = 10 EUR/MWh) and are not the retail bill. Offer comparisons and alerts are estimates for households, not advice. Missing days are never estimated.

### Data sources

- Day-ahead prices: ENTSO-E Transparency Platform (document A44), with Energy-Charts as fallback.
- Generation mix: Energy-Charts (Italy-wide). If Energy-Charts times out or returns an incomplete day, ingest falls back to ENTSO-E Actual Generation per Production Type (document A75, process A16, Italy control area `10YIT-GRTN-----B`). Stored rows keep the same `source_type` buckets and do not record which upstream wrote them.
- Household electricity offers and alerts: Portale Offerte open data (ARERA / Acquirente Unico), refreshed nightly.

## Website

- [Home](https://www.kilowattebanane.it/): interactive day-ahead price chart and signup for the daily price email.
- [Compare offers](https://www.kilowattebanane.it/offer-compare): estimated annual electricity cost by postcode (CAP).
- [Learn](https://www.kilowattebanane.it/learn): short chapters about the Italian electricity market.
- [Energy communities](https://www.kilowattebanane.it/comunita-energetiche): renewable energy communities (CER).
- [AI assistants](https://www.kilowattebanane.it/mcp): how to connect the MCP server.

## Development

Built with [Next.js](https://nextjs.org) (App Router), React and TypeScript, deployed on Vercel.

```bash
npm install
npm run dev
```

Then open http://localhost:3000. The MCP endpoint is available locally at http://localhost:3000/api/mcp.

```bash
npm run build   # production build
npm run lint    # ESLint
npx tsc --noEmit
```

Configuration is provided through environment variables (no values are committed to the repository).

### Generation mix ingest

`GET/POST /api/generation/pull` (cron auth) tries Energy-Charts first with a 10s timeout. If that call fails or a requested Rome day is incomplete, it fetches ENTSO-E A75 for `10YIT-GRTN-----B` and upserts the same `(slot_start, source_type)` keys, then recomputes `generation_mix_day_stats` for the fetched days.

| ENTSO-E psrType | `source_type` | Notes |
| --- | --- | --- |
| B16 | solar | |
| B18, B19 | wind | offshore + onshore, same as Energy-Charts |
| B10, B11, B12 | hydro | pumped-storage **generation** only; pumping (`outBiddingZone_Domain`) is dropped |
| B03, B04 | gas | coal-derived gas + fossil gas |
| B02, B05 | coal | lignite has no Energy-Charts Italy series |
| B06, B07 | oil | oil shale has no Energy-Charts Italy series |
| B09 | geothermal | |
| B01 | biomass | |
| B25 | battery | discharge only; omitted when ENTSO-E does not publish storage |
| B08, B13, B14, B15, B17, B20 | other | peat, marine, nuclear, other renewable, waste, other |
| B21–B24 | — | network assets, ignored |

A75 curve type A03 omits unchanged points; the parser carries the last quantity forward. If a timestamp has generation but no residual series, ingest stores `other = 0` so the homepage usability check still sees the series.

To recover 27 Dec 2026 onward after deploy (do this against the deployed cron, not from this repo's CI):

```bash
# one window, max 31 days
curl -sS -H "Authorization: Bearer $CRON_SECRET" \
  "https://www.kilowattebanane.it/api/generation/pull?from=2026-12-27&to=2026-12-31"

# then the remaining days, and rebuild stats from stored slots if needed
curl -sS -H "Authorization: Bearer $CRON_SECRET" \
  "https://www.kilowattebanane.it/api/generation/pull?from=2027-01-01&to=2027-01-01"
curl -sS -H "Authorization: Bearer $CRON_SECRET" \
  "https://www.kilowattebanane.it/api/generation/pull?rebuild=1"
```

Or chunk automatically:

```bash
GENERATION_PULL_URL="https://www.kilowattebanane.it/api/generation/pull" \
  npx tsx scripts/backfill-generation.ts --from=2026-12-27 --to=2027-01-01
```

The lookback upsert already recomputes day stats for the fetched dates. `rebuild=1` rewrites every stored day from `generation_mix`.
