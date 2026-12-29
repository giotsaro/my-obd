import type { ReactNode } from 'react';
import type { Trip } from './types';

const PERIODS: [days: number, label: string][] = [[1, 'დღეს'], [7, '7 დღე'], [30, '30 დღე'], [0, 'სულ']];

/** Whole calendar days, today included. */
export function startOf(days: number): Date {
  const now = new Date();
  return days ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1) : new Date(0);
}
export const inPeriod = (trips: Trip[], days: number) => trips.filter((t) => new Date(t.id) >= startOf(days));

export function Period({ days, set, children }: { days?: number; set: (days: number) => void; children?: ReactNode }) {
  return (
    <div className="chips" role="group" aria-label="პერიოდი">
      {children}
      {PERIODS.map(([d, label]) => <button key={d} aria-pressed={days === d} onClick={() => set(d)}>{label}</button>)}
    </div>
  );
}
