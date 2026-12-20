import { formatDate } from '../../shared/lib/format';
import type { Language } from '../../types';

export interface DayGroup<T> {
  /** Stable key: the IST calendar date. */
  key: string;
  label: string;
  items: T[];
}

const istDay = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);

/** Groups newest-first items by IST calendar day, labelling today and yesterday in words. */
export function groupByDay<T extends { created_at: string }>(
  items: T[],
  lang: Language,
  labels: { today: string; yesterday: string },
  now: Date = new Date(),
): DayGroup<T>[] {
  const today = istDay(now);
  const yesterday = istDay(new Date(now.getTime() - 24 * 3600 * 1000));
  const groups: DayGroup<T>[] = [];
  for (const item of items) {
    const created = new Date(item.created_at);
    const key = istDay(created);
    let group = groups[groups.length - 1];
    if (group?.key !== key) {
      group = { key, label: key === today ? labels.today : key === yesterday ? labels.yesterday : formatDate(created, lang), items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}
