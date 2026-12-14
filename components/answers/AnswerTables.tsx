import { decimal, euro } from "@/lib/answers/questions";
import { effectiveEurKwh, kwh3 } from "@/lib/answers/effective";
import { priceLabel } from "@/lib/answers/labels";
import type { AnswerOffer, PriceWindow } from "@/lib/answers/types";

const th = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400";
const td = "px-3 py-2 align-top text-sm text-neutral-700 dark:text-neutral-300";

function OfferName({ offer }: { offer: AnswerOffer }) {
  return offer.seller_offer_url ? (
    <a className="text-foreground underline" href={offer.seller_offer_url} rel="nofollow noopener" target="_blank">
      {offer.name}
    </a>
  ) : (
    <span className="text-foreground">{offer.name}</span>
  );
}

/** Offer rows: position, offer name (linked to the seller's page), seller, price label, EUR/year and EUR/month. */
export function OfferTable({
  offers,
  caption,
  firstColumn,
  vatExcluded = false,
  footnote,
  kwh,
}: {
  offers: { label?: string; offer: AnswerOffer; eur?: number }[];
  caption: string;
  firstColumn?: string;
  vatExcluded?: boolean;
  footnote?: string | null;
  /** Profile annual kWh: adds the effective all-in EUR/kWh column. */
  kwh?: number | null;
}) {
  const unit = vatExcluded ? " (IVA escl.)" : "";
  return (
    <>
      <div className="mt-6 overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
        <table className="w-full min-w-[34rem] border-collapse">
          <caption className="sr-only">{caption}</caption>
          <thead className="bg-neutral-50 dark:bg-neutral-900">
            <tr>
              <th className={th}>{firstColumn ?? "Pos."}</th>
              <th className={th}>Offerta</th>
              <th className={th}>Venditore</th>
              <th className={th}>Prezzo</th>
              <th className={th + " text-right"}>€/anno{unit}</th>
              <th className={th + " text-right"}>€/mese</th>
              {kwh ? <th className={th + " text-right"}>€/kWh{unit}</th> : null}
            </tr>
          </thead>
          <tbody>
            {offers.map(({ label, offer, eur }) => {
              const annual = eur ?? offer.annual_eur;
              return (
                <tr key={(label ?? "") + offer.offer_code} className="border-t border-neutral-200 dark:border-neutral-800">
                  <td className={td}>{label ?? offer.rank + "ª"}</td>
                  <td className={td}>
                    <OfferName offer={offer} />
                  </td>
                  <td className={td}>{offer.seller}</td>
                  <td className={td}>{priceLabel(offer)}</td>
                  <td className={td + " text-right font-medium tabular-nums text-foreground"}>{euro(annual)}</td>
                  <td className={td + " text-right tabular-nums"}>{euro(annual / 12)}</td>
                {kwh ? (
                  <td className={td + " text-right tabular-nums"}>
                    {(() => {
                      const eff = effectiveEurKwh(annual, kwh);
                      return eff == null ? "" : kwh3(eff);
                    })()}
                  </td>
                ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {footnote ? <p className="mt-2 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">{footnote}</p> : null}
    </>
  );
}

/** Hour windows with their average wholesale price. */
export function WindowTable({ rows, caption }: { rows: { label: string; window: PriceWindow }[]; caption: string }) {
  return (
    <div className="mt-6 overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
      <table className="w-full border-collapse">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-neutral-50 dark:bg-neutral-900">
          <tr>
            <th className={th}>Fascia oraria</th>
            <th className={th}></th>
            <th className={th + " text-right"}>c€/kWh (ingrosso)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, window }) => (
            <tr key={label + window.from_local} className="border-t border-neutral-200 dark:border-neutral-800">
              <td className={td + " font-medium text-foreground"}>
                {window.from_local}–{window.to_local}
              </td>
              <td className={td}>{label}</td>
              <td className={td + " text-right tabular-nums"}>{decimal(window.avg_cent_per_kwh, 1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
