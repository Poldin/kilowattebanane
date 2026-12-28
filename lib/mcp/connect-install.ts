import { MCP_ENDPOINT_URL } from "@/lib/mcp/connect-prompt";

export type McpInstallLink = {
  label: string;
  /** Name of a mark in AI_MARKS; omitted when no logo is available (text only). */
  mark?: string;
  href: string;
};

const MCP_CONFIG_B64 = btoa(JSON.stringify({ url: MCP_ENDPOINT_URL }));
const MCP_HTTP_CONFIG = encodeURIComponent(
  JSON.stringify({ type: "http", url: MCP_ENDPOINT_URL }),
);

/** One-click MCP install targets previously used by the KWB connect UI. */
export const MCP_INSTALL_LINKS: McpInstallLink[] = [
  {
    label: "Aggiungi a Claude",
    mark: "Claude",
    href: `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent("Kilowatt e Banane")}&connectorUrl=${encodeURIComponent(MCP_ENDPOINT_URL)}`,
  },
  {
    label: "Aggiungi a Cursor",
    href: `cursor://anysphere.cursor-deeplink/mcp/install?name=kilowattebanane&config=${MCP_CONFIG_B64}`,
  },
  {
    label: "Aggiungi a VS Code",
    href: `https://vscode.dev/redirect/mcp/install?name=kilowattebanane&config=${MCP_HTTP_CONFIG}`,
  },
  {
    label: "Aggiungi a LM Studio",
    href: `lmstudio://add_mcp?name=kilowattebanane&config=${MCP_CONFIG_B64}`,
  },
  {
    label: "Aggiungi a Goose",
    href: `goose://extension?url=${encodeURIComponent(MCP_ENDPOINT_URL)}&type=streamable_http&name=${encodeURIComponent("Kilowatt e Banane")}`,
  },
];

export const MCP_MANUAL_MARKS = ["ChatGPT", "Gemini", "Grok", "Perplexity", "Mistral"] as const;
