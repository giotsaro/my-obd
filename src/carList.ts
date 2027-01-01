import type { CodeLog } from './codeLog';
import type { SavedScan } from './history';
import type { Trip } from './trip';

export type CarRow = { vin?: string; now: boolean; last?: string; trips: number; km: number; /** At the last check; undefined if never checked. */ codes?: number };

type Known = { trips: Trip[]; scans: SavedScan[]; codeLog: CodeLog; parked: { vin?: string; at: string }[]; lastCar?: { vin?: string; at: string } };

/** Every car the app has been connected to, the newest connection first. `now` is the one being read. */
export function listCars({ trips, scans, codeLog, parked, lastCar }: Known, now?: { vin?: string }, except?: string): CarRow[] {
  const last = new Map<string | undefined, string>();
  const seen = (vin: string | undefined, at: string) => {
    const old = last.get(vin);
    if (!old || Date.parse(at) > Date.parse(old)) last.set(vin, at);
  };
  // Each connection checks the codes, so this names every car, also after its trips and scans were dropped.
  for (const [vin, at] of Object.entries(codeLog.checked)) seen(vin || undefined, at);
  for (const t of trips) seen(t.vin, t.end);
  for (const x of [...scans, ...parked, ...(lastCar ? [lastCar] : [])]) seen(x.vin, x.at);
  if (now && !last.has(now.vin)) last.set(now.vin, new Date().toISOString());

  const rows = [...last].filter(([vin]) => !except || vin !== except).map(([vin, at]): CarRow => {
    const own = trips.filter((t) => t.vin === vin);
    const scan = scans.find((x) => x.vin === vin);
    return {
      vin,
      now: !!now && now.vin === vin,
      last: at,
      trips: own.length,
      km: own.reduce((km, t) => km + t.km, 0),
      codes: scan && new Set([...scan.stored, ...scan.pending, ...(scan.permanent ?? [])]).size,
    };
  });
  return rows.sort((a, b) => Number(b.now) - Number(a.now) || Date.parse(b.last!) - Date.parse(a.last!));
}
