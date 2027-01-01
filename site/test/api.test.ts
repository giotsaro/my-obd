import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Db } from '../server/db.js';
import { createHandler } from '../server/handler.js';

const KEY = 'test-key-0123456789';
const VIN = 'KNDCB3LC8K5000000';
const db = new PGlite();
const lookedUp: string[] = [];
let network = true;
const handler = createHandler({ SITE_KEY: KEY }, db as unknown as Db, async (vin) => {
  lookedUp.push(vin);
  if (!network) throw new Error('no network');
  return vin.startsWith('3FA') ? { make: 'FORD', model: 'Fusion', year: '2016' } : undefined;
});

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = { Authorization: `Bearer ${KEY}` }) {
  const r = await handler(
    new Request(`https://site.test/api/${path}`, { method, headers: { ...headers, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) }),
  );
  return { status: r.status, body: JSON.parse(await r.text()), cookie: r.headers.get('Set-Cookie')?.split(';')[0] };
}
const upload = (lists: object) => call('POST', 'upload', { version: 1, ...lists });
const car = async (vin = VIN) => (await call('GET', `car?vin=${vin}`)).body;

const trip = (more: object = {}) => ({
  id: '2026-12-28T08:00:00.000Z', vin: VIN, end: '2026-12-28T08:30:00.000Z', km: 20, maxSpeed: 90, movingSeconds: 1500, litres: 1.2, estimated: true,
  stops: [{ at: '2026-12-28T08:10:00.000Z', until: '2026-12-28T08:14:00.000Z', lat: 41.7, lon: 44.8 }, { at: '2026-12-28T08:20:00.000Z', until: '2026-12-28T08:23:00.000Z' }],
  points: [[0, 41.7000001, 44.8, 0], [10, 41.701, 44.801, 40]],
  ...more,
});
const scan = (at: string, stored: string[] = []) => ({ at, vin: VIN, stored, pending: [] });

test('nothing is given out without the key', async () => {
  for (const [m, p] of [['GET', 'ping'], ['GET', 'cars'], ['GET', `car?vin=${VIN}`], ['GET', 'path'], ['GET', 'paths'], ['GET', 'commands'], ['GET', 'realtime'], ['DELETE', 'car'], ['DELETE', 'trip']]) {
    assert.equal((await call(m, p, undefined, {})).status, 401, `${m} ${p}`);
    assert.equal((await call(m, p, undefined, { Authorization: 'Bearer wrong-key-0123456789' })).status, 401);
  }
  assert.equal((await call('POST', 'upload', {}, {})).status, 401);
  assert.equal((await call('POST', 'commands', {}, {})).status, 401);
  assert.equal((await call('GET', 'ping')).status, 200);
});

test('a missing or short key closes the site', async () => {
  for (const SITE_KEY of [undefined, '', 'short', 'ქართული-გასაღები-გრძელი']) {
    const r = await createHandler({ SITE_KEY }, db as unknown as Db)(new Request('https://site.test/api/cars', { headers: { Authorization: 'Bearer ' } }));
    assert.equal(r.status, 503);
  }
});

test('signing in in a browser', async () => {
  assert.equal((await call('POST', 'login', { key: 'nope' }, {})).status, 401);
  const { cookie } = await call('POST', 'login', { key: KEY }, {});
  assert.ok(cookie && !cookie.includes(KEY));
  assert.equal((await call('GET', 'cars', undefined, { Cookie: cookie })).status, 200);
  assert.equal((await call('GET', 'cars', undefined, { Cookie: `${cookie}0` })).status, 401);
});

test('trips: stops, path, repeats, and late uploads', async () => {
  assert.deepEqual((await upload({ cars: [{ vin: VIN, make: 'KIA', model: 'Niro', year: '2019' }], trips: [trip()] })).body.saved.trips, [trip().id]);
  await upload({ trips: [trip()] });
  await upload({ trips: [trip({ end: '2026-12-28T08:40:00.000Z', km: 25 })] });
  await upload({ trips: [trip()] });
  const { trips } = await car();
  assert.equal(trips.length, 1);
  assert.equal(trips[0].km, 25);
  assert.equal(trips[0].stops.length, 2);
  assert.deepEqual((await call('GET', `path?vin=${VIN}&id=${trip().id}`)).body, [[0, 41.7, 44.8, 0], [10, 41.701, 44.801, 40]]);
  const paths = async (from: string) => (await call('GET', `paths?vin=${VIN}&from=${from}`)).body;
  assert.deepEqual(await paths('2026-12-28T00:00:00.000Z'), { [trip().id]: [[41.7, 44.8], [41.701, 44.801]] });
  assert.deepEqual(await paths('2026-12-29T00:00:00.000Z'), {});
  assert.equal((await call('GET', `paths?vin=${VIN}&from=x`)).status, 400);
  assert.deepEqual((await call('GET', 'cars')).body.map((c: { vin: string; car: object }) => [c.vin, c.car]), [[VIN, { make: 'KIA', model: 'Niro', year: '2019' }]]);
});

