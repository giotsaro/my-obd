import type { ClearAnswer, ClearCommand } from './remoteClear';
import { call, type Site } from './upload';

/**
 * Requests from the site this phone has begun, by id. One is written down before
 * anything is done about it, so none can ever run twice, also not after a restart.
 */
export type Tries = Record<string, { answer?: ClearAnswer; /** The site has the answer. */ told?: boolean }>;
export type Commands = {
  site: Site;
  tries: () => Tries;
  /** Rejects if the phone could not save it; then nothing is done. */
  save: (t: Tries) => Promise<void>;
  /** undefined while the car cannot be asked; the request then stays open. */
  run: () => ((c: ClearCommand) => Promise<ClearAnswer>) | undefined;
  /** An open request is there, but the car seems switched off. */
  wake: () => void;
};

const MAX_TRIES = 50;

export async function tellSite({ site, tries, save }: Pick<Commands, 'site' | 'tries' | 'save'>): Promise<void> {
  for (const [id, t] of Object.entries(tries())) {
    if (!t.answer || t.told) continue;
    const { status } = await call(site, `/api/commands/${encodeURIComponent(id)}`, JSON.stringify(t.answer));
    // Any other refusal would only be repeated.
    if (status === 0 || status === 401 || status >= 500) return;
    await save({ ...tries(), [id]: { ...t, told: true } });
  }
}

export async function doCommands(c: Commands): Promise<void> {
  await tellSite(c);
  // The time left counts from before the question, so a slow answer only makes it shorter.
  const asked = Date.now();
  const r = await call(c.site, '/api/commands');
  if (r.status !== 200 || !Array.isArray(r.json?.commands)) return;
  for (const x of r.json.commands) {
    if (typeof x?.id !== 'string' || x.type !== 'clear' || !Array.isArray(x.codes)) continue;
    const before = c.tries()[x.id];
    if (before?.told) continue;
    const put = (answer?: ClearAnswer) => {
      const { [x.id]: _, ...rest } = c.tries();
      return c.save(Object.fromEntries([...Object.entries(rest).slice(1 - MAX_TRIES), [x.id, { answer }]]));
    };
    // Begun, but the app was closed before it ended.
    if (before && !before.answer) await put({ status: 'failed', reason: 'no_answer', at: new Date().toISOString() });
    if (before) continue;
    const run = c.run();
    if (!run) {
      c.wake();
      return;
    }
    await put();
    await put(await run({ id: x.id, type: 'clear', vin: x.vin, codes: x.codes, deadline: asked + Number(x.expiresInSeconds) * 1000 }));
  }
  await tellSite(c);
}
