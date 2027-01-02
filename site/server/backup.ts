import type { Db } from './db.js';

/** A reply of the host may not be larger than 4.5 MB, so the whole is given in parts. */
const PART = 2_000_000;
const MAX_ROWS = 1000;

/** Everything stored, in order, from after the given row on. */
export async function backup(db: Db, after: [vin: string, kind: string, id: string] | undefined): Promise<string> {
  const { rows } = await db.query<{ vin: string; kind: string; id: string; until: string; data: string }>(
    `SELECT vin, kind, id, until, data FROM (
       SELECT *, sum(octet_length(data)) OVER (ORDER BY vin, kind, id) - octet_length(data) AS before FROM (
         SELECT * FROM obd.records WHERE $1::text IS NULL OR (vin, kind, id) > ($1, $2, $3) ORDER BY vin, kind, id LIMIT ${MAX_ROWS}) AS following
     ) AS part WHERE before < ${PART} ORDER BY vin, kind, id`,
    after ?? [null, '', ''],
  );
  const last = rows.at(-1);
  const commands = after ? [] : (await db.query('SELECT id, vin, codes, created, status, result FROM obd.commands ORDER BY created')).rows;
  const records = rows.map(({ data, ...r }) => `${JSON.stringify(r).slice(0, -1)},"data":${data}}`);
  return `{"records":[${records}],"commands":${JSON.stringify(commands)},"next":${last ? JSON.stringify([last.vin, last.kind, last.id]) : 'null'}}`;
}
