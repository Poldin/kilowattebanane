import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: [
    "/stima-luce",
    "/stima-luce/:path*",
    "/api/stima-luce/:path*",
    "/anno-luce",
    "/anno-luce/:path*",
    "/api/anno-luce/:path*",
  ],
};
