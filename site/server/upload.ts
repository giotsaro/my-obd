import type { Car, CodeSpan, Parked, Reading, Scan, Trip } from '../src/types.js';
import { array, bad, BadInput, bool, code, codes, degrees, maybe, num, obj, positive, text, time, values, vinOf, type Check, type Obj } from './check.js';
import type { Db } from './db.js';

export type Row = { vin: string; kind: string; id: string; until: string; data: string };
type Item = { id: string; rows: Row[] };

const MAX_ITEMS = 20;
const MAX_POINTS = 5000;

const row = (vin: string, kind: string, id: string, data: object, until = id): Row => ({ vin, kind, id, until, data: JSON.stringify(data) });

const names: Check<string[]> = (v, what) => array(v, what).slice(0, 30).map((x) => (typeof x === 'string' && /^[a-zA-Z0-9]{1,30}$/.test(x) ? x : bad(what)));
const monitorsOf: Check<NonNullable<Scan['monitors']>> = (v, what) => {
  const o = obj(v, what);
  return { ready: names(o.ready, what), waiting: names(o.waiting, what) };
};
export function scanOf(v: unknown): Scan {
  const o = obj(v, 'scan');
  return {
    at: time(o.at, 'at'),
    stored: codes(o.stored, 'stored'),
    pending: codes(o.pending, 'pending'),
    permanent: maybe(o.permanent, codes, 'permanent'),
    checkEngine: maybe(o.checkEngine, bool, 'checkEngine'),
    milKm: maybe(o.milKm, positive, 'milKm'),
    milMinutes: maybe(o.milMinutes, positive, 'milMinutes'),
    clearedKm: maybe(o.clearedKm, positive, 'clearedKm'),
    clearedMinutes: maybe(o.clearedMinutes, positive, 'clearedMinutes'),
    warmUps: maybe(o.warmUps, positive, 'warmUps'),
    monitors: maybe(o.monitors, monitorsOf, 'monitors'),
  };
}

