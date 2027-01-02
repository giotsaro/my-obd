import AsyncStorage from '@react-native-async-storage/async-storage';
import type { CodeLog } from './codeLog';
import type { FreezeFrame, ScanResult } from './obd/elm327';
import type { FuelUse } from './obd/fuel';
import type { Place } from './parking';
import type { RoutePoint, Trip } from './trip';
import type { Item } from './upload';
import type { Vehicle } from './vehicle';

/** Where the history lives on the phone. */
export const TRIPS_KEY = 'trips';
export const SCANS_KEY = 'scans';
export const CODES_KEY = 'codes';
export const READINGS_KEY = 'readings';
export const PARKED_KEY = 'parked';
export const VEHICLE_PREFIX = 'vehicle:';
/** Routes are large, so each has its own entry and is read only when needed. */
export const routeKey = (start: string) => `route:${start}`;

export type SavedScan = ScanResult & { at: string; vin?: string; /** Saved before clearing, which erases it from the car. */ freezeFrame?: FreezeFrame };
/** The last values of one drive. */
export type SavedReading = { at: string; vin?: string; voltage?: number; values: Record<number, number>; fuel?: FuelUse;
  /** The lowest battery voltage with the engine off. */
  restVoltage?: number;
  mileage?: { km: number; exact: boolean };
  oil?: { km: number; every: number; left?: number };
};
export type ParkedCar = Place & { vin?: string };

const MAX_READINGS = 200;

export async function load<T>(key: string): Promise<T | undefined> {
  const s = await AsyncStorage.getItem(key).catch(() => null);
  return s ? JSON.parse(s) : undefined;
}

export const loadRoute = async (start: string) => (await load<RoutePoint[]>(routeKey(start))) ?? [];

/** Where each car was left. */
export async function loadParked(): Promise<ParkedCar[]> {
  const saved = await load<ParkedCar | ParkedCar[]>(PARKED_KEY);
  // Earlier versions knew one car.
  return saved ? (Array.isArray(saved) ? saved : [saved]) : [];
}

export async function addReading(r: SavedReading): Promise<void> {
  const all = (await load<SavedReading[]>(READINGS_KEY)) ?? [];
  await AsyncStorage.setItem(READINGS_KEY, JSON.stringify([r, ...all].slice(0, MAX_READINGS)));
}

/** Everything the site can have. The trip that is still going on (`current`) waits until it ends. */
export async function historyItems(current?: string): Promise<Item[]> {
  const names = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(VEHICLE_PREFIX));
  const [trips, scans, codes, readings, parked, cars] = await Promise.all([
    load<Trip[]>(TRIPS_KEY),
    load<SavedScan[]>(SCANS_KEY),
    load<CodeLog>(CODES_KEY),
    load<SavedReading[]>(READINGS_KEY),
    loadParked(),
    Promise.all(names.map(async (k) => ({ vin: k.slice(VEHICLE_PREFIX.length), ...(await load<Vehicle>(k)) }))),
  ]);
  const dated = <T extends { at: string; vin?: string }>(list: Item['list'], all: T[], body: (x: T) => object): Item[] =>
    all.map((x) => ({ list, id: x.at, key: `${x.vin ?? ''} ${x.at}`, mark: '1', body: async () => body(x) }));
  return [
    ...cars.map((c): Item => ({ list: 'cars', id: c.vin, key: c.vin, mark: JSON.stringify(c), body: async () => c })),
    ...dated('parked', parked, ({ latitude, longitude, at, vin }) => ({ lat: latitude, lon: longitude, at, vin })),
    ...dated('scans', scans ?? [], ({ freezeFrame, ...scan }) => scan),
    ...(codes?.events ?? []).map((c): Item => ({
      list: 'codes', id: `${c.firstSeen} ${c.code}`, key: `${c.vin ?? ''} ${c.firstSeen} ${c.code}`, mark: c.updated, body: async () => c,
    })),
    ...dated('readings', readings ?? [], ({ at, vin, voltage, values, fuel, restVoltage, mileage, oil }) => ({
      at, vin, voltage, values, restVoltage, mileage, oil, fuel: fuel && { litres: fuel.litres, per: fuel.per, estimated: fuel.estimated },
    })),
    ...(trips ?? [])
      .filter((t) => t.start !== current)
      .map(({ start, stops, ...t }): Item => ({
        list: 'trips',
        id: start,
        key: `${t.vin ?? ''} ${start}`,
        mark: t.end,
        body: async () => ({
          id: start,
          ...t,
          stops: stops?.map(({ latitude, longitude, ...s }) => ({ ...s, lat: latitude, lon: longitude })),
          points: await loadRoute(start),
        }),
      })),
  ];
}
