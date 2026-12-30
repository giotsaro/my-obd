import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { loadRoute, routeKey, TRIPS_KEY } from './history';
import { currentPlace } from './parking';
import { MIN_TRIP_KM, putTrip, TripRecorder, type Sample, type Trip } from './trip';

/** iOS may end the app at any moment, so a trip is saved while it grows. */
const SAVE_EVERY_MS = 15000;

export function useTrips() {
  const [trips, setTrips] = useState<Trip[]>([]);
  const all = useRef<Trip[]>([]);
  const recorder = useRef<TripRecorder>(undefined);
  const savedAt = useRef(0);
  const loaded = useRef<Promise<void>>(undefined);

  useEffect(() => {
    loaded.current = AsyncStorage.getItem(TRIPS_KEY)
      .then((s) => {
        if (s) all.current = JSON.parse(s);
        setTrips(all.current);
      })
      .catch(() => {});
  }, []);

  const keep = () => {
    const r = recorder.current;
    const t = r?.trip;
    if (!t || t.km < MIN_TRIP_KM) return;
    savedAt.current = Date.now();
    const next = putTrip(all.current, t);
    const dropped = all.current.filter((x) => !next.some((n) => n.start === x.start));
    all.current = next;
    setTrips(next);
    AsyncStorage.setItem(TRIPS_KEY, JSON.stringify(next)).catch(() => {});
    if (r.route.length) AsyncStorage.setItem(routeKey(t.start), JSON.stringify(r.route)).catch(() => {});
    if (dropped.length) AsyncStorage.multiRemove(dropped.map((x) => routeKey(x.start))).catch(() => {});
  };

  const begin = useCallback(async (vin: string | undefined) => {
    await loaded.current;
    const previous = all.current[0];
    recorder.current = new TripRecorder(vin, previous, previous && (await loadRoute(previous.start)));
  }, []);
  /** `located`: the person allowed the way to be recorded. */
  const add = useCallback((s: Sample, located: boolean) => {
    recorder.current?.add(s, located ? currentPlace() : undefined);
    if (Date.now() - savedAt.current >= SAVE_EVERY_MS) keep();
  }, []);
  const end = useCallback(() => {
    keep();
    recorder.current = undefined;
  }, []);

  /** The start of the trip that is going on. */
  const current = useCallback(() => recorder.current?.trip?.start, []);

  const running = useCallback(() => recorder.current?.trip, []);

  return { trips, begin, add, end, current, running };
}
