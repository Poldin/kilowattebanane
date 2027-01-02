export type LinearPoint = { x: number; y: number };

export type LinearFit = {
  intercept: number;
  slope: number;
};

const euro0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: true });
const eurKwh3 = new Intl.NumberFormat("it-IT", {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
});

/** Ordinary least squares for y = a + b·x. Null when there are fewer than 2 points or x has no spread. */
export function linearRegression(points: LinearPoint[]): LinearFit | null {
  if (points.length < 2) return null;
  let sumX = 0;
  let sumY = 0;
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
    sumX += point.x;
    sumY += point.y;
  }
  const meanX = sumX / points.length;
  const meanY = sumY / points.length;
  let numerator = 0;
  let denominator = 0;
  for (const point of points) {
    const dx = point.x - meanX;
    numerator += dx * (point.y - meanY);
    denominator += dx * dx;
  }
  if (!(denominator > 0)) return null;
  const slope = numerator / denominator;
  const intercept = meanY - slope * meanX;
  if (!Number.isFinite(slope) || !Number.isFinite(intercept)) return null;
  return { intercept, slope };
}

function signedEuro(value: number) {
  const rounded = Math.round(value);
  if (rounded < 0) return `−${euro0.format(Math.abs(rounded))}`;
  return euro0.format(rounded);
}

function signedEurKwh(value: number) {
  if (value < 0) return `− ${eurKwh3.format(Math.abs(value))}`;
  return `+ ${eurKwh3.format(value)}`;
}

/** e.g. "≈ 28 € fissi/mese + 0,220 €/kWh" */
export function formatLinearFitSummary(fit: LinearFit) {
  return `≈ ${signedEuro(fit.intercept)} € fissi/mese ${signedEurKwh(fit.slope)} €/kWh`;
}
