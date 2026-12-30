import {
  LANDING_PREVIEW_ANNUAL_KWH,
  LANDING_PREVIEW_BEST_EUR,
  LANDING_PREVIEW_CURRENT_EUR,
  landingPreviewFigures,
} from "@/lib/anno-luce/preview";
import type { LandingPreviewWindow } from "@/lib/anno-luce/window";
import { ANNO_LUCE_CONNECT_PROMPT } from "@/lib/mcp/connect-prompt";

export const ANNO_LUCE_LANDING_HEADING = "Quanto ti costerà la luce nei prossimi 12 mesi?";

export const ANNO_LUCE_LANDING_INTRO = {
  dependsOn: "Il prezzo che pagherai dipende da:",
  factors: ["quanto consumerai", "quanto ti costerà ogni kWh"] as const,
  help: "Con Stima Luce by Kilowatt e Banane ti aiutiamo a prevedere quanto pagherai e aggiorniamo i dati di mese in mese. Così sai sempre cosa ti conviene fare.",
};

export const ANNO_LUCE_LANDING_ASSISTANT = {
  title: "Fatti supportare da chi ti conosce già",
  body: "Il tuo assistente AI sa già come ragioni e cosa ti serve. Collegato a Stima Luce, ti aiuta a gestire anche la luce.",
  copyHint: "Per iniziare, copia queste istruzioni e incollale nel tuo assistente AI.",
};

export const ANNO_LUCE_LANDING_EXAMPLE_TITLE = "Guarda un esempio";

export const ANNO_LUCE_LANDING_START = {
  title: "Inizia con il tuo agente AI",
  steps: [
    "Copia le istruzioni.",
    "Incollale nel tuo assistente AI e rispondi alle domande, oppure carica una bolletta.",
    "Apri la tua pagina di Stima Luce.",
  ] as const,
};

export const ANNO_LUCE_LANDING_PRICE = {
  title: "Prezzo",
  amount: "€28 all'anno",
  vat: "IVA inclusa",
  assurance: "e sai che la bolletta è davvero sotto controllo.",
  includes:
    "Aggiorniamo la tua stima ad ogni variazione delle condizioni del mercato e delle tue prospettive di consumo. Tutto l'anno.",
};

export const ANNO_LUCE_LANDING_FAQ_TITLE = "Domande frequenti";

export const ANNO_LUCE_LANDING_FAQ = [
  {
    question: "Quanto costa Stima Luce?",
    answer:
      "Stima Luce costa 28 € all'anno, IVA inclusa, poco più di 2 € al mese. Include la stima di quanto spenderai di luce nei prossimi 12 mesi, aggiornata ogni mese.",
  },
  {
    question: "Se esistono già comparatori gratis, perché dovrei pagare per Stima Luce?",
    answer:
      "Molti comparatori gratuiti guadagnano dai fornitori partner a cui ti indirizzano. Per questo non sempre ti mostrano tutto il mercato e si fermano al confronto di oggi. La Stima Luce la paghi tu, quindi lavora solo per te: parte dai tuoi consumi, ti mostra quanto spenderai nei prossimi 12 mesi e aggiorna l'analisi ogni mese.",
  },
  {
    question: "Come funziona la stima?",
    answer:
      "Le offerte arrivano dal Portale Offerte di ARERA. La stima combina i tuoi consumi mese per mese con il costo di ogni offerta. I prezzi delle offerte variabili sono stimati sui prezzi attesi per i prossimi mesi, quindi possono cambiare.",
  },
  {
    question: "Quali dati servono?",
    answer:
      "I tuoi consumi, cosa hai in casa (pompa di calore, climatizzatore, fotovoltaico, auto elettrica), la potenza del contatore e, se la conosci, la tua offerta attuale. Il CAP serve per le offerte della tua zona; senza CAP confrontiamo solo quelle nazionali. Puoi partire anche da una bolletta o dai consumi scaricati dal Portale Consumi. Non servono nome, POD o indirizzo. L'email serve solo se vuoi il promemoria mensile per aggiornare la stima.",
  },
  {
    question: "La mia pagina è anonima?",
    answer:
      "Sì. Il link al risultato non contiene dati personali. Senza aggiornamenti mensili scade dopo 30 giorni. Se attivi il promemoria, l'email resta privata e il link dell'ultima stima resta disponibile finché gli aggiornamenti sono attivi.",
  },
  {
    question: "Con quali assistenti AI funziona?",
    answer:
      "Con gli assistenti che permettono di aggiungere un connettore MCP, come Claude, ChatGPT o Gemini. Non serve nessuna chiave. In ChatGPT le azioni complete dipendono dal piano.",
  },
] as const;

const euro0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: true });
const kwh0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: true });

/** Markdown snapshot of the landing page, built from the same copy the page renders. */
export function annoLuceLandingMarkdown(options: {
  pageUrl: string;
  preview: LandingPreviewWindow;
}) {
  const { pageUrl, preview } = options;
  const lines: string[] = [
    "# Stima Luce by Kilowatt e Banane",
    pageUrl,
    "",
    `## ${ANNO_LUCE_LANDING_HEADING}`,
    "",
    ANNO_LUCE_LANDING_INTRO.dependsOn,
    ...ANNO_LUCE_LANDING_INTRO.factors.map((factor, index) => `${index + 1}. ${factor}`),
    "",
    ANNO_LUCE_LANDING_INTRO.help,
    "",
    `## ${ANNO_LUCE_LANDING_ASSISTANT.title}`,
    "",
    ANNO_LUCE_LANDING_ASSISTANT.body,
    "",
    ANNO_LUCE_LANDING_ASSISTANT.copyHint,
    "",
    `## ${ANNO_LUCE_LANDING_EXAMPLE_TITLE}`,
    "",
    `Stima Luce €${euro0.format(LANDING_PREVIEW_BEST_EUR)} · ${kwh0.format(LANDING_PREVIEW_ANNUAL_KWH)} kWh`,
    preview.label,
    "",
    `- Nuova offerta fissa: €${euro0.format(LANDING_PREVIEW_BEST_EUR)}`,
    `- Contratto attuale: €${euro0.format(LANDING_PREVIEW_CURRENT_EUR)}`,
    "",
  ];

  for (const month of preview.months) {
    const calendarMonth = Number(month.start.slice(5, 7));
    const figures = landingPreviewFigures(calendarMonth);
    lines.push(`### ${month.labelLong}`);
    lines.push(`- Nuova offerta fissa: €${figures.eur} · ${figures.kwh} kWh`);
    lines.push(`- Contratto attuale: €${figures.currentEur} (+€${figures.delta})`);
    lines.push("");
  }

  lines.push(`## ${ANNO_LUCE_LANDING_START.title}`, "");
  ANNO_LUCE_LANDING_START.steps.forEach((step, index) => {
    lines.push(`${index + 1}. ${step}`);
  });
  lines.push(
    "",
    `## ${ANNO_LUCE_LANDING_PRICE.title}`,
    "",
    `${ANNO_LUCE_LANDING_PRICE.amount} · ${ANNO_LUCE_LANDING_PRICE.vat}`,
    ANNO_LUCE_LANDING_PRICE.assurance,
    ANNO_LUCE_LANDING_PRICE.includes,
    "",
    `## ${ANNO_LUCE_LANDING_FAQ_TITLE}`,
    "",
  );
  for (const item of ANNO_LUCE_LANDING_FAQ) {
    lines.push(`### ${item.question}`, "", item.answer, "");
  }
  lines.push("## Come collegare l'assistente", "", ANNO_LUCE_CONNECT_PROMPT);
  return lines.join("\n").trim() + "\n";
}
