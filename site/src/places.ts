import type { LatLon, Trip } from './types';

/** Somewhere the car stood, once or more often. */
export type Place = { at: LatLon; times: number; seconds: number };

/** Nearer than this is the same place. */
const SAME_KM = 0.08;
const distance = (a: LatLon, b: LatLon) => Math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 111.2 * Math.cos((a[0] * Math.PI) / 180));

function gather(visits: { at: LatLon; seconds: number }[]): Place[] {
  const places: Place[] = [];
  for (const v of visits) {
    const p = places.find((x) => distance(x.at, v.at) < SAME_KM);
    if (p) {
      p.times++;
      p.seconds += v.seconds;
    } else places.push({ at: v.at, times: 1, seconds: v.seconds });
  }
  return places;
}

export const stopPlaces = (trips: Trip[]) =>
  gather(trips.flatMap((t) => t.stops.flatMap((s) => (s.lat === undefined || s.lon === undefined ? [] : [{ at: [s.lat, s.lon] as LatLon, seconds: (Date.parse(s.until) - Date.parse(s.at)) / 1000 }]))));

/** Where the car was left between one trip and the next. `trips` has every trip, the newest first; the last place has no next trip yet. */
export function parkPlaces(trips: Trip[], shown: Set<string>, paths: Record<string, LatLon[]>): Place[] {
  return gather(
    trips.flatMap((t, i) => {
      const next = trips[i - 1];
      const at = paths[t.id]?.at(-1);
      return next && at && shown.has(t.id) ? [{ at, seconds: Math.max(0, (Date.parse(next.id) - Date.parse(t.end)) / 1000) }] : [];
    }),
  );
}
