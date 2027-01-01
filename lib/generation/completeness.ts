import { addCalendarDays, romeHour, romeToday } from "@/lib/generation/time";
import type { GenerationSlot } from "@/lib/generation/types";

/** A Rome day is closed once a slot in the 23:00 hour is present. */
const COMPLETE_HOUR = 23;

export function mixRangeIsComplete(
  slots: GenerationSlot[],
  from: string,
  to: string,
  today = romeToday(),
) {
  if (slots.length === 0) return false;

  const lastHourByDate = new Map<string, number>();
  const hasDate = new Set<string>();
  for (const slot of slots) {
    hasDate.add(slot.deliveryDate);
    const hour = romeHour(slot.slotStart.toISOString());
    const previous = lastHourByDate.get(slot.deliveryDate);
    if (previous == null || hour > previous) lastHourByDate.set(slot.deliveryDate, hour);
  }

  for (let date = from; date <= to; date = addCalendarDays(date, 1)) {
    if (date > today) continue;
    if (!hasDate.has(date)) return false;
    if (date < today && (lastHourByDate.get(date) ?? -1) < COMPLETE_HOUR) return false;
  }

  return true;
}
