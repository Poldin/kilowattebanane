import { createClient } from "@/lib/supabase/server";

export type ConnectedAssistant = {
  clientId: string;
  name: string;
  grantedAt: string;
};

export async function listConnectedAssistants(): Promise<ConnectedAssistant[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.oauth.listGrants();
  if (error) throw new Error(error.message);
  return (data ?? []).map((grant) => ({
    clientId: grant.client.id,
    name: grant.client.name?.trim() || "Assistente",
    grantedAt: grant.granted_at,
  }));
}

export async function revokeConnectedAssistant(clientId: string) {
  const supabase = await createClient();
  const { error } = await supabase.auth.oauth.revokeGrant({ clientId });
  if (error) return { ok: false as const, error: "Revoca non riuscita." };
  return { ok: true as const };
}
