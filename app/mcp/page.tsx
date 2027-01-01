import type { Metadata } from "next";
import Link from "next/link";
import { AiConnectBanner } from "@/components/AiConnectBanner";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { directSiteUrl, publicSiteUrl } from "@/lib/app-url";

const endpoint = `${directSiteUrl()}/api/mcp`;

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Assistenti AI",
  description:
    "Collega Claude, ChatGPT o un altro client MCP a kilowatt e banane: prezzi day-ahead, offerte luce più convenienti per CAP e avvisi quando esce un'offerta migliore.",
  alternates: { canonical: `${publicSiteUrl()}/mcp` },
};

const configExample = `{
  "mcpServers": {
    "kilowattebanane": {
      "type": "http",
      "url": "${endpoint}"
    }
  }
}`;

export default function McpPage() {
  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Assistenti AI</h1>
          <AiConnectBanner className="mt-6" />
          <div className="mt-6 space-y-4 text-pretty text-base leading-relaxed text-neutral-600 sm:text-lg dark:text-neutral-400">
            <p>
              Un assistente può leggere gli stessi prezzi day-ahead della home, trovare le offerte
              luce più convenienti per un CAP, impostare un avviso quando ne esce una migliore e iscrivere
              una persona alla mail quotidiana. Il protocollo è MCP su HTTP, revisione 2026-07-28.
              Lo stesso indirizzo risponde anche ai client stateless del 2025.
            </p>
            <p>Endpoint, senza chiave per la lettura:</p>
            <p>
              <a className="font-mono text-sm text-foreground underline" href={endpoint}>
                {endpoint}
              </a>
            </p>
            <p>
              Disponibile anche su{" "}
              <a
                className="inline-flex items-center gap-2 align-middle text-foreground underline"
                href="https://glama.ai/mcp/connectors/it.kilowattebanane/kilowattebanane"
              >
                Glama
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="https://glama.ai/mcp/connectors/it.kilowattebanane/kilowattebanane/badges/score.svg"
                  alt="Punteggio Glama del server MCP Kilowatt e Banane"
                  height={20}
                  className="inline-block h-5 w-auto"
                />
              </a>
              .
            </p>
            <p>
              I prezzi sono l&apos;ingrosso elettrico in c€/kWh (1 c€/kWh = 10 €/MWh), per zona
              e per il tipo di contratto della home: fasce, bioraria, monoraria o dinamica. Non
              sono la bolletta, il gas o il PSV, e non sono il PUN (la media nazionale ponderata sui consumi): sono i prezzi zonali su cui si basa. Se un giorno non c&apos;è, l&apos;assistente
              non deve inventarlo.
            </p>
            <p>
              L&apos;iscrizione non parte dal primo messaggio. Se l&apos;indirizzo può ricevere
              posta, arriva lo stesso codice usato sul sito. Il passo successivo iscrive solo se
              la persona legge quel codice. La risposta non dice se l&apos;indirizzo è già iscritto.
            </p>
          </div>

          <h2 className="mt-10 text-xl font-semibold tracking-tight">Come collegarlo</h2>
          <div className="mt-4 space-y-4 text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
            <p>
              In Claude, aggiungi un connettore personalizzato con l&apos;URL qui sopra e scegli
              l&apos;accesso senza login. I menu si spostano: se non trovi «Customize → Connectors»,
              segui{" "}
              <a
                className="text-foreground underline"
                href="https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp"
              >
                la guida di Anthropic
              </a>
              .
            </p>
            <p>
              In ChatGPT, da Plugins aggiungi un server MCP personalizzato, incolla l&apos;URL e
              lascia l&apos;autenticazione vuota. La documentazione OpenAI descrive le azioni
              complete per i piani Business, Enterprise ed Edu; un piano che ammette solo la
              lettura userà i due strumenti dei prezzi. Controlla{" "}
              <a
                className="text-foreground underline"
                href="https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt"
              >
                la pagina OpenAI
              </a>{" "}
              perché i piani cambiano.
            </p>
            <p>Esempio per un client che accetta questo formato. Non è un formato universale.</p>
          </div>
          <pre className="mt-4 overflow-x-auto rounded-lg bg-neutral-100 p-4 text-sm leading-relaxed text-foreground dark:bg-neutral-900">
            {configExample}
          </pre>

          <h2 className="mt-10 text-xl font-semibold tracking-tight">Strumenti</h2>
          <ul className="mt-4 list-disc space-y-2 pl-5 text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
            <li>
              <span className="font-mono text-sm text-foreground">get_day_ahead_prices</span>
              {" — "}prezzo di un giorno, per zona o regione e tipo di contratto.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">get_day_ahead_history</span>
              {" — "}storico giornaliero recente, in c€/kWh.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">get_italy_generation_mix</span>
              {" — "}mix elettrico italiano di un giorno, con l&apos;ora più pulita.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">get_italy_generation_period</span>
              {" — "}rinnovabili e fossili su un periodo, in GWh.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">get_consumption_windows</span>
              {" — "}quando consumare, per zona, tariffa e profilo.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">find_best_electricity_offers</span>
              {" — "}offerte luce più convenienti, anche con pochi dati (consumo per fascia o annuo, potenza, residenza, CAP e distribuzione mensile dei consumi sono opzionali, con default dichiarati), con spesa
              annua stimata IVA inclusa, struttura dei costi in €/anno (Energia = prezzo energia +
              quota fissa venditore + dispacciamento; Rete e contatore; Oneri di sistema; Accise; IVA
              10%; Sconti/bonus) con totale IVA inclusa (per le imprese IVA esclusa, con il totale IVA 22% inclusa a parte), la durata delle condizioni economiche (conditions_duration_months) e la scadenza della finestra di sottoscrizione (subscribable_until, days_left, expiring_soon). Fonte: Portale Offerte.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">create_electricity_forecast</span>
              {" — "}Stima Luce by Kilowatt e Banane: previsione di flusso energetico (kWh) e flusso di cassa (€)
              dal mese di attivazione reale. Consiglia 12 mesi, massimo 24. Di default confronta il contratto attuale con le 3 offerte più economiche; se preferred_price_type è impostato include anche il fisso e il variabile più economici. price_type resta un filtro rigido. preferred_price_type è una preferenza, con price_type_tolerance_eur facoltativa. min_fixed_duration_months e avoid_early_termination_fee escludono le offerte di mercato che non rispettano il vincolo; un&apos;offerta elencata a mano resta nel confronto, segnalata. L&apos;assenza della condizione di recesso non dimostra che non ci siano oneri. La lista confrontata appartiene all&apos;agente: al massimo 10 offerte del Portale Offerte, sommando suggerimenti e codici, perché la piattaforma ne aggiorna i dati. Le offerte personalizzate non contano in quei 10 e hanno un tetto di 50; la piattaforma non ne aggiorna le condizioni. Per una copia congelata di un&apos;offerta del Portale, inserirla come offerta personalizzata. Il contratto attuale non conta. Si possono aggiungere codici, offerte personalizzate o altri suggerimenti. Il contratto in evidenza è scelto in automatico. Si possono salvare fino a 20 note «Tieni presente che» per offerta, ciascuna fino a 2000 caratteri. method_note, estimate_notes e preference_notes sono testi brevi facoltativi, visibili solo sulle pagine private.
              Le variabili sono una previsione sulla curva futures, con intervallo.
              Il percorso principale è l&apos;account di Stima Luce: da collegati la stima si salva in privato, con link <span className="font-mono text-sm">/stima-luce/f/&lt;forecast_id&gt;</span>.
              Senza accesso resta anonima, con pagina condivisibile <span className="font-mono text-sm">/stima-luce/&lt;id&gt;</span>; il vecchio promemoria via email resta disponibile.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">list_electricity_forecasts</span>
              {" — "}elenca le stime private dell&apos;account: etichetta, ultima stima, prossimo aggiornamento e link privato. Richiede l&apos;accesso.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">get_electricity_forecast</span>
              {" — "}legge una stima privata con gli stessi campi di <span className="font-mono text-sm">create_electricity_forecast</span>, i parametri salvati, la cronologia e le notifiche attive. Se ce ne sono diverse e manca <span className="font-mono text-sm">forecast_id</span>, chiede quale. Richiede l&apos;accesso.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">update_electricity_forecast</span>
              {" — "}aggiorna una stima dell&apos;account: kWh del mese di calendario precedente, altri parametri della stima, offerte confrontate, contratto scelto, note e etichetta <span className="font-mono text-sm">forecast_name</span>. <span className="font-mono text-sm">last_month_kwh</span> è facoltativo se c&apos;è un&apos;altra modifica. Dopo l&apos;aggiornamento rivedi le note «Tieni presente che». La versione precedente resta nella cronologia. Richiede l&apos;accesso.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">delete_electricity_forecast</span>
              {" — "}elimina una stima dell&apos;account solo con <span className="font-mono text-sm">confirm: true</span>. Richiede l&apos;accesso.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">manage_electricity_forecast_notifications</span>
              {" — "}aggiunge o toglie promemoria, offerte seguite, la soglia se la stima cambia, e i canali email o webhook. Si può seguire qualsiasi offerta presente nella stima. Il promemoria predefinito è l&apos;aggiornamento periodico: toglierlo ferma quell&apos;aggiornamento. Gli avvisi dello stesso giorno arrivano in una sola email o webhook. L&apos;elenco attivo si legge anche con <span className="font-mono text-sm">get_electricity_forecast</span>. Richiede l&apos;accesso.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">get_offer_details</span>
              {" — "}scheda completa di un&apos;offerta dal codice: tutti i dati ufficiali del Portale
              Offerte (descrizione, condizioni, penali, componenti di prezzo, sconti con testo originale)
              separati dai nostri calcoli, con la durata delle condizioni economiche (price_lock) e la scadenza della finestra di sottoscrizione (subscription_window). Ogni campo porta un tag di provenienza impostato dal server (testo_ufficiale, interpretazione_kwb, calcolo_kwb, stimato), così l&apos;assistente distingue il testo del venditore dalla nostra lettura.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">subscribe_offer_alerts</span>
              {" — "}avviso quando esce un&apos;offerta migliore della tua (default: −10% e più
              economica in tutti i 9 scenari di consumo e PUN), un&apos;offerta che rispetta le tue
              condizioni (nome, venditore, prezzo fisso, verde, durata, spesa…) o quando il PUN
              scende sotto una soglia. Bastano CAP e profilo di consumo. Controllo una volta al
              giorno; webhook firmato o email facoltativi (l&apos;email si conferma con un codice);
              scade dopo 6 mesi.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">check_offer_alerts</span>
              {" — "}scarica i nuovi risultati degli avvisi.{" "}
              <span className="font-mono text-sm text-foreground">list_offer_alerts</span> e{" "}
              <span className="font-mono text-sm text-foreground">unsubscribe_offer_alerts</span>
              {" "}li elencano, rinnovano e cancellano.{" "}
              <span className="font-mono text-sm text-foreground">verify_offer_alert_email</span>
              {" "}attiva l&apos;email con il codice ricevuto.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">get_ready_answers</span>
              {" — "}risposte pronte, ricalcolate ogni notte, alle domande frequenti sulle offerte luce
              (la più conveniente oggi per profilo, fisso o variabile, conviene Enel, Octopus, Edison, A2A, Hera, Iren o Plenitude, quando usare la lavatrice domani): gli stessi
              dati delle pagine <Link className="text-foreground underline" href="/domande">Domande frequenti</Link>.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">request_daily_price_email</span>
              {" — "}invia il codice. Non iscrive.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">verify_daily_price_email</span>
              {" — "}iscrive solo con il codice letto dalla persona.
            </li>
            <li>
              <span className="font-mono text-sm text-foreground">send_feedback</span>
              {" — "}Aiutaci a migliorare: un agente AI segnala al team dati sbagliati, calcoli
              che sembrano errati, output confusi, strumenti mancanti o bug. Niente dati personali.
            </li>
          </ul>
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