test('the map gets long paths thinned out, with both ends', async () => {
  const id = '2026-11-01T08:00:00.000Z';
  const points = Array.from({ length: 5000 }, (_, i) => [i, 41 + i / 10000, 44, 50]);
  await upload({ trips: [trip({ id, vin: 'LONGPATH000000000', end: '2026-11-01T10:00:00.000Z', points })] });
  const path = (await call('GET', `paths?vin=LONGPATH000000000&from=${id}`)).body[id];
  assert.ok(path.length <= 201);
  assert.deepEqual([path[0], path.at(-1)], [[41, 44], [41.4999, 44]]);
  await call('DELETE', 'car?vin=LONGPATH000000000');
});

test('a bad item is named and the rest is saved', async () => {
  const { status, body } = await upload({ trips: [trip({ id: 'yesterday' }), trip({ id: '2026-12-27T08:00:00.000Z', km: -1 }), trip({ id: '2026-12-26T08:00:00.000Z' })], scans: [null, scan('2026-12-26T08:00:00.000Z', ['X9'])] });
  assert.equal(status, 200);
  assert.deepEqual(body.saved.trips, ['2026-12-26T08:00:00.000Z']);
  assert.deepEqual(body.errors.map((e: { list: string; index: number; error: string }) => [e.list, e.index, e.error]), [['scans', 0, 'item'], ['scans', 1, 'stored'], ['trips', 0, 'id'], ['trips', 1, 'km']]);
  assert.equal((await upload({ scans: Array(21).fill(scan('2026-12-26T08:00:00.000Z')) })).status, 400);
  assert.equal((await call('POST', 'upload', { version: 2 })).status, 400);
});

test('the same item twice in one upload', async () => {
  const at = '2026-12-25T08:00:00.000Z';
  assert.equal((await upload({ scans: [scan(at), scan(at, ['P0301'])] })).status, 200);
  assert.deepEqual((await car()).scans.find((s: { at: string }) => s.at === at).stored, ['P0301']);
});

test('codes keep when they came on and when they went', async () => {
  const c = { vin: VIN, code: 'P0301', firstSeen: '2026-12-28T08:05:00.000Z', notSeenAt: '2026-12-27T18:00:00.000Z', updated: '2026-12-28T08:05:00.000Z' };
  assert.deepEqual((await upload({ codes: [c] })).body.saved.codes, ['2026-12-28T08:05:00.000Z P0301']);
  await upload({ codes: [{ ...c, goneAt: '2026-12-28T12:00:00.000Z', updated: '2026-12-28T12:00:00.000Z' }] });
  await upload({ codes: [c] });
  const { codes } = await car();
  assert.equal(codes.length, 1);
  assert.equal(codes[0].goneAt, '2026-12-28T12:00:00.000Z');
});

test('a request to clear: only the newest is open, and the first answer closes it', async () => {
  const ask = async () => (await call('POST', 'commands', { vin: VIN, codes: ['P0301'] })).body;
  const open = async () => (await call('GET', 'commands')).body.commands;
  assert.equal((await call('POST', 'commands', { vin: VIN, codes: [] })).status, 400);
  const first = await ask();
  const c = await ask();
  const list = await open();
  assert.deepEqual(list.map((x: { id: string }) => x.id), [c.id]);
  assert.ok(list[0].expiresInSeconds > 290 && list[0].expiresInSeconds <= 300);
  assert.notEqual(first.id, c.id);

  const at = '2026-12-29T10:00:00.000Z';
  assert.equal((await call('POST', `commands/${c.id}`, { status: 'maybe', at })).status, 400);
  await call('POST', `commands/${c.id}`, { status: 'refused', reason: 'running', at });
  assert.equal((await call('POST', `commands/${c.id}`, { status: 'done', at })).body.status, 'refused');
  assert.deepEqual(await open(), []);
  assert.equal((await call('POST', `commands/${crypto.randomUUID()}`, { status: 'done', at })).status, 404);
  assert.equal((await call('POST', 'commands/1', { status: 'done', at })).status, 404);

  const withdrawn = await ask();
  await call('DELETE', `commands/${withdrawn.id}`);
  assert.deepEqual(await open(), []);
});

