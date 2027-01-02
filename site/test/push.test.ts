import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { OIL_SOON_KM as APP_OIL, oilWarning } from '../../src/service';
import { warnings } from '../../src/warnings';
import type { Db } from '../server/db.js';
import { createHandler } from '../server/handler.js';
import { LOW_VOLTS, OIL_SOON_KM, pushKeys, type Notice, type Subscription } from '../server/push.js';

const KEY = 'test-key-0123456789';
const VIN = 'KNDCB3LC8K5000000';
const sent: [string, Notice][] = [];
let gone: string | undefined;
const handler = createHandler({ SITE_KEY: KEY }, new PGlite() as unknown as Db, async () => undefined, async (to: Subscription, notice) => {
  if (to.endpoint === gone) throw Object.assign(new Error('gone'), { statusCode: 410 });
  sent.push([to.endpoint, notice]);
});
async function call(method: string, path: string, body?: unknown, auth = true) {
  const r = await handler(new Request(`https://site.test/api/${path}`, { method, headers: { ...(auth && { Authorization: `Bearer ${KEY}` }), ...(body !== undefined && { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) }));
  return { status: r.status, body: JSON.parse(await r.text()) };
}
const upload = (lists: object) => call('POST', 'upload', { version: 1, ...lists });
const device = (name: string) => ({ endpoint: `https://web.push.apple.com/${name}`, keys: { p256dh: pushKeys(name).publicKey, auth: Buffer.alloc(16, 1).toString('base64url') } });
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const DAY = 86400000;
const news = () => sent.splice(0).map(([, n]) => n);

test('only a browser push service is taken, and only with the key', async () => {
  for (const endpoint of ['http://web.push.apple.com/x', 'https://evil.test/x', 'https://evil.test/web.push.apple.com/', 'https://web.push.apple.com.evil.test/x', 'https://user@evil.test/', 'https://notpush.apple.com/x'])
    assert.equal((await call('POST', 'push', { ...device('x'), endpoint })).status, 400, endpoint);
  for (const [m, p] of [['GET', 'push'], ['POST', 'push'], ['DELETE', 'push'], ['POST', 'push/test'], ['POST', 'backup']]) assert.equal((await call(m, p, m === 'GET' ? undefined : {}, false)).status, 401, p);
  assert.equal((await call('GET', 'push')).body.key, pushKeys(KEY).publicKey);
  assert.notEqual(pushKeys(KEY).publicKey, pushKeys(`${KEY}0`).publicKey);
  for (const d of ['a', 'b']) assert.equal((await call('POST', 'push', device(d))).status, 200);
  assert.deepEqual((await call('POST', 'push/test', { endpoint: device('a').endpoint })).body, { sent: 1 });
  assert.equal(news().length, 1);
});

test('a new code is told once, an old or a gone one not at all', async () => {
  const code = (c: string, more: object = {}) => ({ vin: VIN, code: c, firstSeen: ago(1000), updated: ago(0), ...more });
  const codes = [code('P0301'), code('P0171'), code('P0420', { firstSeen: ago(5 * DAY) }), code('P0128', { goneAt: ago(0) }), code('P0455', { vin: 'DEM00000000000001' })];
  await upload({ cars: [{ vin: VIN, make: 'KIA', model: 'Niro', year: '2019' }], codes });
  const [n, other] = news();
  assert.deepEqual([n.title, n.url], ['KIA Niro 2019', '/#/codes']);
  assert.match(n.body, /P0301[^]*P0171/);
  assert.doesNotMatch(n.body, /P0420|P0128|P0455/);
  assert.deepEqual(n, other);
  await upload({ codes: codes.map((c) => ({ ...c, updated: ago(-1000) })) });
  assert.deepEqual(news(), []);
});

test('battery once a day, oil at 500 km and when overdue', async () => {
  const reading = (more: object, at = ago(1000)) => upload({ readings: [{ vin: VIN, at, values: {}, ...more }] });
  await reading({ restVoltage: 12.4, oil: { km: 79800, every: 8000, left: 501 } });
  await reading({ restVoltage: 11, oil: { km: 79800, every: 8000, left: 5 } }, ago(4 * DAY));
  assert.deepEqual(news(), []);
  const at = ago(0);
  await reading({ restVoltage: 11.6 }, at);
  await reading({ restVoltage: 11.5 }, at);
  assert.equal(news().length, 2);
  for (const left of [480, 300, -20, -90]) await reading({ oil: { km: 79800, every: 8000, left } });
  assert.deepEqual([...new Set(news().map((n) => n.body))], ['ზეთის შეცვლა ახლოვდება: დარჩა დაახლოებით 480 კმ.', 'ზეთის შეცვლის დროა: ვადას 20 კმ-ით გადააცილეთ.']);
});

test('the limits are those of the app', () => {
  assert.equal(OIL_SOON_KM, APP_OIL);
  assert.ok(oilWarning(OIL_SOON_KM));
  assert.equal(warnings(LOW_VOLTS, undefined).length, 0);
  assert.equal(warnings(LOW_VOLTS - 0.01, undefined).length, 1);
});

test('a device that is gone is forgotten, and a failure does not fail the upload', async () => {
  gone = device('a').endpoint;
  const r = await upload({ codes: [{ vin: VIN, code: 'P0700', firstSeen: ago(0), updated: ago(0) }] });
  assert.equal(r.body.saved.codes.length, 1);
  assert.equal(r.body.rows, undefined);
  assert.deepEqual(sent.splice(0).map(([e]) => e), [device('b').endpoint]);
  gone = undefined;
  assert.deepEqual((await call('POST', 'push/test', { endpoint: device('a').endpoint })).body, { sent: 0 });
  await call('DELETE', 'push', { endpoint: device('b').endpoint });
  assert.deepEqual((await call('POST', 'push/test', { endpoint: device('b').endpoint })).body, { sent: 0 });
});

test('the backup holds everything, in parts', async () => {
  const points = Array.from({ length: 5000 }, (_, i) => [i, 41.70001 + i / 1e5, 44.80001, 50]);
  const trips = Array.from({ length: 24 }, (_, i) => ({ vin: VIN, id: ago(DAY * (i + 2)), end: ago(DAY * (i + 2) - 1000), km: 1, maxSpeed: 1, points }));
  for (let i = 0; i < 24; i += 8) await upload({ trips: trips.slice(i, i + 8) });
  const all: { kind: string; id: string; data: unknown }[] = [];
  let after: unknown = null;
  let parts = 0;
  do {
    const { body } = await call('POST', 'backup', { after });
    assert.ok(JSON.stringify(body).length < 4_000_000);
    all.push(...body.records);
    after = body.next;
    parts++;
  } while (after);
  assert.ok(parts > 2);
  const paths = all.filter((r) => r.kind === 'path');
  assert.equal(new Set(paths.map((r) => r.id)).size, 24);
  assert.equal(paths.length, 24);
  assert.equal((paths[0].data as unknown[]).length, 5000);
  assert.equal((await call('POST', 'backup', { after: [1] })).status, 400);
});

test('the daily call needs no key and tells nothing', async () => assert.deepEqual(await call('GET', 'awake', undefined, false), { status: 200, body: { ok: true } }));

test('what a scan and a reading bring besides is kept', async () => {
  const at = ago(0);
  const monitors = { ready: ['misfire'], waiting: ['catalyst', 'evap'] };
  await upload({ scans: [{ vin: VIN, at, stored: [], pending: [], clearedKm: 12, warmUps: 3, monitors }], readings: [{ vin: VIN, at, values: {}, mileage: { km: 87420, exact: false } }] });
  const { scans, reading } = (await call('GET', `car?vin=${VIN}`)).body;
  assert.deepEqual([scans[0].clearedKm, scans[0].warmUps, scans[0].monitors], [12, 3, monitors]);
  assert.deepEqual(reading.mileage, { km: 87420, exact: false });
  assert.equal((await call('GET', 'cars')).body.find((c: { vin: string }) => c.vin === VIN).mileage, 87420);
});
