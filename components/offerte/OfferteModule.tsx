import { loadOfferteHeadlineStats } from "@/lib/offerte/stats";
import { OfferteLanding } from "@/components/offerte/OfferteLanding";
import { loadForPrerender } from "@/lib/build-fallback";

export async function OfferteModule({ className }: { className?: string }) {
  const stats = await loadForPrerender("home offerte", loadOfferteHeadlineStats);
  if (!stats) return null;
  return <OfferteLanding stats={stats} className={className} />;
}
