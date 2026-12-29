import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { publicSiteUrl } from "@/lib/app-url";

export const metadata: Metadata = {
  title: "Privacy",
  description:
    "Informativa privacy di kilowatt e banane: quali dati raccogliamo, perché, per quanto tempo e come esercitare i tuoi diritti.",
  alternates: { canonical: `${publicSiteUrl()}/privacy` },
};

const CONTACT_EMAIL = "oloapiccoli@gmail.com";

const linkClass =
  "text-foreground underline decoration-neutral-300 underline-offset-2 hover:decoration-neutral-500 dark:decoration-neutral-700 dark:hover:decoration-neutral-500";

export default function PrivacyPage() {
  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Privacy</h1>
          <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">
            Ultimo aggiornamento: 29 dicembre 2026
          </p>

          <div className="mt-6 space-y-4 text-pretty text-base leading-relaxed text-neutral-600 sm:text-lg dark:text-neutral-400">
            <p>
              Questa informativa descrive come kilowatt e banane tratta i dati
              personali di chi usa il sito, la mail quotidiana, le richieste di
              iscrizione a una comunità energetica, Anno Luce e il server MCP
              per gli assistenti AI.
            </p>
            <p>
              Il sito e la mail quotidiana restano gratuiti. Non vendiamo
              energia. I{" "}
              <Link href="/termini" className={linkClass}>
                termini e condizioni
              </Link>{" "}
              restano quelli pubblicati a parte.
            </p>
          </div>

          <Section title="Titolare del trattamento">
            <p>
              Il titolare è kilowatt e banane, il servizio pubblicato su
              kilowattebanane.it. Per domande, richieste sui dati o
              cancellazioni scrivi a{" "}
              <a href={`mailto:${CONTACT_EMAIL}`} className={linkClass}>
                {CONTACT_EMAIL}
              </a>
              , lo stesso indirizzo indicato nel piè di pagina.
            </p>
          </Section>

          <Section title="Quali dati trattiamo">
            <p>Raccogliamo solo i dati che servono al servizio che chiedi.</p>
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <strong className="font-medium text-foreground">Mail quotidiana.</strong>{" "}
                Email, regione, zona di mercato e tipo di contratto (fasce,
                bioraria, monoraria o dinamica). Prima dell’iscrizione
                conserviamo anche il codice di conferma, in forma cifrata, e i
                tentativi.
              </li>
              <li>
                <strong className="font-medium text-foreground">Avvisi sulle offerte.</strong>{" "}
                CAP, profilo di consumo, criteri dell’avviso, token di gestione
                (salvato come impronta), eventuale URL di webhook e, se la
                chiedi, l’email da confermare con un codice.
              </li>
              <li>
                <strong className="font-medium text-foreground">Richiesta CER.</strong>{" "}
                Email, eventuale POD, cabina primaria, ruolo (consumatore o
                produttore), se sei privato o azienda, dati dell’impianto se sei
                produttore, e le CER o la lista d’attesa che hai scelto.
              </li>
              <li>
                <strong className="font-medium text-foreground">Ricerca POD o cabina.</strong>{" "}
                Il codice che inserisci viene inviato ai servizi di mappa del
                GSE per trovare la cabina e le comunità. Quella ricerca, da
                sola, non viene salvata sul nostro database.
              </li>
              <li>
                <strong className="font-medium text-foreground">Anno Luce senza account.</strong>{" "}
                La stima usa consumi, potenza, CAP, profilo e offerta attuale.
                La pagina pubblica della stima non contiene email. Se chiedi i
                promemoria mensili, conserviamo l’email dopo la conferma.
              </li>
              <li>
                <strong className="font-medium text-foreground">Account Anno Luce.</strong>{" "}
                Email e password, oppure una passkey. Supabase Auth gestisce
                l’accesso. Conserviamo le stime private, la cronologia, le
                impostazioni di aggiornamento, l’eventuale webhook e il link di
                condivisione se lo crei.
              </li>
              <li>
                <strong className="font-medium text-foreground">Assistenti collegati.</strong>{" "}
                Se autorizzi un assistente, restano il consenso OAuth, il nome
                del client e l’accesso alle stime private e all’email
                dell’account.
              </li>
              <li>
                <strong className="font-medium text-foreground">Feedback MCP.</strong>{" "}
                Categoria, messaggio, eventuale strumento, codice offerta, CAP e
                nome dell’app. Il tool chiede di non inserire dati personali.
              </li>
              <li>
                <strong className="font-medium text-foreground">Uso del server MCP.</strong>{" "}
                Per ogni richiesta registriamo metodo, strumento, esito, durata,
                paese, nome del client, user agent abbreviato e argomenti
                ripuliti. Email, URL e token vengono mascherati. L’indirizzo IP
                non viene salvato: serve solo a un’impronta giornaliera e al
                limite di richieste in memoria.
              </li>
              <li>
                <strong className="font-medium text-foreground">Lezioni.</strong>{" "}
                Un identificativo di sessione creato nel browser, la slide
                vista e le interazioni con quella slide.
              </li>
              <li>
                <strong className="font-medium text-foreground">Posta e consegne.</strong>{" "}
                Resend ci comunica bounce, reclami e soppressioni. Conserviamo
                l’esito di invio della mail quotidiana e gli eventi del webhook
                di Resend.
              </li>
              <li>
                <strong className="font-medium text-foreground">Preferenze sul dispositivo.</strong>{" "}
                Regione, tipo di bolletta, CAP e filtri delle offerte restano
                nel browser, in cookie tecnici o in memoria locale.
              </li>
            </ul>
            <p>
              Quando visiti il sito, l’hosting riceve i dati tecnici della
              richiesta, come indirizzo IP, user agent e URL. Non usiamo
              strumenti di analytics pubblicitari e non vendiamo i dati.
            </p>
          </Section>

          <Section title="Perché li trattiamo e su quale base">
            <ul className="list-disc space-y-2 pl-5">
              <li>
                Mail quotidiana, avvisi e promemoria Anno Luce: consenso, che
                dai confermando l’email o creando l’avviso. Puoi ritirarlo in
                qualsiasi momento.
              </li>
              <li>
                Richiesta di iscrizione a una CER: misure precontrattuali
                chieste da te, per registrare la domanda e mandarti la
                conferma.
              </li>
              <li>
                Account Anno Luce, passkey e stime salvate: esecuzione del
                servizio che chiedi quando ti registri.
              </li>
              <li>
                Collegamento di un assistente AI: consenso, dato nella pagina
                di autorizzazione.
              </li>
              <li>
                Sicurezza, limiti di richiesta, log MCP, soppressione dopo
                bounce o reclamo, miglioramento del servizio e lettura del
                feedback: legittimo interesse a far funzionare il sito e a
                non scrivere a chi non vuole o non può ricevere posta.
              </li>
              <li>
                Cookie e memoria locale necessari: servono a ricordare le
                preferenze e a tenere aperta la sessione. Non usiamo cookie
                di profilazione.
              </li>
            </ul>
          </Section>

          <Section title="A chi comunichiamo i dati">
            <p>
              I dati restano sul servizio e sui fornitori che lo fanno
              funzionare. Non li vendiamo.
            </p>
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <strong className="font-medium text-foreground">Vercel</strong> ospita il
                sito e le funzioni. La regione configurata è Dublino; la
                ricerca POD usa anche Francoforte.
              </li>
              <li>
                <strong className="font-medium text-foreground">Supabase</strong> conserva
                database e autenticazione, comprese password, passkey e
                consensi OAuth.
              </li>
              <li>
                <strong className="font-medium text-foreground">Resend</strong> invia le
                email e ci segnala bounce e reclami.
              </li>
              <li>
                <strong className="font-medium text-foreground">YouTube / Google</strong>{" "}
                fornisce i video incorporati. Il lettore parte da
                youtube-nocookie.com; sulla pagina Anno Luce viene caricata
                anche l’API del player da youtube.com.
              </li>
              <li>
                <strong className="font-medium text-foreground">GSE</strong> e i servizi
                ArcGIS collegati alle mappe GSE ricevono il POD o il codice
                cabina quando fai quella ricerca.
              </li>
              <li>
                Se imposti un webhook, i risultati dell’avviso o
                l’aggiornamento Anno Luce vengono inviati all’indirizzo HTTPS
                che hai indicato.
              </li>
              <li>
                Se colleghi un assistente, quell’assistente riceve i dati
                dell’account che hai autorizzato, secondo le regole del suo
                fornitore.
              </li>
            </ul>
            <p>
              Il codice del sito non inoltra in automatico la richiesta CER
              alla comunità. I termini dicono che i dati servono a completare
              l’iscrizione e a metterti in contatto con la comunità: se questo
              contatto avviene, lo gestiamo a partire dalla richiesta salvata.
            </p>
            <p>
              Nella pagina di una campagna CER compare un modulo di iscrizione
              digitale con email e password. Inviare quel modulo, oggi, non
              registra un account e non salva quei campi sul server.
            </p>
          </Section>

          <Section title="Trasferimenti fuori dallo Spazio economico europeo">
            <p>
              Vercel, Supabase, Resend e Google sono società che possono
              trattare dati anche fuori dallo Spazio economico europeo, o
              tramite infrastrutture in più paesi. Il codice del sito non
              documenta la regione del progetto Supabase né le clausole
              contrattuali di ciascun fornitore. Dove un trasferimento avviene,
              si applicano le garanzie previste dal GDPR e quelle messe a
              disposizione dal fornitore.
            </p>
          </Section>

          <Section title="Per quanto tempo li conserviamo">
            <ul className="list-disc space-y-2 pl-5">
              <li>
                Codice di conferma della mail quotidiana, della CER e degli
                avvisi: scade dopo 10 minuti. I codici Anno Luce di
                collegamento scadono dopo 20 minuti; quelli di aggiornamento
                dopo 7 giorni.
              </li>
              <li>
                Email di un avviso mai confermata: viene cancellata dopo 24
                ore. Lo stesso vale per l’email di un promemoria Anno Luce
                mai confermato.
              </li>
              <li>
                Avvisi sulle offerte: scadono dopo 180 giorni, salvo rinnovo.
                L’email viene tolta alla scadenza. L’avviso resta in archivio
                per altri 30 giorni e poi viene cancellato. I risultati già
                letti o consegnati si cancellano dopo 90 giorni.
              </li>
              <li>
                Stima Anno Luce una tantum: la pagina resta disponibile per
                30 giorni. Con un promemoria confermato, l’ultima pagina
                resta raggiungibile finché il promemoria è attivo.
              </li>
              <li>
                Stime salvate sull’account: le versioni restano nella
                cronologia. Il codice tiene aperta la pagina della versione
                per 3650 giorni.
              </li>
              <li>
                Log MCP grezzi: 90 giorni, poi vengono cancellati. I totali
                giornalieri aggregati restano, senza il dettaglio della
                singola chiamata.
              </li>
              <li>
                Cookie di preferenza regione e tipo di bolletta: 365 giorni.
                Il cookie che prova la conferma email della richiesta CER
                dura 2 ore.
              </li>
            </ul>
            <p>
              Dove il codice non fissa una scadenza, i dati restano finché
              non li cancelli tu o non ci chiedi di cancellarli. Rientrano
              in questo caso: l’iscrizione alla mail quotidiana anche dopo
              l’annullo (l’indirizzo resta segnato come disiscritto), le
              richieste CER, il feedback, gli eventi delle lezioni, gli
              account Anno Luce e le relative stime, i consensi OAuth, le
              soppressioni dopo bounce o reclamo, i registri di invio della
              mail quotidiana e gli eventi del webhook Resend.
            </p>
          </Section>

          <Section title="I tuoi diritti">
            <p>
              Puoi chiedere accesso, rettifica, cancellazione, limitazione,
              portabilità e opposizione, e puoi ritirare il consenso quando
              il trattamento si basa su di esso. Il ritiro non toglie
              validità a quanto già fatto prima.
            </p>
            <p>Alcune azioni le puoi fare da solo:</p>
            <ul className="list-disc space-y-2 pl-5">
              <li>
                Mail quotidiana: link di annullo in fondo a ogni messaggio.
              </li>
              <li>
                Avvisi: cancellazione dal token, dal link nelle email o nel
                webhook.
              </li>
              <li>
                Promemoria Anno Luce senza account: link di disiscrizione
                nella mail. L’email viene tolta; la pagina del risultato
                resta per 30 giorni.
              </li>
              <li>
                Account Anno Luce: dal profilo puoi cambiare password,
                togliere una passkey e disconnettere un assistente.
              </li>
            </ul>
            <p>
              Per il resto, e per cancellare un account o una richiesta CER,
              scrivi a{" "}
              <a href={`mailto:${CONTACT_EMAIL}`} className={linkClass}>
                {CONTACT_EMAIL}
              </a>
              . Il sito oggi non ha un pulsante per cancellare l’account
              Anno Luce.
            </p>
            <p>
              Hai anche il diritto di proporre reclamo al Garante per la
              protezione dei dati personali,{" "}
              <a
                href="https://www.garanteprivacy.it"
                className={linkClass}
                target="_blank"
                rel="noopener noreferrer"
              >
                www.garanteprivacy.it
              </a>
              .
            </p>
          </Section>

          <Section title="Cookie e memoria del browser">
            <p>
              Usiamo cookie e memoria locale tecnici. Non c’è un banner
              perché non usiamo cookie di profilazione o di pubblicità.
            </p>
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <span className="font-mono text-sm text-foreground">kwb-regione</span> e{" "}
                <span className="font-mono text-sm text-foreground">kwb-bolletta</span>:
                ricordano regione e tipo di contratto, per 365 giorni. Gli
                stessi valori possono stare anche in memoria locale.
              </li>
              <li>
                Memoria locale per CAP, filtri delle offerte, consumo
                indicato nel confronto e sessione delle lezioni.
              </li>
              <li>
                Cookie di sessione di Supabase Auth, solo sulle pagine Anno
                Luce e sulle relative API, per tenerti collegato.
              </li>
              <li>
                <span className="font-mono text-sm text-foreground">cer_signup_proof</span>:
                cookie tecnico, httpOnly, che prova la conferma dell’email
                durante la richiesta CER. Dura 2 ore.
              </li>
            </ul>
            <p>
              I video incorporati usano youtube-nocookie.com. YouTube può
              comunque ricevere dati tecnici quando il player si carica o
              parte, secondo le regole di Google. Il collegamento in fondo
              al sito verso la community YouTube apre YouTube in una nuova
              scheda.
            </p>
          </Section>

          <Section title="Server MCP e assistenti AI">
            <p>
              Il server MCP su{" "}
              <span className="font-mono text-sm text-foreground">/api/mcp</span> permette
              a Claude, ChatGPT e ad altri client di leggere prezzi, mix,
              offerte e di usare gli stessi servizi del sito. Le istruzioni
              sono nella pagina{" "}
              <Link href="/mcp" className={linkClass}>
                Assistenti AI
              </Link>
              .
            </p>
            <p>
              Gli strumenti di lettura non chiedono un account. Se un
              assistente iscrive qualcuno alla mail quotidiana o a un
              avviso, vale la stessa conferma usata sul sito: prima arriva
              un codice, e senza quel codice non iscriviamo.
            </p>
            <p>
              Gli strumenti delle stime private Anno Luce richiedono
              l’accesso. Nella pagina di consenso vedi l’email dell’account,
              il nome dell’assistente e l’indirizzo di destinazione. Se
              autorizzi, l’assistente può vedere l’email e vedere, creare e
              aggiornare le stime private. Condivisione, webhook e altre
              impostazioni restano sul sito. Puoi revocare il collegamento
              dal profilo.
            </p>
            <p>
              Ogni chiamata MCP lascia un log tecnico, ripulito dai dati
              più sensibili, per 90 giorni. Il feedback inviato da un
              assistente viene letto dal team e non apre un ticket con
              risposta automatica.
            </p>
            <p>
              L’assistente che usi è un servizio distinto, con la propria
              informativa. Quello che scrivi nella chat di Claude, ChatGPT
              o di un altro client è trattato anche da quel fornitore.
            </p>
          </Section>

          <Section title="Minori">
            <p>
              Il servizio è pensato per chi gestisce una fornitura di
              energia. Non chiediamo l’età e non raccogliamo dati di
              minori in modo consapevole.
            </p>
          </Section>

          <Section title="Modifiche">
            <p>
              Se cambia il modo in cui trattiamo i dati, aggiorniamo
              questa pagina e la data in alto.
            </p>
          </Section>
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      <div className="mt-4 space-y-4 text-pretty text-base leading-relaxed text-neutral-600 sm:text-lg dark:text-neutral-400">
        {children}
      </div>
    </section>
  );
}
