import { randomUUID } from 'node:crypto';
import { REASONS, type Command } from '../src/types.js';
import { bad, code, codes, maybe, obj, text, time, values, vinOf } from './check.js';
import type { Db } from './db.js';
import { scanOf } from './upload.js';

/** Long enough for the app's once-a-minute check, short enough that nothing runs when nobody expects it any more. */
const MINUTES = 5;

const COLUMNS = `id, vin, codes, created, expires, result,
  greatest(0, floor(extract(epoch FROM expires - now())))::int AS seconds,
  CASE WHEN status = 'open' AND expires <= now() THEN 'expired' ELSE status END AS status`;
type Row = { id: string; vin: string; codes: string; created: Date; expires: Date; seconds: number; status: Command['status']; result: string | null };

const show = (r: Row): Command => ({
  id: r.id,
  type: 'clear',
  vin: r.vin,
  codes: JSON.parse(r.codes),
  created: r.created.toISOString(),
  expires: r.expires.toISOString(),
  expiresInSeconds: r.seconds,
  status: r.status,
  ...(r.result ? { result: JSON.parse(r.result) } : {}),
});

export const isId = (s: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s);

export async function createCommand(db: Db, body: unknown): Promise<Command> {
  const b = obj(body, 'body');
  const vin = vinOf(b.vin);
  const shown = codes(b.codes, 'codes');
  if (!shown.length || shown.length > 100) bad('codes');
  // Only the newest request counts.
  await db.query("UPDATE obd.commands SET status = 'cancelled' WHERE vin = $1 AND status = 'open'", [vin]);
  const { rows } = await db.query<Row>(
    `INSERT INTO obd.commands (id, vin, codes, expires) VALUES ($1, $2, $3, now() + interval '${MINUTES} minutes') RETURNING ${COLUMNS}`,
    [randomUUID(), vin, JSON.stringify(shown)],
  );
  return show(rows[0]);
}

export async function openCommands(db: Db): Promise<Command[]> {
  return (await db.query<Row>(`SELECT ${COLUMNS} FROM obd.commands WHERE status = 'open' AND expires > now()`)).rows.map(show);
}

export async function lastCommands(db: Db, vin: string): Promise<Command[]> {
  return (await db.query<Row>(`SELECT ${COLUMNS} FROM obd.commands WHERE vin = $1 ORDER BY created DESC LIMIT 20`, [vin])).rows.map(show);
}

export async function cancelCommand(db: Db, id: string): Promise<void> {
  await db.query("UPDATE obd.commands SET status = 'cancelled' WHERE id = $1 AND status = 'open'", [id]);
}

/** The app's answer. The first one stands, also when it comes after the time ran out or the request was withdrawn: it says what really happened. */
export async function answerCommand(db: Db, id: string, body: unknown): Promise<Command | undefined> {
  const b = obj(body, 'body');
  const status = b.status === 'done' || b.status === 'refused' || b.status === 'failed' ? b.status : bad('status');
  const reason = maybe(b.reason, text, 'reason');
  if (reason !== undefined && !(reason in REASONS)) bad('reason');
  const freeze = maybe(b.freezeFrame, obj, 'freezeFrame');
  const result = {
    at: time(b.at, 'at'),
    reason,
    before: maybe(b.before, scanOf, 'before'),
    after: maybe(b.after, scanOf, 'after'),
    freezeFrame: freeze && { code: maybe(freeze.code, code, 'freezeFrame'), values: values(freeze.values, 'freezeFrame') },
  };
  await db.query('UPDATE obd.commands SET status = $2, result = $3 WHERE id = $1 AND result IS NULL', [id, status, JSON.stringify(result)]);
  const { rows } = await db.query<Row>(`SELECT ${COLUMNS} FROM obd.commands WHERE id = $1`, [id]);
  return rows[0] && show(rows[0]);
}
