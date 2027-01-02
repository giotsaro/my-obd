import { createECDH, createHash } from 'node:crypto';
import { sendNotification } from 'web-push';
import type { Car, CodeSpan, Reading } from '../src/types.js';
import { bad, obj, type Obj } from './check.js';
import type { Db } from './db.js';
import type { Row } from './upload.js';

/** Notices on the phone or computer where they were switched on, also while the site is closed. */
export type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };
export type Notice = { title: string; body: string; url: string };
export type Send = (to: Subscription, notice: Notice, keys: { subject: string; publicKey: string; privateKey: string }) => Promise<unknown>;

/** As in the app's src/warnings.ts and src/service.ts; a test compares them. */
export const LOW_VOLTS = 12;
export const OIL_SOON_KM = 500;
/** What is uploaded later than this is no news. */
const NEWS_MS = 3 * 86400000;
const MAX_DEVICES = 20;
/** Only the browsers' own push services: the server must not be sent anywhere else. */
const SERVICES = /^https:\/\/(?:[\w-]+\.)*(?:push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//;
/** The app's own made-up car. */
const DEMO_VIN = 'DEM00000000000001';

/** The site's own pair of keys comes from its secret, so that there is nothing more to set up or to keep. */
export function pushKeys(key: string) {
  const pair = createECDH('prime256v1');
  const secret = createHash('sha256').update(`push:${key}`).digest();
  pair.setPrivateKey(secret);
  return { publicKey: pair.getPublicKey('base64url'), privateKey: secret.toString('base64url') };
}

const part = (v: unknown, what: string, bytes: number) => (typeof v === 'string' && /^[\w-]+={0,2}$/.test(v) && Buffer.from(v, 'base64url').length === bytes ? v : bad(what));
export function subscriptionOf(v: unknown): Subscription {
  const { endpoint, keys } = obj(v, 'subscription');
  if (typeof endpoint !== 'string' || endpoint.length > 1000 || !SERVICES.test(endpoint)) return bad('endpoint');
  const k: Obj = obj(keys, 'keys');
  return { endpoint, keys: { p256dh: part(k.p256dh, 'p256dh', 65), auth: part(k.auth, 'auth', 16) } };
}

export async function subscribe(db: Db, s: Subscription) {
  await db.query('INSERT INTO obd.devices (endpoint, data) VALUES ($1, $2) ON CONFLICT (endpoint) DO UPDATE SET data = excluded.data, created = now()', [s.endpoint, JSON.stringify(s)]);
  await db.query(`DELETE FROM obd.devices WHERE endpoint NOT IN (SELECT endpoint FROM obd.devices ORDER BY created DESC LIMIT ${MAX_DEVICES})`);
}
export const unsubscribe = (db: Db, endpoint: unknown) => db.query('DELETE FROM obd.devices WHERE endpoint = $1', [String(endpoint)]);

export const send: Send = (to, notice, vapidDetails) => sendNotification(to, JSON.stringify(notice), { vapidDetails, TTL: 86400, timeout: 5000 });

/** Returns how many devices took it. One that is gone is forgotten. */
export async function sendAll(db: Db, key: string, origin: string, notice: Notice, via: Send, only?: string): Promise<number> {
  const { rows } = await db.query<{ endpoint: string; data: string }>('SELECT endpoint, data FROM obd.devices WHERE $1::text IS NULL OR endpoint = $1', [only ?? null]);
  // Push services want an https address here.
  const keys = { subject: origin.replace(/^http:/, 'https:'), ...pushKeys(key) };
  const sent = await Promise.all(
    rows.map(async (r) => {
      try {
        await via(JSON.parse(r.data), notice, keys);
        return true;
      } catch (e) {
        const { statusCode, message } = e as { statusCode?: number; message: string };
        if (statusCode === 404 || statusCode === 410) await unsubscribe(db, r.endpoint);
        console.error('push', statusCode, message);
        return false;
      }
    }),
  );
  return sent.filter(Boolean).length;
}

type News = { vin: string; id: string; text: string; url: string };
const km = (n: number) => `${Math.abs(Math.round(n))} კმ`;

/** What in an upload is worth a notice. `id` names the occasion: each is told once. */
export function newsIn(rows: Row[], now = Date.now()): News[] {
  const recent = (at: string) => now - Date.parse(at) < NEWS_MS;
  return rows.flatMap((r): News[] => {
    if (r.vin === DEMO_VIN) return [];
    if (r.kind === 'code') {
      const c = JSON.parse(r.data) as CodeSpan;
      return c.goneAt || !recent(c.firstSeen) ? [] : [{ vin: r.vin, id: `code ${r.id}`, text: `ახალი შეცდომის კოდი: ${c.code}.`, url: '/#/codes' }];
    }
    if (r.kind !== 'reading') return [];
    const { at, restVoltage, oil } = JSON.parse(r.data) as Reading;
    if (!recent(at)) return [];
    const out: News[] = [];
    if (restVoltage !== undefined && restVoltage < LOW_VOLTS) out.push({ vin: r.vin, id: `battery ${at.slice(0, 10)}`, text: `აკუმულატორი სუსტია: ${restVoltage.toFixed(1)} V.`, url: '/#/' });
    if (oil?.left !== undefined && oil.left <= OIL_SOON_KM) {
      const over = oil.left <= 0;
      out.push({ vin: r.vin, id: `oil ${oil.km} ${oil.every} ${over ? 'over' : 'soon'}`, text: over ? `ზეთის შეცვლის დროა: ვადას ${km(oil.left)}-ით გადააცილეთ.` : `ზეთის შეცვლა ახლოვდება: დარჩა დაახლოებით ${km(oil.left)}.`, url: '/#/' });
    }
    return out;
  });
}

/** One notice for each car, with all that is new about it. */
export async function notify(db: Db, key: string, origin: string, rows: Row[], via: Send) {
  const news = newsIn(rows);
  if (!news.length) return;
  const fresh = (
    await db.query<{ vin: string; id: string }>(
      'INSERT INTO obd.notices (vin, id) SELECT vin, id FROM json_to_recordset($1::json) AS x(vin text, id text) ON CONFLICT DO NOTHING RETURNING vin, id',
      [JSON.stringify(news.map(({ vin, id }) => ({ vin, id })))],
    )
  ).rows;
  for (const vin of new Set(fresh.map((f) => f.vin))) {
    const mine = news.filter((n) => n.vin === vin && fresh.some((f) => f.vin === vin && f.id === n.id));
    const { rows: names } = await db.query<{ data: string }>("SELECT data FROM obd.records WHERE vin = $1 AND kind = 'car'", [vin]);
    const car = names[0] && (JSON.parse(names[0].data) as Car);
    const title = car ? [car.make, car.model, car.year].filter(Boolean).join(' ') : 'ჩემი OBD';
    await sendAll(db, key, origin, { title, body: mine.map((n) => n.text).join('\n'), url: mine[0].url }, via);
  }
}
