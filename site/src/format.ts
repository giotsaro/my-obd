import type { Stop, Trip } from './types';

/** The app gives a car that does not tell its VIN an id of its own, or none. */
export const hasVin = (vin: string) => vin !== '' && !vin.startsWith('NOVIN');

const two = (x: number) => String(x).padStart(2, '0');
export const dayOf = (d: Date) => `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()}`;
export const clock = (iso: string) => {
  const d = new Date(iso);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};
export const when = (iso: string) => `${dayOf(new Date(iso))}, ${clock(iso)}`;

export function duration(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} წთ`;
  return m % 60 ? `${Math.floor(m / 60)} სთ ${m % 60} წთ` : `${m / 60} სთ`;
}
export const tripSeconds = (t: Trip) => (Date.parse(t.end) - Date.parse(t.id)) / 1000;
export const stopSeconds = (s: Stop) => (Date.parse(s.until) - Date.parse(s.at)) / 1000;
export const kmh = (km: number, seconds: number) => (seconds > 0 ? (km / seconds) * 3600 : 0);
export const sum = <T,>(list: T[], f: (x: T) => number) => list.reduce((a, x) => a + f(x), 0);
