// Single source of truth for the public MCP endpoint, the prompt users paste
// into their AI agent and the discovery card served under /.well-known.
export const MCP_SITE_URL = "https://www.kilowattebanane.it";
export const MCP_ENDPOINT_URL = `${MCP_SITE_URL}/api/mcp`;
export const MCP_DOCS_URL = `${MCP_SITE_URL}/mcp`;
export const LLMS_TXT_URL = `${MCP_SITE_URL}/llms.txt`;
export const MCP_SERVER_VERSION = "1.1.0";

export const MCP_CONNECT_PROMPT = `Collegati al server MCP di Kilowatt e Banane (KWB): ${MCP_ENDPOINT_URL} (HTTP, nessuna chiave). Se non puoi aggiungere connettori da solo, spiegami come farlo nella tua app.
KWB trova le offerte luce più convenienti, mostra i prezzi dell'energia all'ingrosso in Italia e avvisa quando esce un'offerta migliore.
Per cercare le offerte chiedimi: se sono un'utenza domestica o business, i kWh annui (per fascia se li conosco), la potenza impegnata, se sono residente e, se voglio, il CAP.`;

export const ANNO_LUCE_CONNECT_PROMPT = `Collegati al server MCP di Kilowatt e Banane (KWB): ${MCP_ENDPOINT_URL} (HTTP, nessuna chiave). Se non puoi aggiungere connettori da solo, spiegami come farlo nella tua app.
Voglio la mia Stima Luce: quanto spenderò di luce nel periodo che scegliamo e se mi conviene cambiare offerta. Usa il tool create_electricity_forecast. Consiglia 12 mesi; il massimo è 24.
Fammi le domande una alla volta, in modo semplice. Se ho una bolletta o i consumi scaricati dal Portale Consumi, parti da lì. Chiedimi consumo, periodo, cosa ho in casa (pompa di calore, climatizzatore, fotovoltaico, auto elettrica), CAP, potenza del contatore e la mia offerta attuale, se la conosco. Se vuoi, chiedimi in una sola domanda se ho preferenze su fisso o variabile, durata del prezzo fisso o oneri di recesso. Non usare nome, POD o indirizzo.
Prima di chiamare create_electricity_forecast, chiedimi se voglio salvarla su un account di Stima Luce per tenerla aggiornata: se sì usa save_to_account: true, altrimenti lasciala come stima anonima una tantum. Chiama il tool una sola volta.
Se la salvo sull'account, già alla creazione scrivi una breve nota su come hai ottenuto i consumi (method_note). Puoi aggiungere anche una nota breve sui consumi e una sulle preferenze. Queste note si vedono solo sulla pagina privata.
Alla fine dimmi in due righe il risultato e dammi il link. Se la stima è sull'account, dopo il risultato proponimi di aggiungere o togliere offerte, anche personalizzate, e scrivere note «Tieni presente che» con update_electricity_forecast, e di impostare promemoria o avvisi con manage_electricity_forecast_notifications. Se la stima è anonima, non chiedere note: sulla pagina pubblica non si vedono.`;

/** Prompt copied from a signed-in Stima Luce page. The forecast must be saved on the account. */
export function annoLuceLinkedConnectPrompt() {
  return `Collegati al server MCP di Kilowatt e Banane (KWB): ${MCP_ENDPOINT_URL} (HTTP, nessuna chiave). Se non puoi aggiungere connettori da solo, spiegami come farlo nella tua app.
Voglio la mia Stima Luce salvata sull'account: quanto spenderò di luce nel periodo che scegliamo e se mi conviene cambiare offerta. Usa il tool create_electricity_forecast e passa sempre save_to_account: true. Consiglia 12 mesi; il massimo è 24.
Fammi le domande una alla volta, in modo semplice. Se ho una bolletta o i consumi scaricati dal Portale Consumi, parti da lì. Chiedimi consumo, periodo, cosa ho in casa (pompa di calore, climatizzatore, fotovoltaico, auto elettrica), CAP, potenza del contatore e la mia offerta attuale, se la conosco. Se vuoi, chiedimi in una sola domanda se ho preferenze su fisso o variabile, durata del prezzo fisso o oneri di recesso. Non usare nome, POD o indirizzo.
Sono già entrato nell'account di Stima Luce. Se il server chiede l'accesso, accedi e poi richiama il tool con save_to_account: true. Non chiedere un codice e non chiedere l'email: la stima sull'account ha già il promemoria periodico.
Già alla creazione scrivi una breve nota su come hai ottenuto i consumi (method_note). Puoi aggiungere anche una nota breve sui consumi e una sulle preferenze. Queste note si vedono solo sulla pagina privata.
Alla fine dimmi in due righe il risultato e dammi il link privato della stima. Poi proponimi di aggiungere o togliere offerte, anche personalizzate, e scrivere note «Tieni presente che» con update_electricity_forecast, e di impostare altri promemoria o avvisi con manage_electricity_forecast_notifications.`;
}