test('an old request is not handed out, but a late answer is kept', async () => {
  const c = (await call('POST', 'commands', { vin: VIN, codes: ['P0301'] })).body;
  await db.query("UPDATE obd.commands SET expires = now() - interval '1 second' WHERE id = $1", [c.id]);
  assert.deepEqual((await call('GET', 'commands')).body.commands, []);
  assert.equal((await car()).commands[0].status, 'expired');
  await call('POST', `commands/${c.id}`, { status: 'done', at: '2026-12-29T10:00:00.000Z', after: scan('2026-12-29T10:00:00.000Z') });
  assert.equal((await car()).commands[0].status, 'done');
});

test('another car starts by itself, gets its name from the VIN, and stays apart', async () => {
  const other = '3FA6P0H70GR000000';
  const before = await car();
  const names = async () => Object.fromEntries((await call('GET', 'cars')).body.map((c: { vin: string; car: object | null }) => [c.vin, c.car]));
  // The same moment as a trip of the first car.
  await upload({ trips: [trip({ vin: other, km: 5 }), trip({ vin: '', km: 6 }), trip({ vin: 'NOVIN7K2M9QXA', km: 7 })] });
  assert.deepEqual([(await car(other)).trips[0].km, (await car('')).trips[0].km, (await car('NOVIN7K2M9QXA')).trips[0].km], [5, 6, 7]);
  assert.deepEqual(await car(), before);

  network = false;
  assert.equal((await names())[other], null);
  network = true;
  assert.deepEqual((await names())[other], { make: 'FORD', model: 'Fusion', year: '2016' });
  await names();
  assert.equal(lookedUp.filter((v) => v === other).length, 2);
  assert.ok(!lookedUp.includes('') && !lookedUp.includes('NOVIN7K2M9QXA'));
  // The app's own name wins.
  await upload({ cars: [{ vin: other, make: 'FORD', model: 'Fusion SE' }] });
  assert.equal((await names())[other].model, 'Fusion SE');

  await call('POST', 'commands', { vin: other, codes: ['P0301'] });
  assert.equal((await car()).commands.filter((c: { status: string }) => c.status === 'open').length, 0);
  for (const v of [other, '', 'NOVIN7K2M9QXA']) await call('DELETE', `car?vin=${v}`);
  assert.deepEqual(await car(), before);
});

test('deleting', async () => {
  await call('DELETE', `trip?vin=${VIN}&id=${trip().id}`);
  assert.deepEqual((await call('GET', `path?vin=${VIN}&id=${trip().id}`)).body, []);
  await call('DELETE', `car?vin=${VIN}`);
  assert.deepEqual((await call('GET', 'cars')).body, []);
});

test('the list of cars says when each was connected and what it did', async () => {
  const [a, b] = ['1FAHP2E80DG000001', '1FAHP2E80DG000002'];
  await upload({
    cars: [{ vin: a, make: 'FORD' }, { vin: b, make: 'FORD' }],
    trips: [trip({ vin: a, id: '2026-12-01T08:00:00.000Z', end: '2026-12-01T09:00:00.000Z', km: 10.5 }), trip({ vin: a, id: '2026-12-05T08:00:00.000Z', end: '2026-12-05T09:00:00.000Z', km: 20 })],
    scans: [{ ...scan('2026-12-05T08:00:01.000Z', ['P0301']), vin: a }, { ...scan('2026-12-01T08:00:01.000Z'), vin: a }],
    codes: [{ vin: a, code: 'P0301', firstSeen: '2026-11-01T08:00:00.000Z', updated: '2026-12-31T08:00:00.000Z' }],
    readings: [{ vin: a, at: '2026-12-04T08:00:00.000Z', values: { 166: 87420.5 } }, { vin: a, at: '2026-12-05T09:00:01.000Z', values: { 12: 0 } }],
  });
  const list = (await call('GET', 'cars')).body;
  const { scan: last, car: _, ...rest } = list.find((c: { vin: string }) => c.vin === a);
  assert.deepEqual(rest, { vin: a, first: '2026-12-01T08:00:00.000Z', last: '2026-12-05T09:00:01.000Z', trips: 2, km: 30.5, mileage: 87420.5 });
  assert.deepEqual(last.stored, ['P0301']);
  const empty = list.find((c: { vin: string }) => c.vin === b);
  assert.deepEqual([empty.trips, empty.last, empty.scan], [0, undefined, undefined]);
  for (const vin of [a, b]) await call('DELETE', `car?vin=${vin}`);
});
