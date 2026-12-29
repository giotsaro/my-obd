import type { ScanResult } from './obd/elm327';

/** When a confirmed code came on: after `notSeenAt` (if known) and no later than `firstSeen`. */
export type CodeEvent = { vin?: string; code: string; firstSeen: string; notSeenAt?: string; goneAt?: string; updated: string };
export type CodeLog = { events: CodeEvent[]; /** The last check of each car. */ checked: Record<string, string> };

const MAX_EVENTS = 500;

export function noteCodes(log: CodeLog, scan: ScanResult & { at: string; vin?: string }): CodeLog {
  const { at, vin } = scan;
  const codes = new Set(scan.stored);
  const open = (e: CodeEvent) => e.vin === vin && !e.goneAt;
  const events = log.events.map((e) => (open(e) && !codes.has(e.code) ? { ...e, goneAt: at, updated: at } : e));
  const known = new Set(events.filter(open).map((e) => e.code));
  const fresh = [...codes].filter((c) => !known.has(c)).map((code) => ({ vin, code, firstSeen: at, notSeenAt: log.checked[vin ?? ''], updated: at }));
  return { events: [...fresh, ...events].slice(0, MAX_EVENTS), checked: { ...log.checked, [vin ?? '']: at } };
}

export const findCode = (log: CodeLog, vin: string | undefined, code: string) => log.events.find((e) => e.vin === vin && e.code === code && !e.goneAt);
