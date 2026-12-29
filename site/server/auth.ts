import { createHash, timingSafeEqual } from 'node:crypto';

/** One key opens the site and lets the app upload. Changing it signs every browser out. */
const COOKIE = '__Host-session';
const DAYS = 90;
export const MIN_KEY = 16;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const same = (a: string, b: string) => timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
const session = (key: string) => sha256(`session:${key}`);

export const isKey = (given: string, key: string) => same(given.trim(), key);
/** Whoever knows the name can join the live channel, so it is as secret as the key. */
export const channelName = (key: string) => `car-${sha256(`channel:${key}`).slice(0, 40)}`;
export const sessionCookie = (key: string) => `${COOKIE}=${session(key)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${DAYS * 86400}`;
export const noCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

export function isAllowed(r: Request, key: string): boolean {
  const bearer = /^Bearer (.+)$/.exec(r.headers.get('Authorization') ?? '')?.[1];
  if (bearer !== undefined) return isKey(bearer, key);
  const cookie = new RegExp(`(?:^|; )${COOKIE}=(\\w+)`).exec(r.headers.get('Cookie') ?? '')?.[1];
  return cookie !== undefined && same(cookie, session(key));
}
