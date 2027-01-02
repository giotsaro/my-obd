import { Pool } from 'pg';

export type Db = {
  query<T>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
  /** Several statements at once, without parameters. */
  exec(text: string): Promise<unknown>;
};

/**
 * `records.id` is the time of an item, or empty for the one 'car' row of a car. A trip's path is a row of its
 * own ('path'), so that the list of trips stays small. Times are ISO text and compare as text.
 * `notices` are the occasions already told about, so that each is told once.
 * The tables are in a schema of their own because Supabase opens `public` to its web API.
 */
const SCHEMA = `
BEGIN;
SELECT pg_advisory_xact_lock(20261229);
CREATE SCHEMA IF NOT EXISTS obd;
CREATE TABLE IF NOT EXISTS obd.records (
  vin text NOT NULL, kind text NOT NULL, id text COLLATE "C" NOT NULL, until text COLLATE "C" NOT NULL, data text NOT NULL,
  PRIMARY KEY (vin, kind, id));
CREATE TABLE IF NOT EXISTS obd.commands (
  id uuid PRIMARY KEY, vin text NOT NULL, codes text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
  expires timestamptz NOT NULL, status text NOT NULL DEFAULT 'open', result text);
CREATE TABLE IF NOT EXISTS obd.devices (endpoint text PRIMARY KEY, data text NOT NULL, created timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS obd.notices (vin text NOT NULL, id text NOT NULL, created timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (vin, id));
ALTER TABLE obd.devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE obd.notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE obd.records ENABLE ROW LEVEL SECURITY;
ALTER TABLE obd.commands ENABLE ROW LEVEL SECURITY;
COMMIT;`;

export function connect(url: string | undefined): Db | undefined {
  if (!url) return undefined;
  const u = new URL(url);
  // pg would take sslmode from the address and then ignore the setting below.
  u.searchParams.delete('sslmode');
  // Supabase signs its certificates itself, so they do not pass the usual check. The link is still encrypted.
  const pool = new Pool({ connectionString: u.toString(), max: 3, idleTimeoutMillis: 10000, ssl: { rejectUnauthorized: false } });
  // Without this, a connection that drops while idle would end the process.
  pool.on('error', (e) => console.error(e.message));
  return { query: (text, params) => pool.query(text, params) as never, exec: (text) => pool.query(text) };
}

const ready = new WeakMap<Db, Promise<unknown>>();

/** Creates the tables in a new database, once for each running copy of the server. */
export function prepare(db: Db): Promise<unknown> {
  let p = ready.get(db);
  if (!p) {
    p = db.exec(SCHEMA).catch((e) => {
      ready.delete(db);
      throw e;
    });
    ready.set(db, p);
  }
  return p;
}
