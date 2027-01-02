import { channelName, isAllowed, isKey, MIN_KEY, noCookie, sessionCookie } from './auth.js';
import type { Car, Listed, Point, Reading } from '../src/types.js';
import { array, bad, BadInput, obj, time } from './check.js';
import { answerCommand, cancelCommand, createCommand, isId, lastCommands, openCommands } from './commands.js';
import { prepare, type Db } from './db.js';
import { backup } from './backup.js';
import { notify, pushKeys, send, sendAll, subscribe, subscriptionOf, unsubscribe, type Send } from './push.js';
import { upload } from './upload.js';
import { lookUpCar } from './vin.js';

export type Env = { SITE_KEY?: string; SUPABASE_URL?: string; SUPABASE_PUBLISHABLE_KEY?: string };

const MAX_BODY = 2_000_000;
const MAX_SCANS = 50;
const MAX_CODES = 500;
const MAX_TRIPS = 2000;
/** For the map of many trips at once. */
const MAX_PATHS = 300;
const MAX_PATH_POINTS = 200;

class Fail extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const reply = (text: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(text, { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
const json = (data: unknown, status?: number, headers?: Record<string, string>) => reply(JSON.stringify(data), status, headers);

async function read(r: Request): Promise<unknown> {
  // A page on another site cannot send this type without asking first.
  if (!r.headers.get('Content-Type')?.startsWith('application/json')) throw new Fail(415, 'Content-Type');
  if (Number(r.headers.get('Content-Length') ?? 0) > MAX_BODY) throw new Fail(413, 'too large');
  const s = await r.text();
  if (s.length > MAX_BODY) throw new Fail(413, 'too large');
  try {
    return JSON.parse(s);
  } catch {
    throw new Fail(400, 'JSON');
  }
}

/** The newest paths since `from`, each thinned out: a map of many trips does not need every point. */
async function readPaths(db: Db, vin: string, from: string) {
  const { rows } = await db.query<{ id: string; data: string }>(
    "SELECT id, data FROM obd.records WHERE vin = $1 AND kind = 'path' AND id >= $2 ORDER BY id DESC LIMIT $3",
    [vin, from, MAX_PATHS],
  );
  return Object.fromEntries(
    rows.map((r) => {
      const points = JSON.parse(r.data) as Point[];
      const step = Math.ceil(points.length / MAX_PATH_POINTS);
      return [r.id, points.filter((_, i) => i % step === 0 || i === points.length - 1).map(([, lat, lon]) => [lat, lon])];
    }),
  );
}

const mileageOf = (r: Reading) => r.mileage?.km ?? r.values[166];
const REAL_VIN = /^[A-HJ-NPR-Z0-9]{17}$/;

/** The car used last comes first. One without a name is looked up, once for each running copy of the server. */
async function listCars(db: Db, lookUp: typeof lookUpCar, tried: Set<string>) {
  // Times of codes are left out: they may lie before the first time the app was used.
  const { rows } = await db.query<{ vin: string; car: string | null; first: string | null; last: string | null; trips: number; km: number | null; scan: string | null; reading: string | null }>(
    `SELECT vin, max(data) FILTER (WHERE kind = 'car') AS car,
       min(id) FILTER (WHERE kind IN ('reading', 'scan', 'trip')) AS first, max(until) FILTER (WHERE kind IN ('reading', 'scan', 'trip')) AS last,
       (count(*) FILTER (WHERE kind = 'trip'))::int AS trips, sum((data::json->>'km')::float8) FILTER (WHERE kind = 'trip') AS km,
       (array_agg(data ORDER BY id DESC) FILTER (WHERE kind = 'scan'))[1] AS scan,
       (array_agg(data ORDER BY id DESC) FILTER (WHERE kind = 'reading' AND (data::json->'values'->'166' IS NOT NULL OR data::json->'mileage' IS NOT NULL)))[1] AS reading
     FROM obd.records GROUP BY vin ORDER BY max(until) DESC`,
  );
  return Promise.all(
    rows.map(async (r): Promise<Listed> => {
      let car: Car | null = r.car ? JSON.parse(r.car) : null;
      if (!car && REAL_VIN.test(r.vin) && !tried.has(r.vin)) {
        tried.add(r.vin);
        try {
          car = (await lookUp(r.vin)) ?? null;
          // What the app has sent meanwhile stays.
          if (car) await db.query("INSERT INTO obd.records (vin, kind, id, until, data) VALUES ($1, 'car', '', '', $2) ON CONFLICT DO NOTHING", [r.vin, JSON.stringify(car)]);
        } catch (e) {
          tried.delete(r.vin);
          console.error((e as Error).message);
        }
      }
      return {
        vin: r.vin, car, first: r.first ?? undefined, last: r.last ?? undefined, trips: r.trips, km: r.km ?? undefined,
        scan: r.scan ? JSON.parse(r.scan) : undefined, mileage: r.reading ? mileageOf(JSON.parse(r.reading)) : undefined,
      };
    }),
  );
}

/** Items are stored as JSON and passed on as they are. */
async function readCar(db: Db, vin: string): Promise<string> {
  const newest = async (kind: string, limit: number) =>
    (await db.query<{ data: string }>('SELECT data FROM obd.records WHERE vin = $1 AND kind = $2 ORDER BY id DESC LIMIT $3', [vin, kind, limit])).rows.map((r) => r.data);
  const [reading, parked, scans, codes, trips, commands] = await Promise.all([
    newest('reading', 1),
    newest('parked', 1),
    newest('scan', MAX_SCANS),
    newest('code', MAX_CODES),
    newest('trip', MAX_TRIPS),
    lastCommands(db, vin),
  ]);
  return `{"reading":${reading[0] ?? 'null'},"parked":${parked[0] ?? 'null'},"scans":[${scans}],"codes":[${codes}],"trips":[${trips}],"commands":${JSON.stringify(commands)}}`;
}

export function createHandler(env: Env, db: Db | undefined, lookUp = lookUpCar, via: Send = send) {
  const tried = new Set<string>();
  let wokenAt = 0;
  async function handle(r: Request): Promise<Response> {
    const key = (env.SITE_KEY ?? '').trim();
    // Printable ASCII only: the app sends the key in a header.
    if (key.length < MIN_KEY || !/^[\x21-\x7e]+$/.test(key)) {
      throw new Fail(503, `გასაღები ჯერ არ არის დაყენებული. Vercel-ში დაამატეთ SITE_KEY: მინიმუმ ${MIN_KEY} სიმბოლო, ლათინური ასოები და ციფრები.`);
    }
    const url = new URL(r.url);
    const [, , name, id] = url.pathname.split('/');
    const route = `${r.method} ${name}${id === undefined ? '' : '/id'}`;

    if (route === 'POST login') {
      const b = (await read(r)) as { key?: unknown } | null;
      if (typeof b?.key !== 'string' || !isKey(b.key, key)) throw new Fail(401, 'გასაღები არასწორია.');
      return json({}, 200, { 'Set-Cookie': sessionCookie(key) });
    }
    if (route === 'POST logout') return json({}, 200, { 'Set-Cookie': noCookie });
    // The host calls this a few times a day, because the free database is stopped after a quiet week. It tells nothing, so anyone may.
    if (route === 'GET awake') {
      if (!db) throw new Fail(503, 'db');
      if (Date.now() - wokenAt > 60000) {
        wokenAt = Date.now();
        await prepare(db);
        for (const table of ['records', 'commands', 'devices', 'notices']) await db.query(`SELECT count(*) FROM obd.${table}`);
      }
      return json({ ok: true });
    }
    if (!isAllowed(r, key)) throw new Fail(401, 'შეიყვანეთ გასაღები.');
    if (route === 'GET ping') return json({ ok: true, version: 1 });
    if (route === 'GET realtime') {
      if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) throw new Fail(503, 'realtime');
      return json({ url: env.SUPABASE_URL, key: env.SUPABASE_PUBLISHABLE_KEY, channel: channelName(key) });
    }

    if (!db) throw new Fail(503, 'ბაზა ჯერ არ არის მიერთებული. Vercel-ში პროექტს მიაერთეთ Supabase.');
    await prepare(db);
    const vin = url.searchParams.get('vin') ?? '';

    if (route === 'POST upload') {
      const { rows, ...answer } = await upload(db, await read(r));
      // What is stored is stored, also when nobody could be told.
      await notify(db, key, url.origin, rows, via).catch((e) => console.error('notify', e));
      return json(answer);
    }
    if (route === 'GET push') return json({ key: pushKeys(key).publicKey });
    if (route === 'POST push') {
      await subscribe(db, subscriptionOf(await read(r)));
      return json({});
    }
    if (route === 'DELETE push') {
      await unsubscribe(db, obj(await read(r), 'body').endpoint);
      return json({});
    }
    if (r.method === 'POST' && name === 'push' && id === 'test') {
      const endpoint = obj(await read(r), 'body').endpoint;
      return json({ sent: await sendAll(db, key, url.origin, { title: 'ჩემი OBD', body: 'შეტყობინებები მუშაობს.', url: '/#/' }, via, typeof endpoint === 'string' ? endpoint : bad('endpoint')) });
    }
    if (route === 'POST backup') {
      const { after } = obj(await read(r), 'body');
      const from = after == null ? undefined : array(after, 'after');
      if (from && (from.length !== 3 || from.some((x) => typeof x !== 'string'))) bad('after');
      return reply(await backup(db, from as [string, string, string] | undefined));
    }
    if (route === 'GET commands') return json({ commands: await openCommands(db) });
    if (route === 'POST commands') return json(await createCommand(db, await read(r)));
    if (name === 'commands' && id !== undefined) {
      if (!isId(id)) throw new Fail(404, 'not found');
      if (r.method === 'POST') {
        const c = await answerCommand(db, id, await read(r));
        if (!c) throw new Fail(404, 'not found');
        return json(c);
      }
      if (r.method === 'DELETE') {
        await cancelCommand(db, id);
        return json({});
      }
    }
    if (route === 'GET cars') return json(await listCars(db, lookUp, tried));
    if (route === 'GET car') return reply(await readCar(db, vin));
    if (route === 'DELETE car') {
      await db.query('DELETE FROM obd.records WHERE vin = $1', [vin]);
      await db.query('DELETE FROM obd.commands WHERE vin = $1', [vin]);
      await db.query('DELETE FROM obd.notices WHERE vin = $1', [vin]);
      return json({});
    }
    if (route === 'GET paths') return json(await readPaths(db, vin, time(url.searchParams.get('from'), 'from')));
    const trip = url.searchParams.get('id') ?? '';
    if (route === 'GET path') {
      const { rows } = await db.query<{ data: string }>("SELECT data FROM obd.records WHERE vin = $1 AND kind = 'path' AND id = $2", [vin, trip]);
      return reply(rows[0]?.data ?? '[]');
    }
    if (route === 'DELETE trip') {
      await db.query("DELETE FROM obd.records WHERE vin = $1 AND kind IN ('trip', 'path') AND id = $2", [vin, trip]);
      return json({});
    }
    throw new Fail(404, 'not found');
  }

  return async (r: Request): Promise<Response> => {
    try {
      return await handle(r);
    } catch (e) {
      if (e instanceof Fail) return json({ error: e.message }, e.status);
      if (e instanceof BadInput) return json({ error: e.message }, 400);
      console.error(e);
      return json({ error: 'სერვერის შეცდომა. სცადეთ ცოტა ხანში.' }, 500);
    }
  };
}
