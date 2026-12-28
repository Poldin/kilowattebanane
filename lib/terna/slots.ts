/** Ore coperte da ogni punto, dedotte dalla distanza tra punti consecutivi (1 h, 15 min...). */
export function slotHours(slots: string[]) {
  const times = [...new Set(slots)].map((s) => Date.parse(s)).sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) gaps.push((times[i] - times[i - 1]) / 3_600_000);
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  return median && median > 0 && median <= 1 ? median : 1;
}

export function hoursFromSlots(slotCount: number, slotH: number) {
  return Math.round(slotCount * slotH * 100) / 100;
}
