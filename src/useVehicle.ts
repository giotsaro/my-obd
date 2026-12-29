import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { VEHICLE_PREFIX } from './history';
import { lookUpVehicle, type Vehicle } from './vehicle';

type State = 'none' | 'searching' | 'found' | 'unknown' | 'offline';

const DEMO: Vehicle = { make: 'დემო', model: 'მანქანა' };
const RETRY_MS = 15000;

const key = (vin: string) => VEHICLE_PREFIX + vin;

/** The car behind a VIN: from the phone's memory if seen before, otherwise looked up online once. */
export function useVehicle(vin: string | undefined, demo: boolean, onSaved: () => void) {
  const [state, setState] = useState<State>('none');
  const [vehicle, setVehicle] = useState<Vehicle>();

  const saved = useRef(onSaved);
  saved.current = onSaved;
  const keep = useCallback(async (at: string, v: Vehicle) => {
    await AsyncStorage.setItem(key(at), JSON.stringify(v));
    saved.current();
  }, []);

  useEffect(() => {
    let current = true;
    const show = (st: State, v?: Vehicle) => {
      if (!current) return;
      setState(st);
      setVehicle(v);
    };
    if (demo) {
      show('found', DEMO);
      if (vin) keep(vin, DEMO).catch(() => {});
    } else if (!vin) show('none');
    else {
      show('searching');
      (async () => {
        const known = await AsyncStorage.getItem(key(vin)).catch(() => null);
        if (known) return show('found', JSON.parse(known));
        try {
          const v = await lookUpVehicle(vin);
          if (v) await keep(vin, v);
          show(v?.model ? 'found' : 'unknown', v);
        } catch {
          show('offline');
        }
      })();
    }
    return () => {
      current = false;
    };
  }, [vin, demo, keep]);

  /** Looks again without leaving the 'offline' screen, so a name being typed is not lost. */
  const retry = useCallback(async (): Promise<void> => {
    if (!vin) return;
    try {
      const v = await lookUpVehicle(vin);
      if (v) await keep(vin, v);
      setState((old) => (old === 'offline' ? (v?.model ? 'found' : 'unknown') : old));
      setVehicle((old) => old ?? v);
    } catch {
      // Still offline: the next attempt follows.
    }
  }, [vin, keep]);

  // The phone usually gets internet back after it leaves the adapter's Wi-Fi.
  useEffect(() => {
    if (state !== 'offline') return;
    const timer = setInterval(retry, RETRY_MS);
    const app = AppState.addEventListener('change', (s) => s === 'active' && retry());
    return () => {
      clearInterval(timer);
      app.remove();
    };
  }, [state, retry]);

  /** What the person typed wins, and is remembered when the car has a VIN to remember it by. */
  const save = (name: string) => {
    const v = { make: name.trim() };
    if (!v.make) return;
    setVehicle(v);
    setState('found');
    if (vin) keep(vin, v).catch(() => {});
  };
  return { state, vehicle, retry, save };
}
