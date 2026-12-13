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
