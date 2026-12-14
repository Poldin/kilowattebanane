/**
 * Scripted JSON-RPC against a local /api/mcp.
 * Usage: node scripts/mcp-e2e.mjs http://127.0.0.1:3456
 * Optional: MCP_E2E_HEADERS='{"x-vercel-protection-bypass":"..."}' for a protected preview.
 *
 * Signup writes run only when SUBSCRIBE_OTP_SINK=memory is set on the server
 * (development only) and this process can see /tmp/kwb-subscribe-otp-sink.jsonl.
 * The code is never printed.
 */
import { readFileSync } from "node:fs";

const base = (process.argv[2] ?? "http://127.0.0.1:3456").replace(/\/$/, "");
const url = `${base}/api/mcp`;
const sinkPath = "/tmp/kwb-subscribe-otp-sink.jsonl";

const extra = process.env.MCP_E2E_HEADERS ? JSON.parse(process.env.MCP_E2E_HEADERS) : {};

const headers = {
  "content-type": "application/json",
  accept: "application/json, text/event-stream",
  "mcp-protocol-version": "2026-07-28",
  ...extra,
};

function meta(method) {
  return {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientInfo": { name: "kwb-e2e", version: "0.0.0" },
    "io.modelcontextprotocol/clientCapabilities": {},
  };
}

let nextId = 1;

async function rpc(method, params, extraHeaders = {}) {
  const id = nextId++;
  const name = method === "tools/call" ? params?.name : undefined;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      ...headers,
      "mcp-method": method,
      ...(name ? { "mcp-name": name } : {}),
      ...extraHeaders,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const text = await response.text();
  const type = response.headers.get("content-type") ?? "";
  let body;
  if (type.includes("text/event-stream")) {
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);
    body = JSON.parse(data.at(-1) ?? "null");
  } else {
    body = text ? JSON.parse(text) : null;
  }
  return { status: response.status, body, text };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function toolPayload(rpcResult) {
  const result = rpcResult.body?.result;
  assert(result, `missing result: ${JSON.stringify(rpcResult.body)?.slice(0, 500)}`);
  return result;
}

