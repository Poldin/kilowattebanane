import { MCP_SERVER_CARD } from "@/lib/mcp/connect-prompt";

export const dynamic = "force-static";

export function GET() {
  return Response.json(MCP_SERVER_CARD, {
    headers: {
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
