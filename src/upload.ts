/** Sends the history to Giorgi's own site. The format is agreed with the site's code, version 1. */

export type List = 'cars' | 'trips' | 'scans' | 'readings' | 'parked' | 'codes';
export type Item = {
  list: List;
  /** What the site calls it in its reply: a VIN, a trip's start or a time. */
  id: string;
  /** Unique in its list, also across cars. */
  key: string;
  /** Changes when the item has something new to send. */
  mark: string;
  body: () => Promise<object>;
};
export type Site = { address: string; key: string };
/** Marks of what the site has, or has refused, by list and key. */
export type Sent = Record<string, string>;
export type UploadError = 'KEY' | 'OFFLINE' | 'SERVER' | 'REFUSED';

const MAX_ITEMS = 20;
const MAX_BYTES = 400000;
const TIMEOUT_MS = 30000;

/** Tidies a typed address. Only an encrypted one will do: the key and the car's whereabouts go there. */
export function parseAddress(text: string): string | undefined {
  const typed = text.trim().replace(/\/+$/, '');
  const full = /^[a-z]+:\/\//i.test(typed) ? typed : `https://${typed}`;
  const m = /^(https?):\/\/([a-z0-9.-]+)(:\d+)?$/i.exec(full);
  if (!m) return undefined;
  const here = m[2] === '127.0.0.1' || m[2] === 'localhost';
  if (!here && (m[1].toLowerCase() !== 'https' || !m[2].includes('.'))) return undefined;
  return full;
}

export const validKey = (key: string) => /^[\x21-\x7e]{16,}$/.test(key);

export async function call(site: Site, path: string, body?: string): Promise<{ status: number; json?: any }> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(site.address + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${site.key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body,
      signal: abort.signal,
    });
    return { status: r.status, json: await r.json().catch(() => undefined) };
  } catch {
    return { status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

const errorOf = (status: number): UploadError =>
  status === 0 ? 'OFFLINE' : status === 401 ? 'KEY' : status === 400 || status === 413 ? 'REFUSED' : 'SERVER';

/** undefined when the site answers and accepts the key. */
export async function checkSite(site: Site): Promise<UploadError | undefined> {
  const r = await call(site, '/api/ping');
  if (r.status === 200) return r.json?.ok ? undefined : 'SERVER';
  return errorOf(r.status);
}

const sentKey = (i: Item) => `${i.list} ${i.key}`;
export const unsent = (items: Item[], sent: Sent) => items.filter((i) => sent[sentKey(i)] !== i.mark);

/**
 * Sends what the site does not have yet, each item once. `onSent` is called after
 * every request, so that nothing is repeated if iOS ends the app halfway.
 */
export async function upload(
  site: Site,
  items: Item[],
  sent: Sent,
  onSent: (sent: Sent) => void,
): Promise<{ sent: Sent; error?: UploadError; refused: number }> {
  let refused = 0;
  const waiting = unsent(items, sent);
  let carried: { item: Item; json: string } | undefined;
  while (waiting.length || carried) {
    const batch: { item: Item; json: string }[] = [];
    let size = 0;
    while (batch.length < MAX_ITEMS && (carried || waiting.length)) {
      const next = carried ?? { item: waiting[0], json: JSON.stringify(await waiting.shift()!.body()) };
      carried = undefined;
      if (batch.length && size + next.json.length > MAX_BYTES) {
        carried = next;
        break;
      }
      batch.push(next);
      size += next.json.length;
    }
    const lists = new Map<List, string[]>();
    for (const b of batch) lists.set(b.item.list, [...(lists.get(b.item.list) ?? []), b.json]);
    const body = `{"version":1,${[...lists].map(([list, all]) => `"${list}":[${all.join(',')}]`).join(',')}}`;

    const r = await call(site, '/api/upload', body);
    if (r.status !== 200 || !r.json?.saved) return { sent, error: r.status === 200 ? 'SERVER' : errorOf(r.status), refused };

    const done = { ...sent };
    for (const { item } of batch) if (r.json.saved[item.list]?.includes(item.id)) done[sentKey(item)] = item.mark;
    for (const e of r.json.errors ?? []) {
      // Sending it again unchanged would not help.
      const bad = batch.filter((b) => b.item.list === e.list)[e.index]?.item;
      if (!bad) continue;
      done[sentKey(bad)] = bad.mark;
      refused++;
    }
    sent = done;
    onSent(sent);
  }
  return { sent, refused };
}
