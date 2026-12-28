import { z } from "zod";

const SOURCE = z.literal("Terna");
/** Hours long/short. Terna publishes quarter-hour imbalance, so these can be fractional (e.g. 20.25). */
export const imbalanceHours = z.number().nonnegative();

export const italyGridBalanceOutputSchema = z.object({
  available: z.boolean(),
  error: z.string().nullable(),
  source: SOURCE,
  costs: z
    .object({
      date: z.string(),
      up_cost_eur: z.number(),
      down_cost_eur: z.number(),
      net_cost_eur: z.number(),
      sessions: z.array(z.string()),
      by_session: z.array(z.object({ session_type: z.string(), up_cost_eur: z.number(), down_cost_eur: z.number() })),
    })
    .nullable(),
  imbalance: z
    .object({
      date: z.string(),
      net_unbalance_mwh: z.number(),
      sign: z.enum(["lunga", "corta", "equilibrata"]),
      hours_long: imbalanceHours,
      hours_short: imbalanceHours,
      macrozones: z.array(
        z.object({ macrozone: z.string(), unbalance_mwh: z.number(), hours_long: imbalanceHours, hours_short: imbalanceHours }),
      ),
      avg_price_eur_mwh: z.number().nullable(),
      min_price_eur_mwh: z.number().nullable(),
      max_price_eur_mwh: z.number().nullable(),
      prices_by_macrozone: z.array(z.object({ macrozone: z.string(), avg_price_eur_mwh: z.number() })),
    })
    .nullable(),
  page_url: z.string(),
});
