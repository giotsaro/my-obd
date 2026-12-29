/** Checks for what comes from outside. A failed one names the field. */
export class BadInput extends Error {}

export type Obj = Record<string, unknown>;
export type Check<T> = (v: unknown, what: string) => T;

export const bad = (what: string): never => {
  throw new BadInput(what);
};
export const obj: Check<Obj> = (v, what) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : bad(what));
export const array: Check<unknown[]> = (v, what) => (Array.isArray(v) ? v : bad(what));
export const num: Check<number> = (v, what) => (typeof v === 'number' && Number.isFinite(v) ? v : bad(what));
export const positive: Check<number> = (v, what) => (num(v, what) >= 0 ? (v as number) : bad(what));
export const bool: Check<boolean> = (v, what) => (typeof v === 'boolean' ? v : bad(what));
export const text: Check<string> = (v, what) => (typeof v === 'string' && v !== '' && v.length <= 80 && !v.includes('\0') ? v : bad(what));
export const maybe = <T>(v: unknown, check: Check<T>, what: string): T | undefined => (v === undefined || v === null ? undefined : check(v, what));
/** Times are compared as text, so only the form that toISOString gives is taken. */
export const time: Check<string> = (v, what) => {
  const t = Date.parse(text(v, what));
  return !Number.isNaN(t) && new Date(t).toISOString() === v ? v : bad(what);
};
/** A car that does not give its VIN has an empty one. */
export const vinOf = (v: unknown): string => {
  const s = v === undefined || v === null || v === '' ? '' : text(v, 'vin');
  return s === '' || /^[A-Z0-9]{11,17}$/.test(s) ? s : bad('vin');
};
export const code: Check<string> = (v, what) => (typeof v === 'string' && /^[PCBU][0-9A-F]{4}$/.test(v) ? v : bad(what));
export const codes: Check<string[]> = (v, what) => array(v, what).map((c) => code(c, what));
export const degrees = (v: unknown, max: number, what: string): number => (Math.abs(num(v, what)) <= max ? Math.round((v as number) * 1e5) / 1e5 : bad(what));
export const values: Check<Record<string, number>> = (v, what) =>
  Object.fromEntries(Object.entries(obj(v, what)).map(([pid, x]) => [/^\d{1,3}$/.test(pid) ? pid : bad(what), num(x, what)]));