async function main() {
  const discover = await rpc("server/discover", { _meta: meta() });
  assert(discover.status === 200, `discover status ${discover.status} ${discover.text.slice(0, 400)}`);
  const versions = discover.body?.result?.supportedVersions ?? [];
  assert(
    versions.includes("2026-07-28"),
    `discover missing 2026-07-28: ${JSON.stringify(versions)}`,
  );
  console.log("discover", versions.join(", "));

  const listed = await rpc("tools/list", { _meta: meta() });
  assert(listed.status === 200, `tools/list ${listed.status} ${listed.text.slice(0, 400)}`);
  const tools = listed.body?.result?.tools ?? [];
  const names = tools.map((tool) => tool.name);
  assert(
    names.join(",") ===
      "get_day_ahead_prices,get_day_ahead_history,get_italy_generation_mix,get_italy_generation_period,get_consumption_windows,find_best_electricity_offers,get_offer_details,subscribe_offer_alerts,verify_offer_alert_email,list_offer_alerts,unsubscribe_offer_alerts,check_offer_alerts,lookup_supplier,get_ready_answers,request_daily_price_email,verify_daily_price_email,send_feedback",
    `tool order ${names.join(",")}`,
  );
  const isWrite = (tool) => /^(request_|verify_|send_feedback$)|_offer_alerts$/.test(tool.name);
  const readTools = tools.filter((tool) => !isWrite(tool));
  const writeTools = tools.filter(isWrite);
  assert(readTools.every((tool) => tool.annotations?.readOnlyHint === true), "read tools not read-only");
  assert(writeTools.every((tool) => tool.annotations?.readOnlyHint === false), "signup tools look read-only");
  for (const tool of tools) {
    assert(tool.inputSchema, `${tool.name} missing inputSchema`);
    assert(tool.outputSchema, `${tool.name} missing outputSchema`);
    if (tool.name.startsWith("get_italy")) {
      assert(tool.description?.includes("Energy-Charts"), `${tool.name} description`);
    } else if (tool.name === "find_best_electricity_offers" || tool.name === "subscribe_offer_alerts") {
      assert(tool.description?.includes("Portale Offerte"), `${tool.name} description`);
    } else if (tool.name.endsWith("_offer_alerts") || tool.name === "send_feedback" || tool.name === "get_offer_details" || tool.name === "lookup_supplier" || tool.name === "get_ready_answers") {
      assert(tool.description?.length > 80, `${tool.name} description`);
    } else if (!tool.name.startsWith("verify")) {
      assert(tool.description?.includes("c€/kWh"), `${tool.name} description`);
    }
  }
  console.log("tools", names.join(", "));

  const blocked = await rpc(
    "tools/list",
    { _meta: meta() },
    { origin: "https://evil.example" },
  );
  assert(blocked.status === 403, `evil origin status ${blocked.status}`);
  console.log("origin blocked");

  const invalid = await rpc("tools/call", {
    name: "get_day_ahead_prices",
    arguments: { zone: "not-a-zone" },
    _meta: meta(),
  });
  const invalidResult = toolPayload(invalid);
  assert(invalidResult.isError === true, "bad zone should be isError");
  assert(
    String(invalidResult.content?.[0]?.text ?? "").includes("IT-North"),
    "bad zone error should list a valid zone",
  );
  console.log("invalid zone isError");

  const missing = await rpc("tools/call", {
    name: "get_day_ahead_prices",
    arguments: { tariff: "fasce" },
    _meta: meta(),
  });
  const missingResult = toolPayload(missing);
  assert(missingResult.isError !== true, "missing zone/region should use the default, not fail");
  assert(missingResult.structuredContent?.zone === "IT-North" && missingResult.structuredContent?.region === "Lombardia", "default zone/region");
  assert(
    (missingResult.structuredContent?.notes ?? []).some((note) => /default was used/.test(note) && /region/.test(note)),
    "default zone/region must be declared in notes",
  );
  for (const name of ["get_day_ahead_history", "get_consumption_windows"]) {
    const noArgs = toolPayload(await rpc("tools/call", { name, arguments: {}, _meta: meta() }));
    assert(noArgs.isError !== true, `${name} without zone/region should use the default`);
    assert((noArgs.structuredContent?.notes ?? []).some((note) => /default was used/.test(note)), `${name} must declare the default`);
  }
  const explicit = toolPayload(await rpc("tools/call", { name: "get_day_ahead_prices", arguments: { region: "Sicilia" }, _meta: meta() }));
  assert(!(explicit.structuredContent?.notes ?? []).some((note) => /default was used/.test(note)), "explicit region must not carry the default note");
  console.log("missing filters use the default (IT-North / Lombardia), declared in notes");

  const prompts = await rpc("prompts/list", { _meta: meta() });
  assert(prompts.body?.result?.prompts?.some((p) => p.name === "collega_kwb"), "prompts/list should list collega_kwb");
  const promptGet = await rpc("prompts/get", { name: "collega_kwb", _meta: meta() });
  assert(/Kilowatt e Banane/.test(promptGet.body?.result?.messages?.[0]?.content?.text ?? ""), "prompts/get collega_kwb text");
  const resources = await rpc("resources/list", { _meta: meta() });
  assert(Array.isArray(resources.body?.result?.resources) && resources.body.result.resources.length === 0, "resources/list should be an empty list");
  const templates = await rpc("resources/templates/list", { _meta: meta() });
  assert(Array.isArray(templates.body?.result?.resourceTemplates) && templates.body.result.resourceTemplates.length === 0, "resources/templates/list should be an empty list");
  console.log("prompts and resources listed");

  const prices = await rpc("tools/call", {
    name: "get_day_ahead_prices",
    arguments: { region: "Lombardia", tariff: "fasce" },
    _meta: meta(),
  });
  const priceResult = toolPayload(prices);
  if (priceResult.isError) {
    console.log("prices error", String(priceResult.content?.[0]?.text ?? "").slice(0, 300));
    throw new Error("get_day_ahead_prices failed");
  }
  const price = priceResult.structuredContent;
  assert(price?.unit === "c€/kWh", "unit");
  assert(price?.zone === "IT-North", `zone ${price?.zone}`);
  assert(price?.source, "source");
  assert("as_of" in price, "as_of field");
  if (price.available) {
    assert(typeof price.delivery_date === "string", "delivery_date");
    assert(Array.isArray(price.hours) && price.hours.length > 0, "hours");
    assert(price.bands?.some((band) => band.id === "F1"), "fasce bands");
    assert(price.hours.every((hour) => typeof hour.cent_per_kwh === "number"), "numeric hours");
  } else {
    assert(price.error, "unavailable without an error string");
    assert(price.hours.length === 0, "unavailable invented hours");
  }
  console.log(
    "prices",
    price.available ? `${price.delivery_date} as_of=${price.as_of} hours=${price.hours.length}` : price.error,
  );

  const unknownArg = await rpc("tools/call", {
    name: "get_day_ahead_prices",
    arguments: { region: "Lombardia", delivery_date: "2020-01-01" },
    _meta: meta(),
  });
  const unknownResult = toolPayload(unknownArg);
  assert(unknownResult.isError === true, "unknown delivery_date should be isError");
  assert(
    String(unknownResult.content?.[0]?.text ?? "").includes("delivery_date"),
    "unknown key should be named",
  );
  console.log("unknown delivery_date rejected");

  const mix = await rpc("tools/call", {
    name: "get_italy_generation_mix",
    arguments: {},
    _meta: meta(),
  });
  const mixResult = toolPayload(mix);
  assert(mixResult.isError !== true, `mix ${mixResult.content?.[0]?.text}`);
  const mixBody = mixResult.structuredContent;
  assert(mixBody?.source === "Energy-Charts", "mix source");
  if (mixBody.available) {
    assert(typeof mixBody.as_of === "string", "mix as_of");
    assert(mixBody.day?.renewable_label, "renewable label");
    assert(mixBody.hours.length > 0, "mix hours");
  }
  console.log(
    "mix",
    mixBody.available
      ? `${mixBody.delivery_date} as_of=${mixBody.as_of} ren=${mixBody.day.renewable_label}`
      : mixBody.error,
  );

  const period = await rpc("tools/call", {
    name: "get_italy_generation_period",
    arguments: { days: 28 },
    _meta: meta(),
  });
  const periodResult = toolPayload(period);
  assert(periodResult.isError !== true, `period ${periodResult.content?.[0]?.text}`);
  const periodBody = periodResult.structuredContent;
  if (periodBody.available) {
    assert(periodBody.days_returned > 0 && periodBody.days_returned <= 28, "period length");
    assert(periodBody.renewable_label, "period renewable");
  }
  console.log(
    "period",
    periodBody.available
      ? `${periodBody.from}..${periodBody.to} n=${periodBody.days_returned} ren=${periodBody.renewable_label}`
      : periodBody.error,
  );

  const windows = await rpc("tools/call", {
    name: "get_consumption_windows",
    arguments: { region: "Lombardia", tariff: "dinamica", profile: "washer" },
    _meta: meta(),
  });
  const windowsResult = toolPayload(windows);
  assert(windowsResult.isError !== true, `windows ${windowsResult.content?.[0]?.text}`);
  const advice = windowsResult.structuredContent;
  assert(Array.isArray(advice.profiles) && advice.profiles.length >= 8, "profile catalog");
  if (advice.available) {
    assert(advice.advice_best, "advice");
    assert(advice.profile?.id === "washer", "washer profile");
    assert(advice.profile.loads[0]?.cheapest?.from_local, "cheapest window");
  }
  console.log(
    "windows",
    advice.available ? `${advice.delivery_date} ${advice.advice_best}` : advice.error,
  );

  const history = await rpc("tools/call", {
    name: "get_day_ahead_history",
    arguments: { zone: "IT-North", tariff: "dinamica", days: 7 },
    _meta: meta(),
  });
  const historyResult = toolPayload(history);
  assert(historyResult.isError !== true, `history error ${historyResult.content?.[0]?.text}`);
  const series = historyResult.structuredContent;
  assert(series?.unit === "c€/kWh", "history unit");
  if (series.available) {
    assert(series.points.length > 0 && series.points.length <= 7, `points ${series.points.length}`);
    assert(series.points.every((point) => /^\d{4}-\d{2}-\d{2}$/.test(point.date)), "point dates");
  }
  console.log("history", series.available ? `${series.from}..${series.to} n=${series.days_returned}` : series.error);

  await offersChecks();

  const badEmail = await rpc("tools/call", {
    name: "request_daily_price_email",
    arguments: { email: "not-an-email", region: "Lombardia" },
    _meta: meta(),
  });
  const badEmailResult = toolPayload(badEmail);
  assert(badEmailResult.isError === true, "bad email should be isError");
  console.log("bad email isError");

  const badCode = await rpc("tools/call", {
    name: "verify_daily_price_email",
    arguments: { email: "mcp-e2e-invalid@example.com", code: "12" },
    _meta: meta(),
  });
  const badCodeResult = toolPayload(badCode);
  assert(badCodeResult.isError === true, "short code should be isError");
  assert(badCodeResult.structuredContent?.subscribed !== true, "short code must not subscribe");
  console.log("bad code isError");

  if (process.env.MCP_E2E_SIGNUP !== "1") {
    console.log("signup write skipped (set MCP_E2E_SIGNUP=1 with the dev sink)");
    return;
  }

  const email = `mcp-e2e-${Date.now()}@example.com`;
  const before = sinkLength();
  const requested = await rpc("tools/call", {
    name: "request_daily_price_email",
    arguments: { email, region: "Lombardia", tariff: "monoraria" },
    _meta: meta(),
  });
  const requestedResult = toolPayload(requested);
  assert(requestedResult.isError !== true, `signup request ${requestedResult.content?.[0]?.text}`);
  assert(requestedResult.structuredContent?.subscribed === false, "request must not subscribe");
  assert(requestedResult.structuredContent?.status === "code_sent", JSON.stringify(requestedResult.structuredContent));
  const code = readNewCode(email, before);
  assert(code && /^\d{6}$/.test(code), "sink did not capture a code; refusing to continue");
  console.log("code captured, not subscribed");

  const wrong = await rpc("tools/call", {
    name: "verify_daily_price_email",
    arguments: { email, code: code === "000000" ? "000001" : "000000" },
    _meta: meta(),
  });
  const wrongResult = toolPayload(wrong);
  assert(wrongResult.isError === true, "wrong code should be isError");
  assert(wrongResult.structuredContent?.subscribed !== true, "wrong code subscribed");
  console.log("wrong code rejected");

  const verified = await rpc("tools/call", {
    name: "verify_daily_price_email",
    arguments: { email, code },
    _meta: meta(),
  });
  const verifiedResult = toolPayload(verified);
  assert(verifiedResult.isError !== true, `verify ${verifiedResult.content?.[0]?.text}`);
  assert(verifiedResult.structuredContent?.subscribed === true, "verify did not subscribe");
  assert(verifiedResult.structuredContent?.code_accepted === true, "code not accepted");
  assert(verifiedResult.structuredContent?.tariff === "monoraria", "tariff not applied");
  console.log("verified", verifiedResult.structuredContent.status);
}