/** Each item is checked by itself, so a bad one does not hold up the rest. Unknown fields are dropped. */
const LISTS: Record<string, (o: Obj) => Item> = {
  cars(o) {
    const vin = vinOf(o.vin);
    const data: Car = { make: text(o.make, 'make'), model: maybe(o.model, text, 'model'), year: maybe(o.year, text, 'year') };
    return { id: vin, rows: [row(vin, 'car', '', data)] };
  },
  scans(o) {
    const data = scanOf(o);
    return { id: data.at, rows: [row(vinOf(o.vin), 'scan', data.at, data)] };
  },
  codes(o) {
    const data: CodeSpan = {
      code: code(o.code, 'code'),
      firstSeen: time(o.firstSeen, 'firstSeen'),
      notSeenAt: maybe(o.notSeenAt, time, 'notSeenAt'),
      goneAt: maybe(o.goneAt, time, 'goneAt'),
    };
    const id = `${data.firstSeen} ${data.code}`;
    return { id, rows: [row(vinOf(o.vin), 'code', id, data, time(o.updated, 'updated'))] };
  },
  readings(o) {
    const f = maybe(o.fuel, obj, 'fuel');
    const m = maybe(o.mileage, obj, 'mileage');
    const oil = maybe(o.oil, obj, 'oil');
    const data: Reading = {
      at: time(o.at, 'at'),
      voltage: maybe(o.voltage, num, 'voltage'),
      values: values(o.values, 'values'),
      fuel: f && { litres: positive(f.litres, 'fuel'), per: f.per === 'hour' ? 'hour' : '100km', estimated: f.estimated === true },
      restVoltage: maybe(o.restVoltage, positive, 'restVoltage'),
      mileage: m && { km: positive(m.km, 'mileage'), exact: m.exact === true },
      oil: oil && { km: positive(oil.km, 'oil'), every: positive(oil.every, 'oil'), left: maybe(oil.left, num, 'oil') },
    };
    return { id: data.at, rows: [row(vinOf(o.vin), 'reading', data.at, data)] };
  },
  parked(o) {
    const data: Parked = { at: time(o.at, 'at'), lat: degrees(o.lat, 90, 'lat'), lon: degrees(o.lon, 180, 'lon') };
    return { id: data.at, rows: [row(vinOf(o.vin), 'parked', data.at, data)] };
  },
  trips(o) {
    const vin = vinOf(o.vin);
    const id = time(o.id, 'id');
    const end = time(o.end, 'end');
    if (end < id) bad('end');
    const points = array(o.points ?? [], 'points');
    if (points.length > MAX_POINTS) bad('points');
    const path = points.map((p) => {
      const [seconds, lat, lon, kmh] = array(p, 'points');
      return [Math.round(positive(seconds, 'points')), degrees(lat, 90, 'points'), degrees(lon, 180, 'points'), Math.round(positive(kmh ?? 0, 'points'))];
    });
    const data: Trip = {
      id,
      end,
      km: positive(o.km, 'km'),
      maxSpeed: positive(o.maxSpeed, 'maxSpeed'),
      movingSeconds: maybe(o.movingSeconds, positive, 'movingSeconds'),
      litres: maybe(o.litres, positive, 'litres'),
      estimated: maybe(o.estimated, bool, 'estimated'),
      gaps: maybe(o.gaps, bool, 'gaps'),
      stops: array(o.stops ?? [], 'stops').map((v) => {
        const s = obj(v, 'stops');
        return {
          at: time(s.at, 'stops'),
          until: time(s.until, 'stops'),
          lat: maybe(s.lat, (x, w) => degrees(x, 90, w), 'stops'),
          lon: maybe(s.lon, (x, w) => degrees(x, 180, w), 'stops'),
        };
      }),
    };
    const rows = [row(vin, 'trip', id, data, end)];
    if (path.length) rows.push(row(vin, 'path', id, path, end));
    return { id, rows };
  },
};

export async function upload(db: Db, body: unknown) {
  const b = obj(body, 'body');
  if (b.version !== 1) bad('version');
  const saved: Record<string, string[]> = {};
  const errors: { list: string; index: number; id?: string; error: string }[] = [];
  const rows = new Map<string, Row>();
  let items = 0;
  for (const [name, check] of Object.entries(LISTS)) {
    const given = array(b[name] ?? [], name);
    if ((items += given.length) > MAX_ITEMS) bad(`more than ${MAX_ITEMS} items`);
    saved[name] = [];
    given.forEach((v, index) => {
      try {
        const item = check(obj(v, 'item'));
        // One statement must not touch the same row twice: of repeats, the later one counts.
        for (const r of item.rows) {
          const key = `${r.vin} ${r.kind} ${r.id}`;
          const other = rows.get(key);
          if (!other || r.until >= other.until) rows.set(key, r);
        }
        saved[name].push(item.id);
      } catch (e) {
        if (!(e instanceof BadInput)) throw e;
        const o = (v ?? {}) as Obj;
        const id = o.id ?? o.at ?? o.firstSeen ?? o.vin;
        errors.push({ list: name, index, id: typeof id === 'string' ? id.slice(0, 80) : undefined, error: e.message });
      }
    });
  }
  if (rows.size) {
    // An upload that was delayed must not undo a later one of the same item.
    await db.query(
      `INSERT INTO obd.records (vin, kind, id, until, data)
       SELECT vin, kind, id, until, data FROM json_to_recordset($1::json) AS x(vin text, kind text, id text, until text, data text)
       ON CONFLICT (vin, kind, id) DO UPDATE SET until = excluded.until, data = excluded.data WHERE excluded.until >= records.until`,
      [JSON.stringify([...rows.values()])],
    );
  }
  return { saved, errors, rows: [...rows.values()] };
}
