import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { load } from './history';
import { mileage, oilLeft, plausibleKm, settle, type Service } from './service';
import type { Trip } from './trip';

const SERVICE_KEY = 'service';

/** Mileage and oil of every car, by VIN; '' is the car that does not give one. */
export function useService(trips: Trip[], reading: { vin?: string; km?: number } | undefined) {
  const [all, setAll] = useState<Record<string, Service>>();
  const now = useRef<Record<string, Service>>(undefined);

  const change = useCallback((vin: string | undefined, next: (s: Service) => Service) => {
    if (!now.current) return;
    const old = now.current[vin ?? ''] ?? {};
    const s = next(old);
    if (s === old) return;
    now.current = { ...now.current, [vin ?? '']: s };
    setAll(now.current);
    AsyncStorage.setItem(SERVICE_KEY, JSON.stringify(now.current)).catch(() => {});
  }, []);

  useEffect(() => {
    load<Record<string, Service>>(SERVICE_KEY).then((s) => {
      now.current = s ?? {};
      setAll(now.current);
    });
  }, []);

  const loaded = !!all;
  useEffect(() => {
    if (!loaded) return;
    for (const vin of Object.keys(now.current!)) change(vin, (s) => settle(s, trips.filter((t) => (t.vin ?? '') === vin), Date.now()));
  }, [loaded, trips, change]);

  // The car knows better than the person. Whole kilometres are enough.
  const km = plausibleKm(reading?.km) ? Math.floor(reading.km) : undefined;
  const vin = reading?.vin;
  useEffect(() => {
    if (loaded && km !== undefined) change(vin, (s) => ({ ...s, km: { value: km, at: new Date().toISOString(), car: true } }));
  }, [loaded, vin, km, change]);

  const of = (car?: string) => {
    const s = all?.[car ?? ''];
    const total = mileage(s, trips.filter((t) => t.vin === car));
    return { ...s, total, left: oilLeft(s, total) };
  };
  return { of, change };
}
