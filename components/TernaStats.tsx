import type { ReactNode } from "react";
import { formatMixDate } from "@/lib/generation/time";
import { TernaForeignFlowCard } from "@/components/TernaForeignFlowCard";
import {
  getForeignFlow,
  getForeignFlowAnnual,
  getTotalLoad,
  getTotalLoadConsumption,
  getTotalLoadConsumptionRange,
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

function mln(eur: number) {
  const m = eur / 1_000_000;
  return `${nf(Math.abs(m) >= 10 ? 0 : 1).format(m)} milioni di €`;
}

function eurMwh(v: number) {
  return `${nf(0).format(v)} €/MWh`;
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function dateLabel(date: string) {
  return capitalize(formatMixDate(date));
}

function Strong({ children }: { children: ReactNode }) {
  return <span className="font-semibold tabular-nums">{children}</span>;
}

type Block = { key: string; title: string; body: React.ReactNode; wide?: boolean };

export async function TernaStats() {
  const [flow, annualFlow, wind, load, balance] = await Promise.all([
    getForeignFlow(),
    getForeignFlowAnnual(),
    getWindForecast(),
    getTotalLoad(),
    getGridBalance(),
  ]);
  const [dailyConsumption, annualConsumption] = await Promise.all([
    flow ? getTotalLoadConsumption(flow.date) : Promise.resolve(null),
    annualFlow
      ? getTotalLoadConsumptionRange(annualFlow.from_date, annualFlow.to_date, annualFlow.days)
      : Promise.resolve(null),
  ]);

  const blocks: Block[] = [];

  if (load) {
    blocks.push({
      key: "load",
      title: "Consumi",
      body: (
        <>
          {dateLabel(load.date)} l&apos;Italia ha consumato <Strong>{gwh(load.consumption_gwh)}</Strong>,
          con un picco di <Strong>{gw(load.peak_gw)}</Strong> alle <Strong>{load.peak_time}</Strong>.
        </>
      ),
    });
  }

  if (flow || annualFlow) {
    blocks.push({
      key: "flow",
      title: "Scambi con l'estero",
      wide: true,
      body: (
        <TernaForeignFlowCard
          daily={flow}
          dailyDateLabel={flow ? dateLabel(flow.date) : null}
          annual={annualFlow}
          dailyConsumptionGwh={dailyConsumption?.consumption_gwh ?? null}
          annualConsumptionGwh={annualConsumption?.consumption_gwh ?? null}
        />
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

  if (balance && (balance.costs || balance.imbalance)) {
    const c = balance.costs;
    const im = balance.imbalance;
    blocks.push({
      key: "balance",
      title: "Equilibrio della rete",
      wide: true,
      body: (
        <div className="space-y-2">
          {c ? (
            <p>
              <span className="font-medium">Costi di bilanciamento:</span>{" "}
              {c.net_cost_eur >= 0 ? (
                <>
                  {dateLabel(c.date)} tenere in equilibrio la rete è costato <Strong>{mln(c.net_cost_eur)}</Strong> netti
                </>
              ) : (
                <>
                  {dateLabel(c.date)} il bilanciamento della rete ha generato un saldo positivo di{" "}
                  <Strong>{mln(Math.abs(c.net_cost_eur))}</Strong> netti
                </>
              )}{" "}
              (
              {c.up_cost_eur >= 0 ? (
                <>
                  <Strong>{mln(c.up_cost_eur)}</Strong> pagati per far produrre di più le centrali
                </>
              ) : (
                <>
                  <Strong>{mln(Math.abs(c.up_cost_eur))}</Strong> incassati sulle centrali a salire
                </>
              )}
              ,{" "}
              {c.down_cost_eur >= 0 ? (
                <>
                  <Strong>{mln(c.down_cost_eur)}</Strong> recuperati facendole scendere
                </>
              ) : (
                <>
                  <Strong>{mln(Math.abs(c.down_cost_eur))}</Strong> pagati per farle scendere
                </>
              )}
              ): è la voce che entra in bolletta negli oneri di dispacciamento.
            </p>
          ) : null}
          {im ? (
            <p>
              <span className="font-medium">Sbilanciamento:</span> {dateLabel(im.date)}{" "}
              {im.sign === "lunga" ? (
                <>
                  in rete c&apos;è stata più energia del previsto (rete lunga per{" "}
                  <Strong>{nf(0).format(Math.abs(im.net_unbalance_mwh))} MWh</Strong>)
                </>
              ) : im.sign === "corta" ? (
                <>
                  si è consumato più del previsto (rete corta per{" "}
                  <Strong>{nf(0).format(Math.abs(im.net_unbalance_mwh))} MWh</Strong>)
                </>
              ) : (
                <>il sistema ha chiuso in pareggio</>
              )}
              {im.avg_price_eur_mwh == null ? (
                "."
              ) : im.avg_price_eur_mwh >= 0 ? (
                <>
                  , regolato in media a <Strong>{eurMwh(im.avg_price_eur_mwh)}</Strong>.
                </>
              ) : (
                <>
                  , con un prezzo medio di sbilanciamento a credito di{" "}
                  <Strong>{eurMwh(Math.abs(im.avg_price_eur_mwh))}</Strong>.
                </>
              )}
            </p>
          ) : null}
        </div>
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
            className={`rounded-md border border-neutral-200 p-4 dark:border-neutral-800${block.wide ? " sm:col-span-2" : ""}`}
          >
            <p className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
              {block.title}
            </p>
            <div className="mt-1.5 text-sm leading-relaxed text-foreground">{block.body}</div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">Fonte: Terna</p>
    </section>
  );
}
