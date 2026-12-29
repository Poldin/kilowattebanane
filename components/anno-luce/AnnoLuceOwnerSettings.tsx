import { CalendarClock, Tag, TrendingUp } from "lucide-react";
import type { NotificationDisplayItem, NotificationDisplayType } from "@/lib/anno-luce/notifications";

const ITEM_ICON = {
  reminder: CalendarClock,
  offer: Tag,
  variation: TrendingUp,
} as const satisfies Record<NotificationDisplayType, typeof CalendarClock>;

export function AnnoLuceOwnerSettings({ items }: { items: NotificationDisplayItem[] }) {
  return (
    <section className="mt-10">
      <h2 className="text-xl font-medium text-foreground">Aggiornamenti e notifiche</h2>
      <p className="mt-2 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">
        Ti avvisiamo quando è il momento di aggiornare la stima o cambia qualcosa. Puoi modificarli con il tuo agente
        AI.
      </p>
      <ul className="mt-4 space-y-2">
        {items.map((item, index) => {
          const Icon = ITEM_ICON[item.type];
          return (
            <li
              key={`${item.type}-${index}-${item.text}`}
              className="flex items-start gap-3 rounded-xl bg-neutral-100 px-3.5 py-3 dark:bg-neutral-900"
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-neutral-500 dark:text-neutral-400" aria-hidden />
              <span className="text-base leading-relaxed text-neutral-800 dark:text-neutral-200">{item.text}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