async function timed(fn) {
  const start = Date.now();
  const value = await fn();
  return { value, ms: Date.now() - start };
}

async function callOffers(args) {
  return toolPayload(
    await rpc("tools/call", { name: "find_best_electricity_offers", arguments: args, _meta: meta() }),
  );
}

async function offersChecks() {
  const args = { cap: "35121", annual_consumption_kwh: 2700, contracted_power_kw: 3, resident: true };
  const first = await timed(() => callOffers(args));
  const offers = first.value;
  assert(offers.isError !== true, `offers ${offers.content?.[0]?.text?.slice(0, 400)}`);
  const body = offers.structuredContent;
  assert(body?.available === true, `offers not available: ${body?.error}`);
  assert(body.offers.length > 0 && body.offers.length <= 5, `offers length ${body.offers.length}`);
  for (let i = 1; i < body.offers.length; i++) {
    assert(body.offers[i].annual_eur >= body.offers[i - 1].annual_eur, "offers not sorted by annual_eur");
  }
  for (const offer of body.offers) {
    const b = offer.breakdown;
    const sum = b.energy_eur + b.network_eur + b.system_charges_eur + b.taxes_eur - b.discounts_eur;
    assert(Math.abs(sum - offer.annual_eur) <= 0.05, `breakdown ${sum} != ${offer.annual_eur} for ${offer.offer_code}`);
    const d = b.energy_detail;
    assert(d, `energy_detail missing for ${offer.offer_code}`);
    const energySum = d.commodity_eur + d.fixed_fee_eur + d.power_fee_eur + d.dispatching_eur;
    assert(Math.abs(energySum - b.energy_eur) <= 0.02, `energy detail ${energySum} != ${b.energy_eur} for ${offer.offer_code}`);
    const full = b.energy_eur + b.network_eur + b.system_charges_eur + b.excise_eur + b.vat_eur - b.discounts_eur;
    assert(Math.abs(full - offer.annual_eur) <= 0.05, `full breakdown ${full} != ${offer.annual_eur} for ${offer.offer_code}`);
    assert(Math.abs(b.total_eur - offer.annual_eur) <= 0.005, `total_eur ${b.total_eur} != ${offer.annual_eur}`);
    assert(offer.energy_price && Object.keys(offer.energy_price.bands).length > 0, `energy_price missing for ${offer.offer_code}`);
    assert(offer.resident_eligibility !== "non residente", `non-resident offer for a resident: ${offer.name}`);
    assert(!/seconda\s*casa/i.test(offer.name), `second-home offer for a resident: ${offer.name}`);
    assert(/^https:\/\/www\.ilportaleofferte\.it\//.test(offer.links.portale_offerte_compare_url), "portale link");
  }
  assert(body.offers.every((o) => !("savings_vs_best_placet_eur" in o) && !("savings_vs_current_eur" in o)), "savings fields must not exist");
  assert(!("reference" in body) && !("current_offer" in body) && !("spend_estimate" in body), "reference/current_offer/spend_estimate must not exist");
  // field_sources groups fields under combined keys ("market, offer_code, ..., subscribable_until, ...").
  const groupedSource = (sources, field) => {
    for (const [key, value] of Object.entries(sources ?? {})) {
      if (key.split(",").map((k) => k.trim()).includes(field)) return value;
    }
    return undefined;
  };
  const romeToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());
  const dayDiff = (a, b) => Math.round((Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 86400000);
  const checkExpiry = (x, validTo, label) => {
    const end = String(validTo ?? "").slice(0, 10);
    if (!end || end >= "9999-12-31") {
      assert(x.subscribable_until === null && x.days_left === null && x.expiring_soon === false, `${label}: no published end should give nulls`);
      return;
    }
    assert(x.subscribable_until === end, `${label}: subscribable_until ${x.subscribable_until} != valid_to ${end}`);
    assert(x.days_left === dayDiff(end, romeToday), `${label}: days_left ${x.days_left}`);
    assert(x.expiring_soon === (x.days_left >= 0 && x.days_left <= 7), `${label}: expiring_soon ${x.expiring_soon}`);
  };
  for (const offer of body.offers) checkExpiry(offer, offer.valid_to, `offer ${offer.offer_code}`);
  assert(groupedSource(body.field_sources?.["offers[]"], "subscribable_until") === "testo_ufficiale", "subscribable_until provenance");
  for (const offer of body.offers) {
    assert("conditions_duration_months" in offer && typeof offer.conditions_duration_label === "string" && offer.conditions_duration_label.length > 0, `duration fields missing for ${offer.offer_code}`);
    if (offer.duration_months != null) assert(offer.conditions_duration_months === offer.duration_months, `duration mismatch ${offer.offer_code}`);
    else assert(offer.conditions_duration_months === null, `duration should be null ${offer.offer_code}`);
    if (offer.market === "placet") assert(offer.conditions_duration_months === 12, "PLACET duration 12");
  }
  assert(groupedSource(body.field_sources?.["offers[]"], "conditions_duration_months") === "testo_ufficiale", "conditions_duration_months provenance");
  console.log(`duration fields ok: ${body.offers.map((o) => o.conditions_duration_label).join(" | ")}`);
  const details = (await callTool("get_offer_details", { offer_code: body.offers[0].offer_code })).structuredContent;
  assert(details?.available === true && details.subscription_window, "get_offer_details subscription_window missing");
  checkExpiry(details.subscription_window, details.official.offer.valid_to, "get_offer_details");
  assert(details.field_sources?.["subscription_window.subscribable_until"] === "testo_ufficiale", "details subscribable_until provenance");
  assert(details.price_lock && typeof details.price_lock.conditions_duration_label === "string" && details.price_lock.official_meaning, "get_offer_details price_lock missing");
  assert(details.price_lock.conditions_duration_months === body.offers[0].conditions_duration_months, "price_lock differs from search");
  assert(details.field_sources?.["price_lock.conditions_duration_label"] === "interpretazione_kwb", "price_lock label provenance");
  console.log(`expiry fields ok; expiring_soon in top ${body.offers.length}: ${body.offers.filter((o) => o.expiring_soon).length}`);
  // Offer codes with "_", "-" or "." are valid (e.g. PLACET D_PLCINDEX_0918); "_" must not act as an ILIKE wildcard.
  for (const code of ["D_PLCINDEX_0918", "000606ESFFP01XXE-PLACETFCASA----", "026756ESVFL01XXFUTURA_3.0_EE_SML"]) {
    const d = (await callTool("get_offer_details", { offer_code: code })).structuredContent;
    assert(d?.available === true && d.offer_code === code, "get_offer_details should accept and find " + code + ": " + JSON.stringify(d)?.slice(0, 300));
  }
  console.log("get_offer_details accepts codes with _, - and .");
  assert(body.pun_assumption?.eur_per_kwh > 0, "pun assumption missing");
  assert(Array.isArray(body.assumptions) && body.assumptions.length >= 5, "assumptions missing");
  assert(body.as_of?.offers, "as_of.offers missing");
  console.log(
    `offers 35121 first=${first.ms}ms n=${body.total_matched} pun=${body.pun_assumption.eur_per_kwh} (${body.pun_assumption.source})`,
  );
  for (const offer of body.offers) {
    console.log(`  ${offer.rank}. ${offer.annual_eur} € ${offer.market} ${offer.price_type} ${offer.name} | ${offer.seller} | ${offer.offer_code}`);
  }

  const again = await timed(() => callOffers(args));
  assert(again.value.isError !== true, "offers second call");
  assert(
    again.value.structuredContent.offers.map((o) => o.offer_code).join() === body.offers.map((o) => o.offer_code).join(),
    "second call differs",
  );
  console.log(`offers cached call ${again.ms}ms`);

  const site = await fetch(`${base}/api/offerte/search?cap=35121&consumo=2700&potenza=3&residente=1&limit=3`, {
    headers: extra,
  });
  assert(site.ok, `site search ${site.status}`);
  const siteBody = await site.json();
  const siteTop = (siteBody.hits ?? []).slice(0, 3).map((hit) => hit.codOfferta).join();
  const mcpTop = body.offers.slice(0, 3).map((offer) => offer.offer_code).join();
  assert(siteTop === mcpTop, `site top 3 ${siteTop} != mcp top 3 ${mcpTop}`);
  console.log("offers match site search top 3");

  const removedInput = await callOffers({ ...args, current_offer_code: "ZZZZZZZZZZ00000000" });
  assert(removedInput.isError === true, "current_offer_code must be rejected: input removed");
  const removedSpend = await callOffers({ ...args, monthly_spend_eur: 90 });
  assert(removedSpend.isError === true, "monthly_spend_eur must be rejected: input removed");
  const removedHousehold = await callOffers({ ...args, household_profile: { people: 3 } });
  assert(removedHousehold.isError === true, "household_profile must be rejected: input removed");
  assert(!("household_estimate" in body), "household_estimate must not exist");
  assert(body.profile.month_split === "standard" && body.profile.monthly_distribution_pct.length === 12, "default monthly profile");
  assert(body.defaults_used.some((d) => d.field === "monthly_distribution_pct"), "default monthly profile not in defaults_used");

  // monthly_distribution_pct: flat year, a winter-heavy year; invalid inputs are rejected.
  const flat = Array.from({ length: 12 }, () => 100 / 12);
  const flatRes = (await callOffers({ ...args, monthly_distribution_pct: flat })).structuredContent;
  assert(flatRes.available === true && flatRes.profile.month_split === "custom", "custom monthly distribution");
  assert(!flatRes.defaults_used.some((d) => d.field === "monthly_distribution_pct"), "custom monthly listed as default");
  const winter = [18, 16, 12, 6, 3, 2, 2, 2, 3, 6, 14, 16];
  const winterRes = (await callOffers({ ...args, monthly_distribution_pct: winter, limit: 10 })).structuredContent;
  assert(winterRes.available === true, "winter monthly distribution");
  for (const offer of [...flatRes.offers, ...winterRes.offers]) {
    const b = offer.breakdown;
    assert(Math.abs(b.energy_eur + b.network_eur + b.system_charges_eur + b.taxes_eur - b.discounts_eur - offer.annual_eur) <= 0.05, "breakdown with custom months");
  }
  for (const bad of [[8.33, 8.33], Array.from({ length: 12 }, () => 10), [...flat.slice(1), -1], Array.from({ length: 13 }, () => 100 / 13)]) {
    const badRes = await callOffers({ ...args, monthly_distribution_pct: bad });
    assert(badRes.isError === true, `monthly_distribution_pct ${JSON.stringify(bad)} should be rejected`);
  }

  const nonResident = (await callOffers({ ...args, resident: false, limit: 10 })).structuredContent;
  assert(nonResident.available === true, "non-resident unavailable");
  assert(
    nonResident.offers.every((offer) => offer.resident_eligibility !== "residente"),
    "resident-only offer for a non-resident",
  );
  console.log(`non-resident ok, best ${nonResident.offers[0]?.annual_eur} €`);

  // Business (customer_type business): non-domestic low voltage up to 16.5 kW, costs excl. VAT.
  const bizArgs = { cap: "30030", annual_consumption_kwh: 10000, contracted_power_kw: 15, customer_type: "business" };
  const biz = (await callOffers(bizArgs)).structuredContent;
  assert(biz?.available === true, `business unavailable: ${biz?.error}`);
  assert(biz.customer_type === "business" && biz.vat_basis === "excluded" && biz.unit === "EUR/year excl. VAT" && biz.vat_rate_pct === 22, "business VAT basis");
  assert(typeof biz.calculation_notice === "string" && biz.calculation_notice.length > 0, "business calculation_notice");
  assert(biz.alert_suggestion === null && biz.profile.resident === null, "business: no alert suggestion, no residency");
  assert(biz.offers.length > 0, "business offers");
  for (const offer of biz.offers) {
    const b = offer.breakdown;
    assert(Math.abs(b.total_eur - offer.annual_eur_incl_vat) <= 0.005, `business total_eur ${b.total_eur} != incl ${offer.annual_eur_incl_vat}`);
    assert(Math.abs(offer.annual_eur - (offer.annual_eur_incl_vat - b.vat_eur)) <= 0.01, `business excl ${offer.annual_eur} != incl - VAT for ${offer.offer_code}`);
    assert(offer.annual_eur === offer.annual_eur_excl_vat && offer.annual_eur < offer.annual_eur_incl_vat, "business annual_eur is excl. VAT");
    const full = b.energy_eur + b.network_eur + b.system_charges_eur + b.excise_eur + b.vat_eur - b.discounts_eur;
    assert(Math.abs(full - offer.annual_eur_incl_vat) <= 0.05, `business breakdown ${full} != ${offer.annual_eur_incl_vat}`);
    assert(offer.resident_eligibility === null, "business resident_eligibility");
  }
  const bizSite = await fetch(`${base}/api/offerte/search?cap=30030&consumo=10000&potenza=15&cliente=non%20domestico&limit=3`, { headers: extra });
  assert(bizSite.ok, `business site search ${bizSite.status}`);
  const bizSiteHits = ((await bizSite.json()).hits ?? []).slice(0, 3);
  assert(
    bizSiteHits.map((hit) => hit.codOfferta).join() === biz.offers.slice(0, 3).map((offer) => offer.offer_code).join(),
    "business site top 3 differs from MCP top 3",
  );
  bizSiteHits.forEach((hit, i) => {
    assert(Math.abs(Math.round(hit.annualEur * 100) / 100 - biz.offers[i].annual_eur_incl_vat) <= 0.01, `business site ${hit.annualEur} != MCP incl. VAT ${biz.offers[i].annual_eur_incl_vat}`);
  });
  console.log(`business ok (30030, 10,000 kWh, 15 kW): best ${biz.offers[0].annual_eur} € excl. VAT / ${biz.offers[0].annual_eur_incl_vat} € incl. VAT, top 3 = site`);
  const bizResident = (await callOffers({ ...bizArgs, resident: false })).structuredContent;
  assert(
    bizResident.available === true &&
      bizResident.offers.map((o) => `${o.offer_code}:${o.annual_eur}`).join() === biz.offers.map((o) => `${o.offer_code}:${o.annual_eur}`).join(),
    "business: resident must be ignored",
  );
  assert(bizResident.assumptions.some((a) => a.includes("resident è stato ignorato")), "business: resident ignored note");
  const bizTooHigh = await callOffers({ ...bizArgs, contracted_power_kw: 20 });
  assert(bizTooHigh.isError === true && /not covered yet/.test(bizTooHigh.structuredContent?.error ?? ""), "business > 16.5 kW must be rejected");
  // kWh and power are not mandatory for business: defaults (10,000 kWh, 6 kW) are declared in defaults_used and calculation_notice.
  const bizExplicit = (await callOffers({ cap: "30030", annual_consumption_kwh: 10000, contracted_power_kw: 6, customer_type: "business" })).structuredContent;
  assert(!bizExplicit.calculation_notice.includes("Dati non indicati") && bizExplicit.estimate_warning === null, "business with kWh and power: no default notice");
  const bizNone = (await callOffers({ cap: "30030", customer_type: "business" })).structuredContent;
  assert(bizNone.available === true && bizNone.offers.length > 0, "business without kWh and power must work with defaults");
  const noneDefaults = Object.fromEntries(bizNone.defaults_used.map((d) => [d.field, d.value]));
  assert(noneDefaults.annual_consumption_kwh === 10000 && noneDefaults.contracted_power_kw === 6, "business defaults_used: 10,000 kWh and 6 kW");
  assert(bizNone.profile.annual_kwh === 10000 && bizNone.profile.contracted_power_kw === 6, "business default profile");
  assert(bizNone.calculation_notice.includes("Dati non indicati") && bizNone.calculation_notice.includes("10.000 kWh") && bizNone.calculation_notice.includes("6 kW"), "business calculation_notice names the defaults");
  assert(typeof bizNone.estimate_warning === "string" && /small business/.test(bizNone.estimate_warning), "business estimate_warning on default kWh");
  assert(/business/.test(bizNone.next_best_question ?? ""), "business next_best_question asks for kWh and power");
  assert(
    bizNone.offers.map((o) => `${o.offer_code}:${o.annual_eur}`).join() === bizExplicit.offers.map((o) => `${o.offer_code}:${o.annual_eur}`).join(),
    "business defaults must equal the explicit 10,000 kWh / 6 kW result",
  );
  const bizOnlyPower = (await callOffers({ cap: "30030", contracted_power_kw: 15, customer_type: "business" })).structuredContent;
  const onlyPowerFields = bizOnlyPower.defaults_used.map((d) => d.field);
  assert(onlyPowerFields.includes("annual_consumption_kwh") && !onlyPowerFields.includes("contracted_power_kw"), "business with power only: only kWh defaulted");
  assert(/10\.000 kWh/.test(bizOnlyPower.calculation_notice) && !/potenza 6 kW/.test(bizOnlyPower.calculation_notice), "business notice names only the kWh default");
  const bizOnlyKwh = (await callOffers({ cap: "30030", annual_consumption_kwh: 8000, customer_type: "business" })).structuredContent;
  assert(bizOnlyKwh.profile.contracted_power_kw === 6 && bizOnlyKwh.defaults_used.some((d) => d.field === "contracted_power_kw" && d.value === 6), "business with kWh only: power defaults to 6");
  assert(/potenza 6 kW/.test(bizOnlyKwh.calculation_notice), "business notice names the power default");
  console.log("business defaults ok: 10,000 kWh / 6 kW declared in defaults_used and calculation_notice");
  const homeTooHigh = await callOffers({ ...args, contracted_power_kw: 10 });
  assert(homeTooHigh.isError === true, "household > 6 kW must be rejected");
  const bizDetails = await callTool("get_offer_details", {
    offer_code: biz.offers[0].offer_code,
    cap: "30030",
    annual_consumption_kwh: 10000,
    contracted_power_kw: 15,
    customer_type: "business",
  });
  const bizCost = bizDetails.structuredContent?.kwb?.cost;
  assert(bizCost?.vat_basis === "excluded", `business details cost: ${bizDetails.structuredContent?.kwb?.cost_note}`);
  assert(Math.abs(bizCost.annual_eur_incl_vat - biz.offers[0].annual_eur_incl_vat) <= 0.01, "business details != search");
  console.log("business checks ok: VAT excl./incl., > 16.5 kW rejected, resident ignored, details = search");
  // Business offers carry the same expiry and duration fields as household ones (#41), and the corrected fixed energy price (#43).
  for (const offer of biz.offers) {
    assert("subscribable_until" in offer && "days_left" in offer && typeof offer.expiring_soon === "boolean", `business expiry fields ${offer.offer_code}`);
    assert("conditions_duration_months" in offer && typeof offer.conditions_duration_label === "string", `business duration fields ${offer.offer_code}`);
    assert(offer.breakdown.energy_eur > 10000 * 0.02, `business energy cost implausibly low ${offer.offer_code}: ${offer.breakdown.energy_eur}`);
  }
  const bizWin = bizDetails.structuredContent?.subscription_window;
  assert(bizWin && "subscribable_until" in bizWin && typeof bizWin.expiring_soon === "boolean", "business details subscription_window");
  assert(bizDetails.structuredContent?.price_lock && typeof bizDetails.structuredContent.price_lock.conditions_duration_label === "string", "business details price_lock");
  const bizSmall = (await callOffers({ cap: "30030", annual_consumption_kwh: 10000, contracted_power_kw: 6, customer_type: "business" })).structuredContent;
  assert(bizSmall.available === true && bizSmall.offers.length > 0, "business 6 kW");
  assert(bizSmall.offers[0].annual_eur > 2500 && bizSmall.offers[0].annual_eur < 6000, `business 6 kW best ${bizSmall.offers[0].annual_eur} out of the plausible range`);
  console.log(`business 6 kW ok: best ${bizSmall.offers[0].name} ${bizSmall.offers[0].annual_eur} € excl. VAT / ${bizSmall.offers[0].annual_eur_incl_vat} € incl. VAT`);
  console.log("business expiry/duration fields ok (search and details)");

  const fixedGreen = (await callOffers({ ...args, price_type: "fixed", green_only: true })).structuredContent;
  assert(fixedGreen.offers.every((offer) => offer.price_type === "fixed" && offer.green_energy), "fixed/green filter");
  console.log(`fixed+green ok n=${fixedGreen.total_matched}`);

  const byBand = (await callOffers({ cap: "35121", consumption_by_band: { f1: 900, f2: 800, f3: 1000 } }))
    .structuredContent;
  assert(byBand.available === true && byBand.profile.annual_kwh === 2700, "band split total");
  assert(byBand.profile.band_split === "custom", "band split custom");

  const badCap = await callOffers({ cap: "123", annual_consumption_kwh: 2700 });
  assert(badCap.isError === true, "bad CAP should be isError");
  assert((badCap.structuredContent?.offers ?? []).length === 0, "bad CAP estimated offers");

  const noCap = await callOffers({ cap: "00000", annual_consumption_kwh: 2700 });
  assert(noCap.isError === true && noCap.structuredContent?.available === false, "unknown CAP should be isError");

  const noKwh = (await callOffers({ cap: "35121" })).structuredContent;
  assert(noKwh?.available === true, "missing consumption should use the default");
  assert(noKwh.consumption_source === "default_typical" && noKwh.profile.annual_kwh === 2700, "missing consumption default 2700 kWh");
  assert(typeof noKwh.estimate_warning === "string" && noKwh.estimate_warning.length > 0, "default consumption should carry estimate_warning");
  console.log("no kWh: default 2,700 kWh (default_typical)");

  const unknownArg = await callOffers({ ...args, email: "someone@example.com" });
  assert(unknownArg.isError === true, "email must be rejected");
  assert(/subscribe_offer_alerts/.test(unknownArg.structuredContent?.error ?? ""), "email error must say what to use instead");
  const unknownField = await callOffers({ ...args, foo: 1 });
  assert(unknownField.isError === true && /Unknown field "foo"/.test(unknownField.structuredContent?.error ?? ""), "unknown field should be named");
  console.log("offers invalid inputs rejected with a hint");

  // Lenient inputs: limit clamped, CAP normalised, aliases accepted.
  const clamped = await callOffers({ ...args, limit: 20 });
  assert(clamped.isError !== true && clamped.structuredContent.offers.length <= 10, "limit 20 should be clamped to 10, not rejected");
  assert(clamped.structuredContent.input_adjustments.some((a) => /limit 20/.test(a) && /10/.test(a)), "limit clamp must be declared");
  const capPrefix = await callOffers({ ...args, cap: " CAP 35121 " });
  assert(capPrefix.isError !== true && capPrefix.structuredContent.location?.cap === "35121", "CAP with prefix and spaces should be normalised");
  assert(capPrefix.structuredContent.input_adjustments.some((a) => /cap/.test(a)), "CAP normalisation must be declared");
  const aliased = await callOffers({ cap: "35121", annual_kwh: 3000, power_kw: 4.5, market: "libero", price_type: "indicizzato", limit: 3 });
  assert(aliased.isError !== true, `aliases should be accepted: ${aliased.content?.[0]?.text?.slice(0, 200)}`);
  assert(aliased.structuredContent.profile.annual_kwh === 3000 && aliased.structuredContent.profile.contracted_power_kw === 4.5, "annual_kwh and power_kw aliases");
  assert(aliased.structuredContent.filters.market === "free" && aliased.structuredContent.filters.price_type === "variable", "market/price_type aliases");
  const badShortCap = await callOffers({ cap: "CAP 123" });
  assert(badShortCap.isError === true, "CAP with fewer than 5 digits must still be rejected");
  console.log("offers lenient inputs ok");

  const warm = await fetch(`${base}/api/offerte/warm`, { headers: extra });
  assert(warm.status === 401, `warm-up without credentials should be 401, got ${warm.status}`);
  console.log("warm-up route protected");

  // Alert checks create real alert rows (no email unless asked): opt-in only.
  if (process.env.MCP_E2E_ALERTS === "1") await alertsChecks(body);
  else console.log("alerts checks skipped (set MCP_E2E_ALERTS=1 to create and delete test alerts)");
  if (process.env.MCP_E2E_FEEDBACK === "1") await feedbackChecks();
}

/** Reads a request received by a webhook.site bin: MCP_E2E_BIN_API=https://webhook.site/token/<id>. */
async function binRequest(api, event, alertId) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(`${api}/requests?sorting=newest&per_page=20`, { headers: { accept: "application/json" } });
    const rows = (await res.json()).data ?? [];
    for (const row of rows) {
      const h = Object.fromEntries(Object.entries(row.headers).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v[0] : v]));
      if (h["x-kwb-event"] === event && String(h["x-kwb-delivery"] ?? "").startsWith(alertId)) return { ...row, h };
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return null;
}

