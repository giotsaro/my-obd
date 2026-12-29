export class SignedOut extends Error {}

/** The example with made-up data; see demo.ts. */
export const DEMO = new URLSearchParams(location.search).has('demo');

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  if (DEMO) return (await import('./demo')).answer(method, path, body) as T;
  let r: Response;
  try {
    r = await fetch(`/api/${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error('ინტერნეტთან კავშირი არ არის.');
  }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== 'login') throw new SignedOut();
  if (!r.ok) throw new Error(data.error ?? 'სერვერის შეცდომა. სცადეთ ცოტა ხანში.');
  return data as T;
}

export const query = (q: Record<string, string>) => new URLSearchParams(q).toString();
