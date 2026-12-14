import { euro } from "@/lib/answers/questions";
import type { AnswerOffer } from "@/lib/answers/types";

const th = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400";
const td = "px-3 py-2 align-top text-sm text-neutral-700 dark:text-neutral-300";

function priceTypeLabel(o: AnswerOffer) {
  return o.price_type === "fixed" ? "Fisso" : "Variabile";
}

function OfferName({ offer }: { offer: AnswerOffer }) {
  return offer.seller_offer_url ? (
    <a className="text-foreground underline" href={offer.seller_offer_url} rel="nofollow noopener" target="_blank">
      {offer.name}
    </a>
  ) : (
    <span className="text-foreground">{offer.name}</span>
  );
}

/** Offer rows: position, offer (link to the seller's page), seller, price type, EUR/year and EUR/month. */
export function OfferTable({
  offers,
  caption,
  firstColumn,
}: {
  offers: { label?: string; offer: AnswerOffer; eur?: number; note?: string | null }[];
  caption: string;
  firstColumn?: string;
}) {
  return (
    <div className="mt-6 overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
      <table className="w-full min-w-[34rem] border-collapse">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-neutral-50 dark:bg-neutral-900">
          <tr>
            <th className={th}>{firstColumn ?? "Pos."}</th>
            <th className={th}>Offerta</th>
            <th className={th}>Venditore</th>
            <th className={th}>Prezzo</th>
            <th className={th + " text-right"}>€/anno</th>
            <th className={th + " text-right"}>€/mese</th>
          </tr>
        </thead>
        <tbody>
          {offers.map(({ label, offer, eur, note }) => {
            const annual = eur ?? offer.annual_eur;
            return (
              <tr key={(label ?? "") + offer.offer_code} className="border-t border-neutral-200 dark:border-neutral-800">
                <td className={td}>{label ?? offer.rank + "ª"}</td>
                <td className={td}>
                  <OfferName offer={offer} />
                  <span className="block font-mono text-xs text-neutral-500">{offer.offer_code}</span>
                  {note ? <span className="mt-1 block text-xs text-neutral-500">{note}</span> : null}
                </td>
                <td className={td}>{offer.seller}</td>
                <td className={td}>
                  {priceTypeLabel(offer)}
                  {offer.conditions_duration_label ? (
                    <span className="block text-xs text-neutral-500">{offer.conditions_duration_label}</span>
                  ) : null}
                </td>
                <td className={td + " text-right font-medium tabular-nums text-foreground"}>{euro(annual)}</td>
                <td className={td + " text-right tabular-nums"}>{euro(annual / 12)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