async function verifySig(row, secret) {
  const parts = Object.fromEntries(String(row.h["x-kwb-signature"] ?? "").split(",").map((p) => p.split("=")));
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(`${parts.t}.${row.content}`));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("") === parts.v1;
}

async function callTool(name, args) {
  return toolPayload(await rpc("tools/call", { name, arguments: args, _meta: meta() }));
}

/**
 * Offer alerts. Creates real rows (CAP + profile only) and always deletes them at the end.
 * Optional MCP_E2E_WEBHOOK_URL: an https endpoint that answers 2xx, to test the subscribe ping.
 */
async function alertsChecks(offersBody) {
  const profile = { cap: "35121", annual_consumption_kwh: 2700, contracted_power_kw: 3, resident: true };
  const tokens = new Set();
  const expectError = async (args, label) => {
    const res = await callTool("subscribe_offer_alerts", args);
    assert(res.isError === true, `${label} should be rejected: ${res.content?.[0]?.text?.slice(0, 300)}`);
    return res;
  };
  try {
    await expectError({ profile }, "no current offer and no condition");
    await expectError({ profile, conditions: [{ field: "savings_pct", op: "gte", value: 5 }] }, "savings without current");
    await expectError({ profile, conditions: [{ field: "name", op: "regex", value: "^a.*" }] }, "regex op");
    await expectError({ profile, conditions: [{ field: "password", op: "equals", value: "x" }] }, "unknown field");
    await expectError({ profile, conditions: [{ field: "duration_months", op: "prefix", value: "1" }] }, "text op on number");
    await expectError(
      { profile, conditions: Array.from({ length: 13 }, () => ({ field: "green", op: "equals", value: true })) },
      "13 conditions",
    );
    await expectError({ profile, current_offer: { annual_eur: 900 }, email: "a@b.it" }, "unknown argument");
    await expectError({ profile, current_offer: { annual_eur: 900 }, webhook_url: "http://example.com/hook" }, "http webhook");
    await expectError({ profile, current_offer: { annual_eur: 900 }, webhook_url: "https://10.0.0.1/hook" }, "private IP webhook");
    await expectError({ profile, current_offer: { annual_eur: 900 }, webhook_url: "https://127.0.0.1/hook" }, "loopback webhook");
    await expectError({ profile, current_offer: { annual_eur: 900 }, webhook_url: "https://169.254.169.254/latest" }, "metadata webhook");
    await expectError({ profile, current_offer: { annual_eur: 900 }, webhook_url: "https://localtest.me/hook" }, "DNS to loopback");
    await expectError({ profile, current_offer: { annual_eur: 900 }, webhook_url: "https://[::1]/hook" }, "IPv6 loopback");
    console.log("alerts: invalid inputs rejected (criteria whitelist, SSRF)");

    // 1. Default rule against a bare annual spend, existing offers included.
    const spend = (await callTool("subscribe_offer_alerts", { profile, current_offer: { annual_eur: 1100 }, include_existing: true }))
      .structuredContent;
    assert(spend.ok === true && spend.token && spend.alert_id, `subscribe spend ${spend.message}`);
    tokens.add(spend.token);
    assert(spend.webhook_secret === null, "secret without webhook");
    assert(spend.criteria.some((c) => c.includes("10%")), "default 10% not echoed");
    const token = spend.token;

    // 2. Same token: current offer by code, dominance on all 9 scenarios, any savings.
    const code = offersBody.offers.at(-1).offer_code;
    const dom = (
      await callTool("subscribe_offer_alerts", {
        profile,
        token,
        current_offer: { offer_code: code },
        better_than_current: { min_savings_pct: 0 },
        include_existing: true,
      })
    ).structuredContent;
    assert(dom.ok === true && dom.token === token && dom.token_is_new === false, `subscribe dominance ${dom.message}`);

    // 3. Declarative: name prefix + fixed price, OR group on market.
    const prefix = offersBody.offers[0].name.slice(0, 3);
    const named = (
      await callTool("subscribe_offer_alerts", {
        profile,
        token,
        conditions: [
          { field: "name", op: "prefix", value: prefix.toUpperCase() },
          { any_of: [{ field: "market", op: "equals", value: "free" }, { field: "market", op: "equals", value: "placet" }] },
          { field: "annual_eur", op: "lt", value: 5000 },
        ],
        include_existing: true,
      })
    ).structuredContent;
    assert(named.ok === true, `subscribe named ${named.message}`);

    // 4. PUN threshold.
    const pun = (await callTool("subscribe_offer_alerts", { token, alert_type: "pun", pun: { metric: "forward_12m", below_eur_mwh: 1000 } }))
      .structuredContent;
    assert(pun.ok === true, `subscribe pun ${pun.message}`);

    const firstCheck = await timed(() => callTool("check_offer_alerts", { token, limit: 50 }));
    const c1 = firstCheck.value.structuredContent;
    assert(c1.ok === true, `check ${c1.message}`);
    assert(c1.evaluated_now.length === 4, `evaluated_now ${c1.evaluated_now.length}`);
    const by = (id) => c1.matches.filter((m) => m.alert_id === id);
    const spendMatches = by(spend.alert_id);
    assert(spendMatches.length > 0, "no offer 10% under 1100 €");
    for (const m of spendMatches) {
      assert(m.savings_pct >= 10 && m.annual_eur <= 990.01, `spend match ${m.offer_code} ${m.savings_pct}`);
      assert(m.triggered_by.some((t) => t.includes("base scenario")), "triggered_by missing");
    }
    for (const m of by(dom.alert_id)) {
      assert(Array.isArray(m.scenarios) && m.scenarios.length === 9, `scenarios ${m.scenarios?.length}`);
      assert(m.scenarios.every((s) => s.offer_eur < s.current_eur), "dominance violated");
    }
    for (const m of by(named.alert_id)) {
      assert(m.name.toLowerCase().startsWith(prefix.toLowerCase()), `prefix ${m.name}`);
      assert(m.annual_eur < 5000, "annual_eur condition");
    }
    assert(by(pun.alert_id).length === 1 && by(pun.alert_id)[0].kind === "pun", "pun match");
    console.log(
      `alerts: check ${firstCheck.ms}ms spend=${spendMatches.length} dominance=${by(dom.alert_id).length} named=${by(named.alert_id).length} pun=1`,
    );

    const c2 = (await callTool("check_offer_alerts", { token })).structuredContent;
    assert(c2.ok === true && c2.matches.length === 0 && c2.evaluated_now.length === 0, "second check should be empty");
    console.log("alerts: dedup ok (second check empty)");

    const listed = (await callTool("list_offer_alerts", { token, renew: true })).structuredContent;
    assert(listed.ok === true && listed.alerts.length === 4 && listed.renewed === 4, "list/renew");
    assert(listed.alerts.every((a) => a.pending_matches === 0), "pending after ack");
    console.log("alerts: list + renew ok");

    if (process.env.MCP_E2E_WEBHOOK_URL) {
      const hooked = (
        await callTool("subscribe_offer_alerts", { token, profile, current_offer: { annual_eur: 1100 }, webhook_url: process.env.MCP_E2E_WEBHOOK_URL })
      ).structuredContent;
      assert(hooked.ok === true && hooked.webhook?.verified === true && /^whsec_/.test(hooked.webhook_secret), `webhook ${hooked.message}`);
      console.log("alerts: webhook ping verified");

      // Signed unsubscribe link from the ping: GET shows the confirmation page and deletes nothing.
      if (process.env.MCP_E2E_BIN_API) {
        const ping = await binRequest(process.env.MCP_E2E_BIN_API, "ping", hooked.alert_id);
        assert(ping, "ping not found in the request bin");
        const sigOk = verifySig(ping, hooked.webhook_secret);
        assert(sigOk, "ping signature invalid with the subscribe webhook_secret");
        console.log("alerts: ping signature valid with the alert's webhook_secret");
        const link = new URL(JSON.parse(ping.content).unsubscribe_url);
        const target = `${base}${link.pathname}${link.search}`;
        const get = await fetch(target, { headers: extra });
        const html = await get.text();
        assert(get.status === 200 && html.includes("Conferma disiscrizione") && /<form method="post"/.test(html), `GET unsubscribe page ${get.status}`);
        const listedAfterGet = (await callTool("list_offer_alerts", { token })).structuredContent;
        assert(listedAfterGet.alerts.some((a) => a.alert_id === hooked.alert_id), "GET on unsubscribe link deleted the alert");
        console.log("alerts: GET unsubscribe link shows confirmation, alert kept");
        const post = await fetch(target, { method: "POST", headers: extra });
        const postHtml = await post.text();
        assert(post.status === 200 && postHtml.includes("Avviso cancellato"), `POST unsubscribe ${post.status}`);
        const again = await fetch(target, { method: "POST", headers: extra });
        assert(again.status === 200 && (await again.text()).includes("già cancellato"), "repeat POST should be harmless");
        const tampered = await fetch(`${target.slice(0, -1)}${target.endsWith("0") ? "1" : "0"}`, { headers: extra });
        assert(tampered.status === 400, `tampered signature ${tampered.status}`);
        const listedAfterPost = (await callTool("list_offer_alerts", { token })).structuredContent;
        assert(!listedAfterPost.alerts.some((a) => a.alert_id === hooked.alert_id), "POST did not delete the alert");
        console.log("alerts: POST unsubscribe deletes, repeat harmless, tampered sig 400");
      }
    }

    const removed = (await callTool("unsubscribe_offer_alerts", { token })).structuredContent;
    assert(removed.ok === true && removed.removed.length >= 4, "unsubscribe");
    tokens.delete(token);
    const gone = await callTool("list_offer_alerts", { token });
    assert(gone.isError === true, "list after unsubscribe");
    console.log("alerts: unsubscribe ok");
  } finally {
    for (const token of tokens) await callTool("unsubscribe_offer_alerts", { token }).catch(() => {});
  }
}

