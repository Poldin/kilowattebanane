import type { Metadata } from "next";
import Link from "next/link";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { directSiteUrl, publicSiteUrl } from "@/lib/app-url";

const repoUrl = "https://github.com/Poldin/ha-kilowattebanane";
const apiUrl = `${directSiteUrl()}/api/ha/electricity`;
const mcpUrl = `${directSiteUrl()}/api/mcp`;

const title = "Home Assistant: costo reale del kWh e prezzi a 15 minuti";
const description =
  "Integrazione gratuita per Home Assistant: il costo reale del kWh tutto compreso, con le componenti ARERA aggiornate ogni notte, e i prezzi zonali a 15 minuti di oggi e domani.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${publicSiteUrl()}/home-assistant` },
  openGraph: {
    title: `${title} · kilowatt e banane`,
    description,
    url: `${publicSiteUrl()}/home-assistant`,
    locale: "it_IT",
    type: "website",
    siteName: "kilowatt e banane",
  },
};

const bodyClass =
  "mt-4 space-y-4 text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400";
const h2Class = "mt-12 text-xl font-semibold tracking-tight";
const linkClass = "text-foreground underline";
const codeClass = "font-mono text-sm text-foreground";
const preClass =
  "mt-4 overflow-x-auto rounded-lg bg-neutral-100 p-4 text-sm leading-relaxed text-foreground dark:bg-neutral-900";
const thClass =
  "border-b border-neutral-200 px-3 py-2 text-left text-sm font-medium text-foreground dark:border-neutral-800";
const tdClass =
  "border-b border-neutral-200 px-3 py-2 align-top text-sm leading-relaxed text-neutral-600 dark:border-neutral-800 dark:text-neutral-400";
const buttonPrimary =
  "inline-flex items-center rounded-full bg-[#165B44] px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 dark:bg-[#1F7A58]";
const buttonSecondary =
  "inline-flex items-center rounded-full border border-neutral-300 px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-900";

const sensors: { name: string; key: string; unit: string; desc: string }[] = [
  {
    name: "Costo reale attuale",
    key: "real_kwh_cost",
    unit: "€/kWh",
    desc: "Costo tutto compreso del kWh in questo momento, pronto per la Dashboard Energia. Negli attributi il dettaglio: prezzo energia, perdite, dispacciamento, rete, oneri, accisa, IVA.",
  },
  {
    name: "Quota fissa mensile",
    key: "fixed_cost_monthly",
    unit: "€/mese",
    desc: "Quote fisse annue (venditore + rete + oneri + dispacciamento fisso) divise per 12. Attributi: €/giorno e €/anno.",
  },
  {
    name: "Dispacciamento ARERA",
    key: "arera_dispatching",
    unit: "€/kWh",
    desc: "Componente di dispacciamento cdisp aggiornata. Attributo: quota fissa dispbt.",
  },
  {
    name: "Trasporto e oneri ARERA",
    key: "arera_regulated_variable",
    unit: "€/kWh",
    desc: "Trasporto e gestione contatore più oneri di sistema (ASOS + ARIM), con le due voci separate negli attributi.",
  },
  {
    name: "Prezzo zonale",
    key: "zonal_price",
    unit: "€/kWh",
    desc: "Prezzo zonale day-ahead del quarto d'ora corrente. Attributi: slot a 15 minuti di oggi e domani, medie giornaliere, zona.",
  },
  {
    name: "Fascia attuale",
    key: "current_band",
    unit: "F1 / F2 / F3",
    desc: "Fascia oraria ARERA corrente.",
  },
];

const apexYaml = `type: custom:apexcharts-card
header:
  title: Prezzo zonale oggi e domani
  show: true
graph_span: 48h
span:
  start: day
now:
  show: true
  label: Adesso
series:
  - entity: sensor.kilowatt_e_banane_nord_prezzo_zonale
    name: Oggi
    unit: €/kWh
    type: column
    data_generator: |
      return entity.attributes.today_slots.map(s => [new Date(s.start).getTime(), s.eur_kwh]);
  - entity: sensor.kilowatt_e_banane_nord_prezzo_zonale
    name: Domani
    unit: €/kWh
    type: column
    data_generator: |
      return entity.attributes.tomorrow_slots.map(s => [new Date(s.start).getTime(), s.eur_kwh]);`;

