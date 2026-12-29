import { AsyncLocalStorage } from "node:async_hooks";
import type { McpOAuthUser } from "@/lib/mcp/oauth-token";

export type McpAuthState =
  | { status: "anonymous" }
  | { status: "invalid"; reason: string }
  | { status: "authenticated"; user: McpOAuthUser };

const storage = new AsyncLocalStorage<McpAuthState>();

export function runWithMcpAuth<T>(state: McpAuthState, fn: () => T): T {
  return storage.run(state, fn);
}

export function currentMcpAuth(): McpAuthState {
  return storage.getStore() ?? { status: "anonymous" };
}

export function currentMcpUser(): McpOAuthUser | null {
  const state = currentMcpAuth();
  return state.status === "authenticated" ? state.user : null;
}
