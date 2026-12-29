import {
  landingMarketItemText,
  type LandingMarketItem,
} from "@/lib/anno-luce/landing-market";

export function AnnoLuceMarketBand({ items }: { items: LandingMarketItem[] }) {
  if (items.length === 0) return null;

  return (
    <div className="anno-luce-market-band">
      <ul className="sr-only">
        {items.map((item) => (
          <li key={item.id}>{landingMarketItemText(item)}</li>
        ))}
      </ul>
      <div className="anno-luce-market-marquee" aria-hidden>
        <div className="anno-luce-market-track">
          <MarketItemSet items={items} />
          <MarketItemSet items={items} loop />
        </div>
      </div>
    </div>
  );
}

function MarketItemSet({ items, loop = false }: { items: LandingMarketItem[]; loop?: boolean }) {
  return (
    <div className={`anno-luce-market-set${loop ? " anno-luce-market-set-loop" : ""}`}>
      {items.map((item) => (
        <span key={`${loop ? "loop-" : ""}${item.id}`} className="anno-luce-market-item">
          <span className="anno-luce-market-label">{item.label}</span>
          <span className="anno-luce-market-value">{item.value}</span>
        </span>
      ))}
    </div>
  );
}