const curlExample = `curl "${apiUrl}?zone=NORD&cliente=domestico_residente&potenza_kw=3"`;

export default function HomeAssistantPage() {
  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <p className="text-sm font-medium text-neutral-500 dark:text-neutral-400">Home Assistant</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
            Costo reale del kWh e prezzi a 15 minuti su Home Assistant
          </h1>
          <div className={`${bodyClass} sm:text-lg`}>
            <p>
              La Dashboard Energia di Home Assistant sa quanti kWh consumi (Shelly, pinze,
              inverter), ma per trasformarli in euro le serve il prezzo reale del kWh. Il solo
              PUN è meno della metà della bolletta: mancano perdite di rete, dispacciamento,
              trasporto, oneri di sistema, accise e IVA.
            </p>
            <p>
              Con l&apos;integrazione gratuita di kilowatt e banane inserisci solo i parametri
              commerciali del tuo contratto, presi dalla bolletta. Tutte le componenti regolate
              ARERA arrivano da noi, aggiornate ogni notte, insieme ai prezzi zonali del giorno
              prima a 15 minuti di oggi e domani. Nessuna API key e nessun dato personale inviato:
              il calcolo avviene dentro Home Assistant.
            </p>
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <a href={repoUrl} target="_blank" rel="noopener noreferrer" className={buttonPrimary}>
              Installa con HACS (GitHub)
            </a>
            <a href={`${apiUrl}?zone=NORD`} className={buttonSecondary}>
              Vedi l&apos;API pubblica
            </a>
          </div>

          <h2 className={h2Class}>Installazione in 3 passi (HACS)</h2>
          <ol className="mt-4 list-decimal space-y-3 pl-5 text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
            <li>
              In HACS apri il menu ⋮ in alto a destra →{" "}
              <strong className="font-medium text-foreground">Repository personalizzati</strong>{". "}
              Repository:{" "}
              <a href={repoUrl} className={`${linkClass} break-all font-mono text-sm`}>
                {repoUrl}
              </a>
              , categoria <strong className="font-medium text-foreground">Integrazione</strong> → Aggiungi.
              Poi cerca <strong className="font-medium text-foreground">Kilowatt e Banane</strong> e installa.
            </li>
            <li>
              Riavvia Home Assistant e vai in{" "}
              <strong className="font-medium text-foreground">
                Impostazioni → Dispositivi e servizi → Aggiungi integrazione → Kilowatt e Banane
              </strong>{"."}
            </li>
            <li>
              Scegli zona di mercato, tipo di cliente e potenza impegnata. Se vuoi, inserisci il
              codice offerta ARERA per precompilare i parametri. Nel passo successivo scegli il tipo
              di tariffa e inserisci i parametri del tuo contratto presi dalla bolletta (prezzo
              fisso monorario o F1/F2/F3, oppure spread, più la quota fissa del venditore). Se hai
              una tariffa indicizzata al PUN puoi collegare un sensore PUN già presente in Home
              Assistant (per esempio quello di <span className={codeClass}>pun_sensor</span>).
            </li>
          </ol>
          <div className={bodyClass}>
            <p>
              Non serve trovare la tua offerta in un elenco: se il codice non c&apos;è (contratto
              vecchio, Servizio a Tutele Graduali, Maggior Tutela), inserisci i parametri a mano.
              Funziona per qualsiasi contratto. Tutti i parametri si possono modificare dopo da{" "}
              <strong className="font-medium text-foreground">Configura</strong> sulla scheda
              dell&apos;integrazione. Installazione manuale: copia la cartella{" "}
              <span className={codeClass}>custom_components/kilowattebanane</span> in{" "}
              <span className={codeClass}>config/custom_components/</span> e riavvia.
            </p>
            <p>
              <strong className="font-medium text-foreground">Tariffa indicizzata al PUN.</strong>{" "}
              kilowatt e banane non ridistribuisce il PUN Index del GME. Con{" "}
              <em>Variabile: sensore PUN esterno + spread</em> il costo reale usa il valore del tuo
              sensore PUN (accetta €/kWh, €/MWh o c€/kWh). Con{" "}
              <em>Variabile: prezzo zonale + spread</em> usa il prezzo zonale day-ahead della tua
              zona come approssimazione del PUN. Il prezzo zonale è invece quello giusto per chi
              vende l&apos;energia del fotovoltaico al prezzo zonale (ritiro dedicato).
            </p>
          </div>

          <h2 className={h2Class}>I 6 sensori inclusi</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={thClass}>Sensore</th>
                  <th className={thClass}>Unità</th>
                  <th className={thClass}>Descrizione</th>
                </tr>
              </thead>
              <tbody>
                {sensors.map((s) => (
                  <tr key={s.key}>
                    <td className={tdClass}>
                      <span className="font-medium text-foreground">{s.name}</span>
                      <br />
                      <span className="font-mono text-xs">{s.key}</span>
                    </td>
                    <td className={`${tdClass} whitespace-nowrap`}>{s.unit}</td>
                    <td className={tdClass}>{s.desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={bodyClass}>
            <p>
              È il costo marginale del kWh: le quote fisse sono nel sensore dedicato. L&apos;eventuale
              esenzione accise per i residenti fino a 3 kW non viene applicata al singolo kWh.
            </p>
            <p>
              <strong className="font-medium text-foreground">Dashboard Energia:</strong> vai in{" "}
              <strong className="font-medium text-foreground">Impostazioni → Dashboard → Energia</strong>{". "}
              Nella sezione <strong className="font-medium text-foreground">Rete elettrica</strong>, sul
              consumo dalla rete, scegli{" "}
              <strong className="font-medium text-foreground">
                Usa un&apos;entità che monitora il prezzo corrente
              </strong>{" "}
              e seleziona <strong className="font-medium text-foreground">Costo reale attuale</strong>.
            </p>
          </div>

          <h2 className={h2Class}>Grafico dei prezzi di domani (15 minuti)</h2>
          <div className={bodyClass}>
            <p>
              Con{" "}
              <a
                href="https://github.com/RomRider/apexcharts-card"
                target="_blank"
                rel="noopener noreferrer"
                className={linkClass}
              >
                apexcharts-card
              </a>{" "}
              (HACS) puoi vedere i prezzi zonali a 15 minuti di oggi e domani presi dagli attributi{" "}
              <span className={codeClass}>today_slots</span> e{" "}
              <span className={codeClass}>tomorrow_slots</span> del sensore{" "}
              <strong className="font-medium text-foreground">Prezzo zonale</strong>:
            </p>
          </div>
          <pre className={preClass}>{apexYaml}</pre>
          <div className={bodyClass}>
            <p>
              Sostituisci l&apos;entity_id con quello del tuo sensore Prezzo zonale. I prezzi di
              domani sono pubblicati nel pomeriggio: prima{" "}
              <span className={codeClass}>tomorrow_available</span> è{" "}
              <span className={codeClass}>false</span> e la lista è vuota.
            </p>
            <p>
              Con i prezzi di domani puoi scrivere automazioni per batteria domestica, ricarica
              dell&apos;auto, pompa di calore o lavatrice nelle ore più convenienti, oppure decidere
              quando conviene vendere in rete l&apos;energia del fotovoltaico invece di accumularla.
            </p>
          </div>

          <h2 className={h2Class}>Collega anche l&apos;MCP di kilowatt e banane</h2>
          <div className={bodyClass}>
            <p>
              Oltre ai sensori, kilowatt e banane espone un server MCP con i dati di offerte luce,
              prezzi e mercato. Collegandolo a Home Assistant Assist, a Claude o a ChatGPT puoi fare
              domande a voce o in chat. In due minuti:
            </p>
          </div>
          <ol className="mt-4 list-decimal space-y-3 pl-5 text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
            <li>
              In Home Assistant vai in{" "}
              <strong className="font-medium text-foreground">
                Impostazioni → Dispositivi e servizi → Aggiungi integrazione
              </strong>{" "}
              e cerca <strong className="font-medium text-foreground">Model Context Protocol</strong>.
            </li>
            <li>
              Come URL del server inserisci{" "}
              <a href={mcpUrl} className={`${linkClass} break-all font-mono text-sm`}>
                {mcpUrl}
              </a>
              .
            </li>
            <li>
              In <strong className="font-medium text-foreground">Impostazioni → Assistenti vocali</strong>,
              apri il tuo assistente e attiva{" "}
              <strong className="font-medium text-foreground">Model Context Protocol</strong> tra gli
              strumenti LLM.
            </li>
          </ol>
          <div className={bodyClass}>
            <p>
              In alternativa puoi collegare lo stesso URL a Claude (connettori personalizzati), a
              ChatGPT o ad altri client MCP: trovi le istruzioni nella pagina{" "}
              <Link href="/mcp" className={linkClass}>
                Assistenti AI
              </Link>
              .
            </p>
            <p>Esempi di domande:</p>
          </div>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
            <li>«Con i miei consumi quanto pago davvero al kWh?»</li>
            <li>«Quando conviene far partire lavatrice o ricarica auto domani?»</li>
            <li>«Ci sono offerte luce più convenienti della mia?»</li>
          </ul>

          <h2 className={h2Class}>API pubblica /api/ha/electricity</h2>
          <div className={bodyClass}>
            <p>
              Per sensori REST, script o altre integrazioni, lo stesso endpoint usato
              dall&apos;integrazione risponde in JSON senza API key. È gratuito e messo in cache.
              Fornisce le componenti regolate ARERA e i prezzi zonali day-ahead di ENTSO-E / Energy-Charts,
              non il PUN nazionale.
            </p>
            <p>
              <a href={apiUrl} className={`${linkClass} break-all font-mono text-sm`}>
                {apiUrl}
              </a>
            </p>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={thClass}>Parametro</th>
                  <th className={thClass}>Valori</th>
                  <th className={thClass}>Default</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className={tdClass}>
                    <span className={codeClass}>zone</span>
                  </td>
                  <td className={tdClass}>
                    <span className={codeClass}>NORD</span>, <span className={codeClass}>CNOR</span>,{" "}
                    <span className={codeClass}>CSUD</span>, <span className={codeClass}>SUD</span>,{" "}
                    <span className={codeClass}>SICI</span>, <span className={codeClass}>SARD</span>,{" "}
                    <span className={codeClass}>CALA</span>
                  </td>
                  <td className={tdClass}>
                    <span className={codeClass}>NORD</span>
                  </td>
                </tr>
                <tr>
                  <td className={tdClass}>
                    <span className={codeClass}>cliente</span>
                  </td>
                  <td className={tdClass}>
                    <span className={codeClass}>domestico_residente</span>,{" "}
                    <span className={codeClass}>domestico_non_residente</span>,{" "}
                    <span className={codeClass}>non_domestico</span>
                  </td>
                  <td className={tdClass}>
                    <span className={codeClass}>domestico_residente</span>
                  </td>
                </tr>
                <tr>
                  <td className={tdClass}>
                    <span className={codeClass}>potenza_kw</span>
                  </td>
                  <td className={tdClass}>Potenza impegnata in kW</td>
                  <td className={tdClass}>3</td>
                </tr>
                <tr>
                  <td className={tdClass}>
                    <span className={codeClass}>cod_offerta</span>
                  </td>
                  <td className={tdClass}>
                    Facoltativo. Codice offerta ARERA: se l&apos;offerta è attiva sul Portale
                    Offerte, la risposta include i suoi parametri commerciali.
                  </td>
                  <td className={tdClass}>nessuno</td>
                </tr>
              </tbody>
            </table>
          </div>
          <pre className={preClass}>{curlExample}</pre>
          <div className={bodyClass}>
            <p>
              La risposta contiene <span className={codeClass}>regulated</span> (dispacciamento{" "}
              <span className={codeClass}>cdisp_per_kwh</span> e{" "}
              <span className={codeClass}>dispbt_eur_year</span>, rete, oneri, accisa, IVA, perdite
              di rete <span className={codeClass}>lambda</span>, con note sul calcolo),{" "}
              <span className={codeClass}>fascia_now</span> e{" "}
              <span className={codeClass}>prices</span> con gli slot a 15 minuti di oggi e domani
              della zona scelta. Solo energia elettrica: il gas non è incluso.
            </p>
            <p>
              Codice, segnalazioni e dettagli sul calcolo:{" "}
              <a href={repoUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
                repository GitHub dell&apos;integrazione
              </a>
              .
            </p>
          </div>
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
