import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { MIN_TRIP_KM, putTrip, TripRecorder, type Sample, type Trip } from './trip';

const TRIPS_KEY = 'trips';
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
    const t = recorder.current?.trip;
    if (!t || t.km < MIN_TRIP_KM) return;
    savedAt.current = Date.now();
    all.current = putTrip(all.current, t);
    setTrips(all.current);
    AsyncStorage.setItem(TRIPS_KEY, JSON.stringify(all.current)).catch(() => {});
  };

  const begin = useCallback(async (vin: string | undefined) => {
    await loaded.current;
    recorder.current = new TripRecorder(vin, all.current[0]);
  }, []);
  const add = useCallback((s: Sample) => {
    recorder.current?.add(s);
    if (Date.now() - savedAt.current >= SAVE_EVERY_MS) keep();
  }, []);
  const end = useCallback(() => {
    keep();
    recorder.current = undefined;
  }, []);

  return { trips, begin, add, end };
}
