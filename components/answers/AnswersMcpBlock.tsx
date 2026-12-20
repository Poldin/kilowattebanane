import { AiConnectBanner } from "@/components/AiConnectBanner";
import { MCP_ENDPOINT_URL } from "@/lib/mcp/connect-prompt";

/**
 * Below the answer: a crawlable line about the MCP server. The MCP banner itself sits at the top (AnswersMcpBanner).
 */
export function AnswersMcpBlock() {
  return (
    <div className="mt-10">
      <p className="text-pretty text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
        Questi dati sono aggiornati ogni giorno e sono disponibili anche per gli assistenti AI tramite il server MCP di
        Kilowatt e Banane:{" "}
        <a className="break-all text-foreground underline" href={MCP_ENDPOINT_URL}>
          {MCP_ENDPOINT_URL}
        </a>
      </p>
    </div>
  );
}

/** Top of the page, right under the H1: the same unified MCP banner as every other page. */
export function AnswersMcpBanner() {
  return <AiConnectBanner className="mt-5" />;
}
