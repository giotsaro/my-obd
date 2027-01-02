import { readOnly } from '../../src/obd/terminal';
import type { Mileage, Oil, Scan } from './types';

/** What the app says about itself, straight from the phone. Nothing of it is stored. */
export type Phone = {
  state: 'idle' | 'connecting' | 'connected' | 'asleep' | 'waiting';
  link?: 'wifi' | 'ble' | 'demo';
  adapter?: string;
  vin?: string;
  error?: string;
  /** What the adapter said when it did not speak as expected. */
  report?: string;
  busy?: 'scan' | 'clear';
  /** The drive going on. */
  trip?: { start: string; km: number; maxSpeed: number; movingSeconds?: number; litres?: number };
  terminal: 'closed' | 'opening' | 'open';
  /** The last check, also when it found nothing new. */
  scan?: Scan;
  remoteClear?: boolean;
  mileage?: Mileage;
  oil?: Oil;
  savedAt?: string;
};
/** What the site may say to the app's terminal. The app checks the command again. */
export type ToTerminal = { do: 'open' } | { do: 'send'; cmd: string; lineFeed?: true } | { do: 'close' };
export type FromTerminal = { n: number; text: string };

const STATES = ['idle', 'connecting', 'connected', 'asleep', 'waiting'] as const;
const text = (v: unknown, longest = 200) => (typeof v === 'string' && v ? v.slice(0, longest) : undefined);
const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const time = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : undefined);
const one = <T extends string>(v: unknown, of: readonly T[]) => of.find((x) => x === v);
const codes = (v: unknown) => (Array.isArray(v) && v.every((c) => typeof c === 'string') ? (v as string[]) : undefined);

/** Whatever arrives must not break the page, also from an older or newer app. undefined if it is not such a message. */
export function phoneOf(message: unknown): Phone | undefined {
  const m = (message ?? {}) as Record<string, any>;
  const state = one(m.state, STATES);
  if (!state) return undefined;
  const { trip, scan, mileage, oil } = m;
  const [total, changed, every] = [number(mileage?.km), number(oil?.km), number(oil?.every)];
  const [start, km, at, stored] = [time(trip?.start), number(trip?.km), time(scan?.at), codes(scan?.stored)];
  const [ready, waiting] = [codes(scan?.monitors?.ready), codes(scan?.monitors?.waiting)];
  return {
    state,
    link: one(m.link, ['wifi', 'ble', 'demo']),
    adapter: text(m.adapter),
    vin: text(m.vin, 17),
    error: text(m.error, 1000),
    report: text(m.report, 20000),
    busy: one(m.busy, ['scan', 'clear']),
    trip: start && km !== undefined ? { start, km, maxSpeed: number(trip.maxSpeed) ?? 0, movingSeconds: number(trip.movingSeconds), litres: number(trip.litres) } : undefined,
    terminal: one(m.terminal, ['closed', 'opening', 'open']) ?? 'closed',
    scan: at && stored ? { at, stored, pending: codes(scan.pending) ?? [], permanent: codes(scan.permanent), checkEngine: typeof scan.checkEngine === 'boolean' ? scan.checkEngine : undefined, milKm: number(scan.milKm), milMinutes: number(scan.milMinutes), clearedKm: number(scan.clearedKm), clearedMinutes: number(scan.clearedMinutes), warmUps: number(scan.warmUps), monitors: ready && waiting ? { ready, waiting } : undefined } : undefined,
    remoteClear: typeof m.remoteClear === 'boolean' ? m.remoteClear : undefined,
    mileage: total === undefined ? undefined : { km: total, exact: mileage.exact === true },
    oil: changed === undefined || every === undefined ? undefined : { km: changed, every, left: number(oil.left) },
    savedAt: time(m.savedAt),
  };
}

const codesIn = (s: Scan) => JSON.stringify([s.stored, s.pending, s.permanent ?? []].map((c) => [...c].sort()));
/** The app uploads a check only when the codes change; the newest one is shown in place of the one it repeats. */
export function withLatest(scans: Scan[], latest?: Scan): Scan[] {
  const [last, ...older] = scans;
  if (!latest || (last && last.at >= latest.at)) return scans;
  return last && codesIn(last) === codesIn(latest) ? [latest, ...older] : [latest, ...scans];
}

const MAX_LOG = 100000;
export type Log = { n: number; text: string };
/** Adds what the terminal said. Each opening counts from 1 again. */
export function addToLog(log: Log, { n, text }: FromTerminal): Log {
  if (n !== 1 && n <= log.n) return log;
  const missed = n > log.n + 1 && log.n > 0 ? '\n[ნაწილი გზაში დაიკარგა]\n' : '';
  const again = n === 1 && log.text && !log.text.endsWith('\n') ? '\n' : '';
  return { n, text: (log.text + again + missed + text).slice(-MAX_LOG) };
}

/**
 * The app's own list of questions, less ATSP: an adapter may keep that one after it is switched off, and ATTP does the
 * same without keeping it. undefined if it may not be sent.
 */
export function question(typed: string): string | undefined {
  const c = readOnly(typed.trim());
  return c?.startsWith('ATSP') ? undefined : c;
}
export const REFUSED = 'ეს ბრძანება არ გაიგზავნა. ტერმინალი მხოლოდ წამკითხველ ბრძანებებს აგზავნის: კოდების წაშლა და მანქანაში ჩაწერა აქედან არ შეიძლება.';
export const QUICK: [command: string, what: string][] = [['ATI', 'ადაპტერი'], ['ATRV', 'ძაბვა'], ['ATDP', 'პროტოკოლი'], ['0100', 'მანქანა'], ['010C', 'ბრუნი'], ['010D', 'სიჩქარე'], ['03', 'კოდები'], ['0902', 'VIN']];