function sinkLength() {
  try {
    return readFileSync(sinkPath, "utf8").length;
  } catch {
    return 0;
  }
}

function readNewCode(email, fromLength) {
  let text = "";
  try {
    text = readFileSync(sinkPath, "utf8");
  } catch {
    return null;
  }
  const lines = text.slice(fromLength).split("\n").filter(Boolean);
  let code = null;
  for (const line of lines) {
    const row = JSON.parse(line);
    if (row.email === email && typeof row.code === "string") code = row.code;
  }
  return code;
}

async function feedbackChecks() {
  const marker = `e2e-feedback-${Date.now()}`;
  const sent = await callTool("send_feedback", {
    category: "calcolo",
    message: `Test automatico send_feedback ${marker}: ignorare.`,
    related_tool: "find_best_electricity_offers",
    cap: "35121",
    client_name: "kwb-e2e",
  });
  assert(sent.isError !== true, `send_feedback error ${JSON.stringify(sent).slice(0, 400)}`);
  assert(sent.structuredContent?.ok === true && sent.structuredContent?.feedback_id, "send_feedback id");
  assert(sent.structuredContent?.status === "ok", `send_feedback status ${sent.structuredContent?.status}`);
  const again = await callTool("send_feedback", {
    category: "calcolo",
    message: `  Test automatico send_feedback ${marker}:   IGNORARE. `,
  });
  assert(
    again.structuredContent?.status === "duplicate" &&
      again.structuredContent?.feedback_id === sent.structuredContent.feedback_id,
    `dedupe ${JSON.stringify(again.structuredContent).slice(0, 300)}`,
  );
  const bad = await callTool("send_feedback", { category: "calcolo", message: "x" });
  assert(bad.isError === true, "short message should be rejected");
  const badCat = await callTool("send_feedback", { category: "spam", message: "Messaggio di prova abbastanza lungo" });
  assert(badCat.isError === true, "bad category should be rejected");
  console.log("feedback ok", sent.structuredContent.feedback_id);
  return sent.structuredContent.feedback_id;
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
