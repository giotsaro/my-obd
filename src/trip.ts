import type { FuelUse } from './obd/fuel';

export type Sample = { at: number; speed?: number; fuel?: FuelUse };
export type Position = { latitude: number; longitude: number };
/** Seconds since the start of the trip, latitude, longitude, km/h. */
export type RoutePoint = [number, number, number, number];
/** A place where the car stood during the trip. The position is missing if location is off. */
export type Stop = { at: string; until: string; latitude?: number; longitude?: number };
export type Trip = {
  /** Also identifies the trip. */
  start: string;
  end: string;
  vin?: string;
  km: number;
  maxSpeed: number;
  movingSeconds?: number;
  stops?: Stop[];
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
/** Shorter ones are traffic lights and jams. */
const MIN_STOP_MS = 2 * 60000;
const POINT_EVERY_M = 50;
const MAX_POINTS = 5000;

export function metresBetween(a: Position, b: Position): number {
  const rad = Math.PI / 180;
  const x = (b.longitude - a.longitude) * rad * Math.cos(((a.latitude + b.latitude) / 2) * rad);
  const y = (b.latitude - a.latitude) * rad;
  return Math.hypot(x, y) * 6371000;
}

/** Adds up distance and fuel from readings of speed, and notes the route and stops when positions are known. */
export class TripRecorder {
  trip?: Trip;
  route: RoutePoint[] = [];
  private last?: Sample & { speed: number };
  private lastFuel?: { at: number; litresPerHour: number };
  private stillSince?: { at: number; place?: Position };

  /** `previous` is continued if it ended only a moment ago. */
  constructor(private vin?: string, private previous?: Trip, private previousRoute: RoutePoint[] = []) {}

  /** `place` is where the phone is now, if known. */
  add(s: Sample, place?: Position): void {
    if (s.speed === undefined) return;
    if (!this.trip) {
      if (s.speed <= 0) return;
      const p = this.previous;
      const join = p && p.vin === this.vin && s.at - Date.parse(p.end) < JOIN_MS && s.at >= Date.parse(p.end);
      const now = new Date(s.at).toISOString();
      if (join) {
        this.route = [...this.previousRoute];
        const from = this.route.at(-1);
        this.stillSince = { at: Date.parse(p.end), place: from && { latitude: from[1], longitude: from[2] } };
      }
      this.trip = join ? { ...p, gaps: p.gaps || s.at - Date.parse(p.end) > MAX_GAP_S * 1000 } : { start: now, end: now, vin: this.vin, km: 0, maxSpeed: 0 };
    }
    const t = { ...this.trip };
    if (this.last) {
      const seconds = (s.at - this.last.at) / 1000;
      if (seconds <= MAX_GAP_S) {
        t.km += (((this.last.speed + s.speed) / 2) * seconds) / 3600;
        if (s.speed > 0) t.movingSeconds = (t.movingSeconds ?? 0) + seconds;
      }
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
    if (s.speed > 0) {
      t.end = new Date(s.at).toISOString();
      if (this.stillSince && s.at - this.stillSince.at >= MIN_STOP_MS) {
        t.stops = [...(t.stops ?? []), { at: new Date(this.stillSince.at).toISOString(), until: t.end, ...this.stillSince.place }];
      }
      this.stillSince = undefined;
    } else this.stillSince ??= { at: s.at, place };
    this.addPoint(t, s.at, s.speed, place);
    this.trip = t;
    this.last = { ...s, speed: s.speed };
  }

  private addPoint(t: Trip, at: number, speed: number, place?: Position): void {
    if (!place) return;
    const last = this.route.at(-1);
    if (last && metresBetween({ latitude: last[1], longitude: last[2] }, place) < POINT_EVERY_M) return;
    const digits = (n: number) => Number(n.toFixed(5));
    this.route.push([Math.round((at - Date.parse(t.start)) / 1000), digits(place.latitude), digits(place.longitude), Math.round(speed)]);
    // A very long way keeps its shape with every other point.
    if (this.route.length > MAX_POINTS) this.route = this.route.filter((_, i) => i % 2 === 0);
  }
}

export const tripHours = (t: Trip) => (Date.parse(t.end) - Date.parse(t.start)) / 3600000;
export const averageSpeed = (t: Trip) => (tripHours(t) > 0 ? t.km / tripHours(t) : 0);
export const litresPer100 = (t: Trip) => (t.litres !== undefined && t.km > 0 ? (t.litres / t.km) * 100 : undefined);

/** Newest first; a trip that is still growing replaces its earlier self. */
export function putTrip(trips: Trip[], t: Trip, max = 300): Trip[] {
  return [t, ...trips.filter((x) => x.start !== t.start)].slice(0, max);
}
