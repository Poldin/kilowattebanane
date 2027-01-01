const eurKwh3 = new Intl.NumberFormat("it-IT", {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
});

/** All-in average: period total cost divided by the same period kWh shown on the page. */
export function averageEurPerKwh(totalEur: number, periodKwh: number) {
  if (!(periodKwh > 0) || !Number.isFinite(totalEur) || !Number.isFinite(periodKwh)) return null;
  return totalEur / periodKwh;
}

/** e.g. "≈ 0,231 €/kWh" */
export function formatAverageEurPerKwh(totalEur: number, periodKwh: number) {
  const value = averageEurPerKwh(totalEur, periodKwh);
  if (value == null) return null;
  return `≈ ${eurKwh3.format(value)} €/kWh`;
}
