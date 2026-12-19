import { formatMixDate } from "@/lib/generation/time";
import {
  getForeignFlow,
  getGridBalance,
  getTotalLoad,
  getWindForecast,
  type ForeignFlowDay,
  type GridBalance,
  type TotalLoadDay,
  type WindForecast,
} from "@/lib/terna/data";

export type MailTernaFlowRow = {
  country: string;
  countryIt: string;
  direction: "Importato" | "Esportato";
  energy: string;
  share: string;
};

export type MailTernaBlock = {
  load: {
    dateLabel: string;
    consumption: string;
    peak: string;
    peakTime: string;
  } | null;
  flow: {
    dateLabel: string;
    direction: "importato" | "esportato";
    netEnergy: string;
    importEnergy: string;
    exportEnergy: string;
    importShare: string | null;
    exportShare: string | null;
    rows: MailTernaFlowRow[];
  } | null;
  wind: {
    days: { label: string; energy: string }[];
  } | null;
  balance: {
    costs: {
      dateLabel: string;
      isCost: boolean;
      net: string;
      upIsPaid: boolean;
      up: string;
      downIsRecovered: boolean;
      down: string;
    } | null;
    imbalance: {
      dateLabel: string;
      sign: "lunga" | "corta" | "equilibrata";
      netMwh: string;
      avgPrice: string | null;
      avgPriceIsCredit: boolean;
    } | null;
  } | null;
};

const nf = (digits: number) =>
  new Intl.NumberFormat("it-IT", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });

function gwh(value: number) {
  const abs = Math.abs(value);
  return `${nf(abs >= 100 ? 0 : 1).format(abs)} GWh`;
}

function formatEnergy(gwhValue: number) {
  const abs = Math.abs(gwhValue);
  if (abs >= 1000) {
    return `${nf(1).format(abs / 1000)} TWh`;
  }
  return gwh(abs);
}

function formatGrossShare(part: number, total: number) {
  if (!(total > 0)) return null;
  return `${nf(1).format((part / total) * 100)}%`;
}

function gw(value: number) {
  const abs = Math.abs(value);
  return `${nf(abs >= 100 ? 0 : 1).format(abs)} GW`;
}

function mln(eur: number) {
  const m = Math.abs(eur) / 1_000_000;
  return `${nf(m >= 10 ? 0 : 1).format(m)} milioni di €`;
}

function eurMwh(value: number) {
  return `${nf(0).format(Math.abs(value))} €/MWh`;
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function dateLabel(ymd: string) {
  return capitalize(formatMixDate(ymd));
}

function settledValue<T>(result: PromiseSettledResult<T | null>): T | null {
  return result.status === "fulfilled" ? result.value : null;
}

export function buildMailTernaBlock(
  load: TotalLoadDay | null,
  flow: ForeignFlowDay | null,
  wind: WindForecast | null,
  balance: GridBalance | null,
): MailTernaBlock | null {
  const loadBlock = load
    ? {
        dateLabel: dateLabel(load.date),
        consumption: gwh(load.consumption_gwh),
        peak: gw(load.peak_gw),
        peakTime: load.peak_time,
      }
    : null;

  let flowBlock: MailTernaBlock["flow"] = null;
  if (flow) {
    const net = flow.net_import_gwh;
    const active = flow.countries
      .filter((c) => Math.abs(c.net_import_gwh) > 0)
      .sort((a, b) => Math.abs(b.net_import_gwh) - Math.abs(a.net_import_gwh));
    const totalAbs = active.reduce((sum, row) => sum + Math.abs(row.net_import_gwh), 0);
    const grossTotal = flow.import_gwh + flow.export_gwh;
    flowBlock = {
      dateLabel: dateLabel(flow.date),
      direction: net >= 0 ? "importato" : "esportato",
      netEnergy: gwh(net),
      importEnergy: formatEnergy(flow.import_gwh),
      exportEnergy: formatEnergy(flow.export_gwh),
      importShare: formatGrossShare(flow.import_gwh, grossTotal),
      exportShare: formatGrossShare(flow.export_gwh, grossTotal),
      rows:
        totalAbs > 0
          ? active.map((row) => ({
              country: row.country,
              countryIt: row.country_it,
              direction: row.net_import_gwh >= 0 ? "Importato" : "Esportato",
              energy: gwh(row.net_import_gwh),
              share: `${nf(1).format((Math.abs(row.net_import_gwh) / totalAbs) * 100)}%`,
            }))
          : [],
    };
  }

  const windBlock =
    wind && wind.days.length > 0
      ? {
          days: wind.days.map((d) => ({
            label: formatMixDate(d.date),
            energy: gwh(d.energy_gwh),
          })),
        }
      : null;

  let balanceBlock: MailTernaBlock["balance"] = null;
  if (balance && (balance.costs || balance.imbalance)) {
    const c = balance.costs;
    const im = balance.imbalance;
    balanceBlock = {
      costs: c
        ? {
            dateLabel: dateLabel(c.date),
            isCost: c.net_cost_eur >= 0,
            net: mln(c.net_cost_eur),
            upIsPaid: c.up_cost_eur >= 0,
            up: mln(c.up_cost_eur),
            downIsRecovered: c.down_cost_eur >= 0,
            down: mln(c.down_cost_eur),
          }
        : null,
      imbalance: im
        ? {
            dateLabel: dateLabel(im.date),
            sign: im.sign,
            netMwh: `${nf(0).format(Math.abs(im.net_unbalance_mwh))} MWh`,
            avgPrice: im.avg_price_eur_mwh == null ? null : eurMwh(im.avg_price_eur_mwh),
            avgPriceIsCredit: im.avg_price_eur_mwh != null && im.avg_price_eur_mwh < 0,
          }
        : null,
    };
  }

  if (!loadBlock && !flowBlock && !windBlock && !balanceBlock) return null;

  return {
    load: loadBlock,
    flow: flowBlock,
    wind: windBlock,
    balance: balanceBlock,
  };
}

export async function loadMailTernaStats(): Promise<MailTernaBlock | null> {
  try {
    const [loadRes, flowRes, windRes, balanceRes] = await Promise.allSettled([
      getTotalLoad(),
      getForeignFlow(),
      getWindForecast(),
      getGridBalance(),
    ]);
    return buildMailTernaBlock(
      settledValue(loadRes),
      settledValue(flowRes),
      settledValue(windRes),
      settledValue(balanceRes),
    );
  } catch {
    return null;
  }
}
