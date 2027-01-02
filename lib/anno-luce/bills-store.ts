import { createSecretClient } from "@/lib/supabase/secret";
import { sanitizePastBills } from "@/lib/anno-luce/bills";
import type { AnnoLucePastBillInput } from "@/lib/anno-luce/types";

const TABLE = "kwb_anno_luce_bills";

/** Mirror owned-forecast bills into the additive table. Missing table must not block the estimate. */
export async function syncOwnedForecastBills(options: {
  forecastId: string;
  userId: string;
  bills: AnnoLucePastBillInput[] | undefined;
}) {
  const bills = sanitizePastBills(options.bills);
  try {
    const client = createSecretClient();
    const { error: deleteError } = await client
      .from(TABLE)
      .delete()
      .eq("forecast_id", options.forecastId)
      .eq("user_id", options.userId);
    if (deleteError) throw new Error(deleteError.message);
    if (bills.length === 0) return;
    const { error } = await client.from(TABLE).insert(
      bills.map((bill) => ({
        forecast_id: options.forecastId,
        user_id: options.userId,
        bill_key: bill.id ?? "BILL",
        period_from: bill.period_from,
        period_to: bill.period_to,
        kwh: bill.kwh,
        eur: bill.eur ?? null,
        monthly_kwh: bill.monthly_kwh ?? null,
        bands: bill.bands ?? null,
        supplier: bill.supplier ?? null,
        tariff: bill.tariff ?? null,
      })),
    );
    if (error) throw new Error(error.message);
  } catch (error) {
    console.error("anno-luce bills table", error instanceof Error ? error.message : "error");
  }
}
