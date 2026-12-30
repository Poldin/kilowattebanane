import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ensureAnnoLuceAccount } from "@/lib/anno-luce/account";
import { canonicalForecastPath, isForecastServicePath } from "@/lib/anno-luce/paths";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = url.searchParams.get("next") || "/stima-luce/account";
  const safeNext = isForecastServicePath(next) ? canonicalForecastPath(next) : "/stima-luce/account";

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const { data } = await supabase.auth.getUser();
      if (data.user) {
        try {
          await ensureAnnoLuceAccount(data.user.id, data.user.email ?? null);
        } catch (accountError) {
          console.error("anno-luce account", accountError instanceof Error ? accountError.message : "error");
        }
      }
      return NextResponse.redirect(new URL(safeNext, url.origin));
    }
  }

  return NextResponse.redirect(new URL("/stima-luce/accedi", url.origin));
}
