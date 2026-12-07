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
      "get_day_ahead_prices,get_day_ahead_history,get_italy_generation_mix,get_italy_generation_period,get_consumption_windows,find_best_electricity_offers,request_daily_price_email,verify_daily_price_email",
    `tool order ${names.join(",")}`,
  );
  const readTools = tools.filter((tool) => !tool.name.startsWith("request_") && !tool.name.startsWith("verify_"));
  const writeTools = tools.filter((tool) => tool.name.startsWith("request_") || tool.name.startsWith("verify_"));
  assert(readTools.every((tool) => tool.annotations?.readOnlyHint === true), "read tools not read-only");
  assert(writeTools.every((tool) => tool.annotations?.readOnlyHint === false), "signup tools look read-only");
  for (const tool of tools) {
    assert(tool.inputSchema, `${tool.name} missing inputSchema`);
    assert(tool.outputSchema, `${tool.name} missing outputSchema`);
    if (tool.name.startsWith("get_italy")) {
      assert(tool.description?.includes("Energy-Charts"), `${tool.name} description`);
    } else if (tool.name === "find_best_electricity_offers") {
      assert(tool.description?.includes("Portale Offerte"), `${tool.name} description`);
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
  assert(missingResult.isError === true, "missing zone/region should be isError");
  assert(missingResult.structuredContent?.available === false, "missing filters available");
  console.log("missing filters isError");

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
    assert(offer.resident_eligibility !== "non residente", `non-resident offer for a resident: ${offer.name}`);
    assert(!/seconda\s*casa/i.test(offer.name), `second-home offer for a resident: ${offer.name}`);
    assert(/^https:\/\/www\.ilportaleofferte\.it\//.test(offer.links.portale_offerte_compare_url), "portale link");
  }
  assert(body.reference?.kind === "best_placet", "reference best_placet missing");
  assert(body.offers[0].savings_vs_best_placet_eur != null, "savings vs placet missing");
  assert(body.pun_assumption?.eur_per_kwh > 0, "pun assumption missing");
  assert(Array.isArray(body.assumptions) && body.assumptions.length >= 5, "assumptions missing");
  assert(body.as_of?.offers, "as_of.offers missing");
  assert(body.current_offer === null, "current_offer without a code");
  console.log(
    `offers 35121 first=${first.ms}ms n=${body.total_matched} pun=${body.pun_assumption.eur_per_kwh} (${body.pun_assumption.source})`,
  );
  for (const offer of body.offers) {
    console.log(`  ${offer.rank}. ${offer.annual_eur} € ${offer.market} ${offer.price_type} ${offer.name} | ${offer.seller} | ${offer.offer_code}`);
  }
  console.log(`  reference PLACET ${body.reference.annual_eur} € ${body.reference.name}`);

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

  const current = body.offers[Math.min(2, body.offers.length - 1)];
  const withCurrent = (await callOffers({ ...args, current_offer_code: current.offer_code })).structuredContent;
  assert(withCurrent.current_offer?.found === true, `current offer not found ${current.offer_code}`);
  assert(Math.abs(withCurrent.current_offer.annual_eur - current.annual_eur) <= 0.01, "current offer price differs");
  assert(withCurrent.offers[0].savings_vs_current_eur >= 0, "best offer should not cost more than the current one");
  console.log(`current offer savings ${withCurrent.offers[0].savings_vs_current_eur} €`);

  const unknownCurrent = (await callOffers({ ...args, current_offer_code: "ZZZZZZZZZZ00000000" })).structuredContent;
  assert(unknownCurrent.available === true && unknownCurrent.current_offer?.found === false, "unknown current code");

  const nonResident = (await callOffers({ ...args, resident: false, limit: 10 })).structuredContent;
  assert(nonResident.available === true, "non-resident unavailable");
  assert(
    nonResident.offers.every((offer) => offer.resident_eligibility !== "residente"),
    "resident-only offer for a non-resident",
  );
  console.log(`non-resident ok, best ${nonResident.offers[0]?.annual_eur} €`);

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

  const noKwh = await callOffers({ cap: "35121" });
  assert(noKwh.isError === true, "missing consumption should be isError");

  const unknownArg = await callOffers({ ...args, email: "someone@example.com" });
  assert(unknownArg.isError === true, "unknown argument should be rejected");
  console.log("offers invalid inputs rejected");

  const warm = await fetch(`${base}/api/offerte/warm`, { headers: extra });
  assert(warm.status === 401, `warm-up without credentials should be 401, got ${warm.status}`);
  console.log("warm-up route protected");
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

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
