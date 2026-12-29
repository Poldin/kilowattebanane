import { createPublicKey, verify, type JsonWebKey } from "node:crypto";
import { mcpResourceUrl, supabaseAuthIssuer } from "@/lib/mcp/oauth-resource";

export type McpOAuthUser = {
  userId: string;
  email: string | null;
  clientId: string;
  sessionId: string | null;
};

export type TokenCheck =
  | { ok: true; user: McpOAuthUser }
  | { ok: false; reason: string; unavailable?: boolean };

type JwtPayload = Record<string, unknown>;

const CLOCK_SKEW_SEC = 60;

let jwksCache: { fetchedAt: number; keys: JsonWebKey[] } | null = null;
const JWKS_TTL_MS = 10 * 60 * 1000;

function decodePart(part: string) {
  return Buffer.from(part, "base64url");
}

function parseJwt(token: string): { header: JwtPayload; payload: JwtPayload; signingInput: string; signature: Buffer } | null {
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => !part)) return null;
  try {
    const header = JSON.parse(decodePart(parts[0]).toString("utf8")) as JwtPayload;
    const payload = JSON.parse(decodePart(parts[1]).toString("utf8")) as JwtPayload;
    return {
      header,
      payload,
      signingInput: `${parts[0]}.${parts[1]}`,
      signature: decodePart(parts[2]),
    };
  } catch {
    return null;
  }
}

async function loadJwks(): Promise<JsonWebKey[]> {
  const issuer = supabaseAuthIssuer();
  if (!issuer) throw new Error("missing supabase url");
  if (jwksCache && Date.now() - jwksCache.fetchedAt < JWKS_TTL_MS) return jwksCache.keys;
  const response = await fetch(`${issuer}/.well-known/jwks.json`, {
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) throw new Error("jwks unavailable");
  const body = (await response.json()) as { keys?: JsonWebKey[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  jwksCache = { fetchedAt: Date.now(), keys };
  return keys;
}

function audienceValues(aud: unknown): string[] {
  if (typeof aud === "string") return [aud];
  if (Array.isArray(aud)) return aud.filter((item): item is string => typeof item === "string");
  return [];
}

/** Claim checks after the signature is verified. Exported for unit tests. */
export function oauthAccessClaimsDecision(
  payload: JwtPayload,
  options: { issuer: string; resource: string; nowSec?: number },
): { ok: true } | { ok: false; reason: string } {
  const now = options.nowSec ?? Math.floor(Date.now() / 1000);
  if (payload.iss !== options.issuer) return { ok: false, reason: "issuer" };
  if (typeof payload.exp !== "number" || payload.exp <= now - CLOCK_SKEW_SEC) {
    return { ok: false, reason: "expired" };
  }
  if (typeof payload.nbf === "number" && payload.nbf > now + CLOCK_SKEW_SEC) {
    return { ok: false, reason: "not_yet_valid" };
  }
  if (payload.role !== "authenticated") return { ok: false, reason: "role" };
  if (typeof payload.client_id !== "string" || !payload.client_id.trim()) {
    return { ok: false, reason: "client_id" };
  }
  // ID tokens use the OAuth client id as audience. Access tokens use "authenticated"
  // unless a custom access token hook sets the MCP resource.
  const audiences = audienceValues(payload.aud);
  const allowed = audiences.includes("authenticated") || audiences.includes(options.resource);
  if (!allowed) return { ok: false, reason: "audience" };
  if (audiences.includes(payload.client_id) && !audiences.includes("authenticated") && !audiences.includes(options.resource)) {
    return { ok: false, reason: "id_token" };
  }
  const userId = typeof payload.sub === "string" ? payload.sub : typeof payload.user_id === "string" ? payload.user_id : "";
  if (!userId) return { ok: false, reason: "subject" };
  return { ok: true };
}

function verifyEs256(signingInput: string, signature: Buffer, jwk: JsonWebKey) {
  const key = createPublicKey({ key: jwk, format: "jwk" });
  return verify("sha256", Buffer.from(signingInput), { key, dsaEncoding: "ieee-p1363" }, signature);
}

export function userInfoDecision(
  status: number,
  body: unknown,
  expectedSub: string,
): { ok: true; email: string | null } | { ok: false; reason: string; unavailable?: boolean } {
  if (status === 401 || status === 403) return { ok: false, reason: "revoked" };
  if (status !== 200) return { ok: false, reason: "userinfo_unavailable", unavailable: true };
  if (!body || typeof body !== "object") return { ok: false, reason: "userinfo_unavailable", unavailable: true };
  const sub = (body as { sub?: unknown }).sub;
  if (typeof sub !== "string" || sub !== expectedSub) return { ok: false, reason: "subject_mismatch" };
  const email = (body as { email?: unknown }).email;
  return { ok: true, email: typeof email === "string" ? email : null };
}

async function sessionStillActive(token: string, expectedSub: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return { ok: false as const, reason: "auth_unconfigured", unavailable: true };
  let response: Response;
  try {
    response = await fetch(`${url}/auth/v1/oauth/userinfo`, {
      headers: {
        Accept: "application/json",
        apikey: key,
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
    });
  } catch {
    return { ok: false as const, reason: "userinfo_unavailable", unavailable: true };
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return userInfoDecision(response.status, body, expectedSub);
}

export async function verifyMcpAccessToken(token: string): Promise<TokenCheck> {
  const issuer = supabaseAuthIssuer();
  if (!issuer) return { ok: false, reason: "auth_unconfigured" };
  const parsed = parseJwt(token);
  if (!parsed) return { ok: false, reason: "malformed" };
  // The project JWKS publishes ES256. Reject other algorithms, including unsigned tokens.
  if (parsed.header.alg !== "ES256") {
    return { ok: false, reason: "algorithm" };
  }

  let keys: JsonWebKey[];
  try {
    keys = await loadJwks();
  } catch {
    return { ok: false, reason: "jwks" };
  }
  const kid = typeof parsed.header.kid === "string" ? parsed.header.kid : null;
  const candidates = kid ? keys.filter((key) => key.kid === kid) : keys;
  const verified = candidates.some((key) => {
    try {
      return verifyEs256(parsed.signingInput, parsed.signature, key);
    } catch {
      return false;
    }
  });
  if (!verified) return { ok: false, reason: "signature" };

  const claims = oauthAccessClaimsDecision(parsed.payload, {
    issuer,
    resource: mcpResourceUrl(),
  });
  if (!claims.ok) return claims;

  const userId =
    typeof parsed.payload.sub === "string"
      ? parsed.payload.sub
      : String(parsed.payload.user_id);
  const active = await sessionStillActive(token, userId);
  if (!active.ok) return active;

  return {
    ok: true,
    user: {
      userId,
      email: active.email ?? (typeof parsed.payload.email === "string" ? parsed.payload.email : null),
      clientId: String(parsed.payload.client_id),
      sessionId: typeof parsed.payload.session_id === "string" ? parsed.payload.session_id : null,
    },
  };
}

export function bearerToken(header: string | null) {
  if (!header) return null;
  const match = header.match(/^Bearer\s+(\S+)\s*$/i);
  return match?.[1] ?? null;
}
