import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: ["/anno-luce", "/anno-luce/:path*", "/api/anno-luce/:path*"],
};
