// Glama connector ownership verification file.
export const dynamic = "force-static";

const BODY = `{
  "$schema": "https://glama.ai/mcp/schemas/connector.json",
  "claim": "glama_claim_8tFQMOkUPmMlVD08hwYTyWBaMzxukQ0-"
}
`;

export function GET() {
  return new Response(BODY, {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
