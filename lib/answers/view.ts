import { answerQuestion, decimal, euro, italianDate, type AnswerSlug } from "@/lib/answers/questions";
import type { AnswerOffer, AnswerRow } from "@/lib/answers/types";

export type DayAheadContext = {
  zone_name: string | null;
  from: string | null;
  to: string | null;
  avg_30d_cent_per_kwh: number;
  avg_7d_cent_per_kwh: number | null;
};

export type AnswerResultView = {
  available?: boolean;
  headline_eur?: number | null;
  total_matched?: number;
  pun_assumption_eur_kwh?: number | null;
  top?: AnswerOffer[];
  best_fixed?: AnswerOffer | null;
  best_variable?: AnswerOffer | null;
  cheaper?: "fixed" | "variable" | "equal" | null;
  difference_eur?: number | null;
  counts?: { fixed: number; variable: number };
  day_ahead?: DayAheadContext | null;
  supplier?: string;
  supplier_offers?: number;
  supplier_rank?: number;
  best_supplier_offer?: AnswerOffer | null;
  best_with_gas?: AnswerOffer | null;
  supplier_top?: AnswerOffer[];
  market_best?: AnswerOffer | null;
};

export function resultOf(row: AnswerRow): AnswerResultView {
  return row.result as AnswerResultView;
}

export type FaqItem = { q: string; a: string };

const SAME_PROFILE =
  "No: è la classifica per una famiglia tipo (CAP 30030, 2.700 kWh l'anno, 3 kW, residente). Con i tuoi kWh, la tua potenza e il tuo CAP la classifica può cambiare: inseriscili nel confronto offerte di kilowatt e banane.";

const UPDATES =
  "Ogni notte, dopo l'aggiornamento dei dati ufficiali del Portale Offerte. La data in alto è quella del calcolo: se un giorno il calcolo manca, mostriamo l'ultimo disponibile con la sua data.";

export function answerFaq(row: AnswerRow): FaqItem[] {
  const slug = row.question_slug as AnswerSlug;
  const r = resultOf(row);
  const pun = r.pun_assumption_eur_kwh;
  if (slug === "offerta-luce-piu-conveniente-oggi") {
    return [
      {
        q: "Come è calcolata la spesa annua?",
        a: "È la spesa stimata dei primi 12 mesi, IVA inclusa: energia (prezzo, quota fissa del venditore, dispacciamento), rete e contatore, oneri di sistema, accise e IVA 10%, meno gli sconti facili da ottenere (domiciliazione bancaria, bolletta web). Gli sconti con condizioni vere, come essere già clienti o prendere anche il gas, non sono nel prezzo.",
      },
      { q: "Vale anche per i miei consumi?", a: SAME_PROFILE },
      { q: "Ogni quanto si aggiorna?", a: UPDATES },
    ];
  }
  if (slug === "luce-fisso-o-variabile") {
    const items: FaqItem[] = [
      {
        q: "Che differenza c'è tra prezzo fisso e variabile?",
        a: "Con il prezzo fisso il costo dell'energia resta bloccato per la durata delle condizioni economiche indicata dall'offerta. Con il variabile segue il PUN, il prezzo all'ingrosso, con un coefficiente e uno spread del venditore: sale e scende con il mercato.",
      },
      {
        q: "Come stimate il costo delle offerte variabili?",
        a:
          "Con il PUN futuro ricavato dai prezzi forward dei prossimi 4 trimestri" +
          (pun != null ? " (" + decimal(pun) + " €/kWh nel calcolo di questa pagina)" : "") +
          ". È una stima: il costo reale di un'offerta variabile dipende da come andrà davvero il PUN.",
      },
    ];
    const ctx = r.day_ahead;
    if (ctx) {
      items.push({
        q: "Come sono i prezzi all'ingrosso in questi giorni?",
        a:
          "Negli ultimi 30 giorni la media day-ahead della zona " + (ctx.zone_name ?? "Nord") + " è stata " +
          decimal(ctx.avg_30d_cent_per_kwh, 1) + " c€/kWh" +
          (ctx.avg_7d_cent_per_kwh != null ? " (ultimi 7 giorni: " + decimal(ctx.avg_7d_cent_per_kwh, 1) + " c€/kWh)" : "") +
          ". È il prezzo all'ingrosso, non il PUN e non la bolletta, ma mostra la direzione del mercato su cui si basano le offerte variabili.",
      });
    }
    items.push({ q: "Ogni quanto si aggiorna?", a: UPDATES });
    return items;
  }
  const label = r.supplier ?? answerQuestion(slug)?.supplier?.label ?? "questo venditore";
  return [
    {
      q: "Come avete scelto l'offerta " + label + "?",
      a:
        "È la più economica tra le " + (r.supplier_offers ?? 0) + " offerte " + label +
        " del mercato libero per la famiglia tipo, calcolate con lo stesso metodo e gli stessi dati di tutte le altre " +
        euro(r.total_matched ?? 0) + " offerte confrontate.",
    },
    {
      q: "Cos'è il prezzo «con gas»?",
      a: "Alcune offerte luce hanno sconti se prendi anche il gas dallo stesso venditore (dual fuel). Lo mostriamo a parte come prezzo «con gas» e non lo usiamo per la classifica, perché vale solo per chi ha anche quel contratto gas.",
    },
    { q: "Vale anche per i miei consumi?", a: SAME_PROFILE },
  ];
}

function deltaText(now: number, before: number) {
  const diff = Math.round(now - before);
  if (diff === 0) return "costa uguale";
  return diff < 0 ? "costa " + euro(-diff) + " € in meno" : "costa " + euro(diff) + " € in più";
}

/** "Rispetto a 7 giorni fa" line, or null when there is nothing comparable. */
export function weekDelta(row: AnswerRow, prev: AnswerRow | null): string | null {
  if (!prev) return null;
  const r = resultOf(row);
  const p = resultOf(prev);
  const when = "Rispetto a 7 giorni fa (" + italianDate(prev.answer_date) + ")";
  const slug = row.question_slug as AnswerSlug;
  if (slug === "offerta-luce-piu-conveniente-oggi") {
    const a = r.top?.[0]?.annual_eur;
    const b = p.top?.[0]?.annual_eur;
    if (a == null || b == null) return null;
    return when + " la migliore offerta " + deltaText(a, b) + " all'anno (era " + euro(b) + " €/anno).";
  }
  if (slug === "luce-fisso-o-variabile") {
    const fa = r.best_fixed?.annual_eur;
    const fb = p.best_fixed?.annual_eur;
    const va = r.best_variable?.annual_eur;
    const vb = p.best_variable?.annual_eur;
    if (fa == null || fb == null || va == null || vb == null) return null;
    return when + " il miglior fisso " + deltaText(fa, fb) + " e il miglior variabile " + deltaText(va, vb) + " all'anno.";
  }
  const a = r.best_supplier_offer;
  const b = p.best_supplier_offer;
  if (!a || !b) return null;
  return (
    when + " la migliore offerta " + (r.supplier ?? "") + " " + deltaText(a.annual_eur, b.annual_eur) +
    " all'anno; in classifica è " + a.rank + "ª, era " + b.rank + "ª."
  );
}
