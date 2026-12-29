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
Voglio la mia stima Anno Luce: quanto spenderò di luce nei prossimi 12 mesi e se mi conviene cambiare offerta. Usa il tool forecast_anno_luce.
Fammi le domande una alla volta, in modo semplice. Se ho una bolletta o i consumi scaricati dal Portale Consumi, parti da lì. Chiedimi consumo, cosa ho in casa (pompa di calore, climatizzatore, fotovoltaico, auto elettrica), CAP, potenza del contatore e la mia offerta attuale, se la conosco. Non usare nome, POD o indirizzo.
Il percorso principale è l'account Anno Luce: se posso accedere, salva la stima sull'account e dammi il link privato. Senza account la stima resta anonima e, solo se lo chiedo, si può ancora attivare il vecchio promemoria via email.
Alla fine dimmi in due righe il risultato e dammi il link. Se la stima è sull'account, proponimi in breve di impostare promemoria o avvisi con manage_anno_luce_notifications.`;

/** Prompt copied from a signed-in Anno Luce page. The forecast must be saved on the account. */
export function annoLuceLinkedConnectPrompt() {
  return `Collegati al server MCP di Kilowatt e Banane (KWB): ${MCP_ENDPOINT_URL} (HTTP, nessuna chiave). Se non puoi aggiungere connettori da solo, spiegami come farlo nella tua app.
Voglio la mia stima Anno Luce salvata sull'account: quanto spenderò di luce nei prossimi 12 mesi e se mi conviene cambiare offerta. Usa il tool forecast_anno_luce e passa sempre save_to_account: true.
Fammi le domande una alla volta, in modo semplice. Se ho una bolletta o i consumi scaricati dal Portale Consumi, parti da lì. Chiedimi consumo, cosa ho in casa (pompa di calore, climatizzatore, fotovoltaico, auto elettrica), CAP, potenza del contatore e la mia offerta attuale, se la conosco. Non usare nome, POD o indirizzo.
Sono già entrato nell'account Anno Luce. Se il server chiede l'accesso, accedi e poi richiama il tool con save_to_account: true. Non chiedere un codice e non chiedere l'email: la stima sull'account ha già il promemoria periodico.
Alla fine dimmi in due righe il risultato e dammi il link privato della stima. Poi proponimi in breve di impostare altri promemoria o avvisi con manage_anno_luce_notifications.`;
}

/** Prompt that helps the person act on a forecast notification. */
export function annoLuceOwnedNoticePrompt(forecastId: string, whatHappened: string) {
  return [
    "Collegati al server MCP di Kilowatt e Banane (https://www.kilowattebanane.it/api/mcp), se non è già collegato.",
    "Accedi all'account Anno Luce quando l'assistente lo chiede.",
    `È successo questo: ${whatHappened}`,
    "Rivedi la mia stima Anno Luce e, se serve, aggiornala con il tool update_anno_luce_forecast.",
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
    "Accedi all'account Anno Luce quando l'assistente lo chiede.",
    "Gestisci gli aggiornamenti e le notifiche di questa stima con il tool manage_anno_luce_notifications.",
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
    "Accedi all'account Anno Luce quando l'assistente lo chiede.",
    "Aggiorna la mia stima Anno Luce esistente con il tool update_anno_luce_forecast.",
    `Passa forecast_id: ${forecastId}`,
    "Chiedimi i kWh consumati il mese scorso (last_month_kwh) e se è cambiato qualche parametro: consumi, profilo, potenza, CAP, residenza, preferenze o offerta attuale.",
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
    "Per aggiornare la stima usa update_anno_luce_forecast.",
    "Per promemoria e avvisi usa manage_anno_luce_notifications.",
    "Accedi all'account Anno Luce quando il server lo chiede.",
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
