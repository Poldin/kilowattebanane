import { AiConnectBannerClient } from "@/components/AiConnectBannerClient";
import { loadHomeAnswerSlides } from "@/lib/answers/home-slides";

/** Unified MCP connect banner: live kwb_answers carousel on every page that renders it. */
export async function AiConnectBanner({ className }: { className?: string }) {
  const slides = await loadHomeAnswerSlides();
  return <AiConnectBannerClient className={className} slides={slides} />;
}