/** Prompt that helps the person act on a forecast notification. */
export function annoLuceOwnedNoticePrompt(forecastId: string, whatHappened: string) {
  return [
    "Collegati al server MCP di Kilowatt e Banane (https://www.kilowattebanane.it/api/mcp), se non è già collegato.",
    "Accedi all'account di Stima Luce quando l'assistente lo chiede.",
    `È successo questo: ${whatHappened}`,
    "Rivedi la mia Stima Luce e, se serve, aggiornala con il tool update_electricity_forecast.",
    `Passa forecast_id: ${forecastId}`,
    "Chiedimi i kWh consumati il mese scorso (last_month_kwh) e se è cambiato qualche parametro della stima, compresa l'offerta attuale.",
    "Non creare una nuova stima. Non chiedere nome, POD o indirizzo.",
    "Alla fine dammi il link privato della stessa stima.",
  ].join("\n");
}

/** Prompt that changes reminders and notifications on one owned forecast. */
export function annoLuceOwnedNotificationsPrompt(forecastId: string) {
  return [
    "Collegati al server MCP di Kilowatt e Banane (https://www.kilowattebanane.it/api/mcp), se non è già collegato.",
    "Accedi all'account di Stima Luce quando l'assistente lo chiede.",
    "Gestisci gli aggiornamenti e le notifiche di questa stima con il tool manage_electricity_forecast_notifications.",
    `Passa forecast_id: ${forecastId}`,
    "Chiedimi cosa voglio cambiare: un promemoria con data e cosa fare, un'offerta da seguire, la soglia se la stima cambia, oppure email e webhook.",
    "Non creare una nuova stima. Non chiedere nome, POD o indirizzo.",
    "Alla fine dimmi in parole semplici cosa è attivo.",
  ].join("\n");
}

/** Prompt that updates one existing owned forecast. No code is included. */
export function annoLuceOwnedUpdatePrompt(forecastId: string) {
  return [
    "Collegati al server MCP di Kilowatt e Banane (https://www.kilowattebanane.it/api/mcp), se non è già collegato.",
    "Accedi all'account di Stima Luce quando l'assistente lo chiede.",
    "Aggiorna la mia Stima Luce esistente con il tool update_electricity_forecast.",
    `Passa forecast_id: ${forecastId}`,
    "Chiedimi i kWh consumati il mese scorso (last_month_kwh) e se è cambiato qualche parametro: consumi, profilo, potenza, CAP, residenza, preferenze (anche fisso/variabile, durata minima, oneri di recesso), offerta attuale, periodo, offerte confrontate.",
    "Rivedi con me le note «Tieni presente che» e aggiornale se non sono più vere.",
    "Se serve, aggiorna anche la nota su come sono stati ottenuti i consumi, la nota sui consumi e la nota sulle preferenze.",
    "Non creare una nuova stima. Non chiedere nome, POD o indirizzo.",
    "Alla fine dammi il link privato della stessa stima.",
  ].join("\n");
}

/** Short MCP instructions copied with a private forecast page. */
export function annoLuceOwnedCopyInstructions(forecastId: string) {
  return [
    "## Per l'assistente AI",
    `Endpoint MCP: ${MCP_ENDPOINT_URL}`,
    `forecast_id: ${forecastId}`,
    "Per aggiornare la stima usa update_electricity_forecast.",
    "La lista delle offerte confrontate è tua: puoi aggiungere o togliere offerte per codice, aggiungere offerte personalizzate e chiedere altri suggerimenti. Il contratto in evidenza è scelto in automatico.",
    "Puoi aggiornare la nota sul metodo di calcolo, la nota sui consumi e la nota sulle preferenze. Si vedono solo sulla pagina privata.",
    "Per promemoria e avvisi usa manage_electricity_forecast_notifications. Puoi seguire qualsiasi offerta presente nella stima.",
    "Accedi all'account di Stima Luce quando il server lo chiede.",
  ].join("\n");
}

export const MCP_SERVER_CARD = {
  name: "kilowattebanane",
  title: "Kilowatt e Banane",
  description:
    "Prezzi dell'energia elettrica all'ingrosso in Italia, offerte luce più convenienti per CAP e avvisi quando ne esce una migliore.",
  version: MCP_SERVER_VERSION,
  websiteUrl: MCP_SITE_URL,
  documentationUrl: MCP_DOCS_URL,
  llmsTxt: LLMS_TXT_URL,
  remotes: [{ type: "streamable-http", url: MCP_ENDPOINT_URL }],
  authentication: { required: false },
} as const;
