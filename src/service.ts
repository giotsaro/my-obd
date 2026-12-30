import type { Trip } from './trip';

/** What the app keeps about one car's mileage and oil. All in km. */
export type Service = {
  /** The mileage at one moment: typed by the person or read from the car. Trips after it are added. */
  km?: { value: number; at: string; car?: true };
  oil?: { km: number; every: number };
};

export const KM_PER_MILE = 1.609344;
/** Say it this early. */
export const OIL_SOON_KM = 500;
const MAX_KM = 2000000;
/** By then a trip has certainly ended, so it can become part of the kept mileage. The list of trips does not keep them for ever. */
const SETTLED_MS = 24 * 3600000;

/** Cars that do not know their mileage may send nothing but zeros or ones. */
export const plausibleKm = (km: number | undefined): km is number => km !== undefined && km > 0 && km < MAX_KM;

/** How much of a trip lies after a moment. Even speed is assumed for one that was already going on. */
function kmAfter(t: Trip, at: number): number {
  const [start, end] = [Date.parse(t.start), Date.parse(t.end)];
  if (end <= at) return 0;
  return start >= at ? t.km : (t.km * (end - at)) / (end - start);
}

/** `trips` are those of this car. */
export function mileage(s: Service | undefined, trips: Trip[]): number | undefined {
  if (!s?.km) return undefined;
  const at = Date.parse(s.km.at);
  return trips.reduce((sum, t) => sum + kmAfter(t, at), s.km.value);
}

/** Moves the kept mileage on over trips that are long finished. The same object if there are none. */
export function settle(s: Service, trips: Trip[], now: number): Service {
  if (!s.km) return s;
  const at = Date.parse(s.km.at);
  const done = trips.filter((t) => Date.parse(t.end) > at && Date.parse(t.end) < now - SETTLED_MS);
  if (!done.length) return s;
  const end = done.map((t) => t.end).sort().at(-1)!;
  return { ...s, km: { value: mileage(s, done)!, at: end } };
}

/** Km until the next oil change; negative when it is overdue. */
export function oilLeft(s: Service | undefined, km: number | undefined): number | undefined {
  return s?.oil && km !== undefined ? s.oil.km + s.oil.every - km : undefined;
}

export function oilWarning(left: number | undefined): string | undefined {
  if (left === undefined || left > OIL_SOON_KM) return undefined;
  const n = Math.abs(Math.round(left));
  return left > 0 ? `ზეთის შეცვლა ახლოვდება: დარჩა დაახლოებით ${n} კმ.` : `ზეთის შეცვლის დროა: ვადას ${n} კმ-ით გადააცილეთ.`;
}

/** A typed distance in km; undefined if it is none. */
export function typedKm(text: string, miles: boolean): number | undefined {
  const digits = text.replace(/[\s,.]/g, '');
  const km = /^\d{1,7}$/.test(digits) ? Number(digits) * (miles ? KM_PER_MILE : 1) : undefined;
  return plausibleKm(km) ? km : undefined;
}
