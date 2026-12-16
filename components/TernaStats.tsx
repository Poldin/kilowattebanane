import type { ReactNode } from "react";
import { formatMixDate } from "@/lib/generation/time";
import {
  getForeignFlow,
  getInstalledCapacity,
  getTotalLoad,
  getGridBalance,
  getWindForecast,
} from "@/lib/terna/data";

const nf = (digits: number) =>
  new Intl.NumberFormat("it-IT", { minimumFractionDigits: digits, maximumFractionDigits: digits });

function gwh(value: number) {
  return `${nf(value >= 100 ? 0 : 1).format(value)} GWh`;
}

function gw(value: number) {
  return `${nf(value >= 100 ? 0 : 1).format(value)} GW`;
}

function pct(value: number) {
  const sign = value > 0 ? "+" : "";
  return `${sign}${nf(1).format(value)}%`;
}

function mln(eur: number) {
  const m = eur / 1_000_000;
  return `${nf(Math.abs(m) >= 10 ? 0 : 1).format(m)} milioni di €`;
}

function eurMwh(v: number) {
  return `${nf(0).format(v)} €/MWh`;
}

function joinIt(items: string[]) {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`;
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function Strong({ children }: { children: ReactNode }) {
  return <span className="font-semibold tabular-nums">{children}</span>;
}

type Block = { key: string; title: string; body: React.ReactNode };

export async function TernaStats() {
  const [flow, capacity, wind, load, balance] = await Promise.all([
    getForeignFlow(),
    getInstalledCapacity(),
    getWindForecast(),
    getTotalLoad(),
    getGridBalance(),
  ]);

  const blocks: Block[] = [];

  if (load) {
    blocks.push({
      key: "load",
      title: "Consumi",
      body: (
        <>
          {capitalize(formatMixDate(load.date))} l&apos;Italia ha consumato <Strong>{gwh(load.consumption_gwh)}</Strong>,
          con un picco di <Strong>{gw(load.peak_gw)}</Strong> alle <Strong>{load.peak_time}</Strong>.
        </>
      ),
    });
  }

  if (flow) {
    const net = flow.net_import_gwh;
    const tops = flow.top_import_countries;
    blocks.push({
      key: "flow",
      title: "Scambi con l'estero",
      body:
        net >= 0 ? (
          <>
            {capitalize(formatMixDate(flow.date))} abbiamo importato <Strong>{gwh(net)}</Strong> netti
            dall&apos;estero{tops.length ? <>, soprattutto da {joinIt(tops)}</> : null}.
          </>
        ) : (
          <>
            {capitalize(formatMixDate(flow.date))} abbiamo esportato <Strong>{gwh(-net)}</Strong> netti
            verso l&apos;estero.
          </>
        ),
    });
  }

  if (wind) {
    const parts = wind.days.map((d) => ({ label: formatMixDate(d.date), value: d.energy_gwh }));
    blocks.push({
      key: "wind",
      title: "Vento previsto",
      body: (
        <>
          Produzione eolica prevista:{" "}
          {parts.map((p, i) => (
            <span key={p.label}>
              {i > 0 ? (i === parts.length - 1 ? " e " : ", ") : ""}
              {p.label} <Strong>{gwh(p.value)}</Strong>
            </span>
          ))}
          .
        </>
      ),
    });
  }

  if (capacity) {
    const solar = capacity.sources.find((s) => s.source === "Photovoltaic");
    blocks.push({
      key: "capacity",
      title: "Potenza installata",
      body: (
        <>
          Nel {capacity.year} in Italia c&apos;erano <Strong>{gw(capacity.total_gw)}</Strong> di potenza
          installata
          {capacity.growth_pct != null ? <> ({pct(capacity.growth_pct)} sul {capacity.previous_year})</> : null}
          {solar ? (
            <>
              , di cui <Strong>{gw(solar.gw)}</Strong> di fotovoltaico
              {solar.growth_pct != null ? <> ({pct(solar.growth_pct)})</> : null}
            </>
          ) : null}
          .
        </>
      ),
    });
  }

  if (balance && (balance.costs || balance.imbalance)) {
    const c = balance.costs;
    const im = balance.imbalance;
    blocks.push({
      key: "balance",
      title: "Equilibrio della rete",
      body: (
        <>
          {c ? (
            <>
              {capitalize(formatMixDate(c.date))} bilanciare la rete è costato{" "}
              <Strong>{mln(c.net_cost_eur)}</Strong> netti (far salire le centrali{" "}
              <Strong>{mln(c.up_cost_eur)}</Strong>, farle scendere <Strong>{mln(c.down_cost_eur)}</Strong>):
              sono i costi che finiscono in bolletta come oneri di dispacciamento.{" "}
            </>
          ) : null}
          {im ? (
            <>
              Il {formatMixDate(im.date)} (ultimo dato definitivo) gli operatori nel complesso hanno{" "}
              {im.sign === "lunga" ? (
                <>
                  prodotto più (o consumato meno) del previsto: rete <Strong>lunga</Strong>
                </>
              ) : im.sign === "corta" ? (
                <>
                  prelevato più del previsto: rete <Strong>corta</Strong>
                </>
              ) : (
                <>chiuso in pareggio</>
              )}
              {im.sign !== "equilibrata" ? (
                <>
                  {" "}
                  per <Strong>{nf(0).format(Math.abs(im.net_unbalance_mwh))} MWh</Strong>
                </>
              ) : null}
              {im.avg_price_eur_mwh != null ? (
                <>
                  ; lo sbilanciamento è stato regolato in media a{" "}
                  <Strong>{eurMwh(im.avg_price_eur_mwh)}</Strong>
                </>
              ) : null}
              .
            </>
          ) : null}
        </>
      ),
    });
  }

  if (blocks.length === 0) return null;

  return (
    <section aria-labelledby="terna-stats-heading" className="w-full">
      <h2 id="terna-stats-heading" className="text-lg font-medium tracking-tight text-foreground sm:text-xl">
        Il sistema elettrico italiano
      </h2>
      <div className="mt-4 grid w-full gap-3 sm:grid-cols-2">
        {blocks.map((block) => (
          <div
            key={block.key}
            className="rounded-md border border-neutral-200 p-4 dark:border-neutral-800"
          >
            <p className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
              {block.title}
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-foreground">{block.body}</p>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">Fonte: Terna</p>
    </section>
  );
}
