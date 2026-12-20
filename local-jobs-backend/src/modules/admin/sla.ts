export type Sla = 'ok' | 'amber' | 'red';

const HOUR_MS = 3_600_000;
export const SLA_AMBER_HOURS = 24;
export const SLA_RED_HOURS = 48;

/** How long an item has waited, and whether it has crossed the review targets (amber over 24 h, red over 48 h). */
export function slaOf(queuedAt: Date, now: Date): { age_hours: number; sla: Sla } {
  const ageHours = Math.max(0, Math.floor((now.getTime() - queuedAt.getTime()) / HOUR_MS));
  const sla = ageHours > SLA_RED_HOURS ? 'red' : ageHours > SLA_AMBER_HOURS ? 'amber' : 'ok';
  return { age_hours: ageHours, sla };
}
