import type { FuelUse } from './obd/fuel';

export type Sample = { at: number; speed?: number; fuel?: FuelUse };
export type Trip = {
  /** Also identifies the trip. */
  start: string;
  end: string;
  vin?: string;
  km: number;
  maxSpeed: number;
  litres?: number;
  estimated?: boolean;
  /** Part of the way was not recorded. */
  gaps?: boolean;
};

/** Between readings further apart than this, the speed is not known well enough to count. */
const MAX_GAP_S = 20;
/** A stop shorter than this, such as for fuel, does not end the trip. */
const JOIN_MS = 5 * 60000;
export const MIN_TRIP_KM = 0.3;

/** Adds up distance and fuel from readings of speed. */
export class TripRecorder {
  trip?: Trip;
  private last?: Sample & { speed: number };
  private lastFuel?: { at: number; litresPerHour: number };

  /** `previous` is continued if it ended only a moment ago. */
  constructor(private vin?: string, private previous?: Trip) {}

  add(s: Sample): void {
    if (s.speed === undefined) return;
    if (!this.trip) {
      if (s.speed <= 0) return;
      const p = this.previous;
      const join = p && p.vin === this.vin && s.at - Date.parse(p.end) < JOIN_MS && s.at >= Date.parse(p.end);
      const now = new Date(s.at).toISOString();
      this.trip = join ? { ...p, gaps: p.gaps || s.at - Date.parse(p.end) > MAX_GAP_S * 1000 } : { start: now, end: now, vin: this.vin, km: 0, maxSpeed: 0 };
    }
    const t = { ...this.trip };
    if (this.last) {
      const seconds = (s.at - this.last.at) / 1000;
      if (seconds <= MAX_GAP_S) t.km += (((this.last.speed + s.speed) / 2) * seconds) / 3600;
      else t.gaps = true;
    }
    if (s.fuel) {
      const f = { at: s.at, litresPerHour: s.fuel.litresPerHour };
      const seconds = this.lastFuel ? (f.at - this.lastFuel.at) / 1000 : 0;
      if (this.lastFuel && seconds <= MAX_GAP_S) {
        t.litres = (t.litres ?? 0) + (((this.lastFuel.litresPerHour + f.litresPerHour) / 2) * seconds) / 3600;
        t.estimated = t.estimated || s.fuel.estimated;
      }
      this.lastFuel = f;
    }
    t.maxSpeed = Math.max(t.maxSpeed, s.speed);
    // Standing still at the end is waiting, not driving.
    if (s.speed > 0) t.end = new Date(s.at).toISOString();
    this.trip = t;
    this.last = { ...s, speed: s.speed };
  }
}

export const tripHours = (t: Trip) => (Date.parse(t.end) - Date.parse(t.start)) / 3600000;
export const averageSpeed = (t: Trip) => (tripHours(t) > 0 ? t.km / tripHours(t) : 0);
export const litresPer100 = (t: Trip) => (t.litres !== undefined && t.km > 0 ? (t.litres / t.km) * 100 : undefined);

/** Newest first; a trip that is still growing replaces its earlier self. */
export function putTrip(trips: Trip[], t: Trip, max = 300): Trip[] {
  return [t, ...trips.filter((x) => x.start !== t.start)].slice(0, max);
}
