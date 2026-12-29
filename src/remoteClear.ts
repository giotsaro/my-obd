import type { Elm327, FreezeFrame, ScanResult } from './obd/elm327';
import { ObdError } from './obd/protocol';

/** A request from the site. `codes` are the ones the person saw when asking. */
export type ClearCommand = { id: string; type: 'clear'; vin: string; codes: string[]; /** By this phone's clock, in milliseconds. */ deadline: number };
type DatedScan = ScanResult & { at: string };
export type ClearAnswer = {
  status: 'done' | 'refused' | 'failed';
  reason?: 'running' | 'unconfirmed' | 'new_codes' | 'wrong_car' | 'expired' | 'car_refused' | 'no_answer';
  at: string;
  before?: DatedScan;
  freezeFrame?: FreezeFrame;
  after?: DatedScan;
};

/** Control modules need a moment after clearing. */
export const SETTLE_MS = 2000;

/**
 * Clears the codes because someone who may be far from the car asked. It goes ahead
 * only when the car itself shows that it is on but not started; any doubt is a refusal.
 */
export async function clearOnRequest(
  e: Elm327,
  c: ClearCommand,
  /** Keeps the codes, which are about to be lost. Must succeed before anything is cleared. */
  keep: (before: DatedScan, freezeFrame?: FreezeFrame) => Promise<void>,
  settle = SETTLE_MS,
): Promise<ClearAnswer> {
  const answer = (a: Omit<ClearAnswer, 'at'>): ClearAnswer => ({ ...a, at: new Date().toISOString() });
  const look = async (): Promise<DatedScan> => ({ ...(await e.scan()), at: new Date().toISOString() });
  const expired = () => !(Date.now() < c.deadline);
  if (!e.vin || e.vin !== c.vin) return answer({ status: 'refused', reason: 'wrong_car' });
  if (expired()) return answer({ status: 'refused', reason: 'expired' });

  let before: DatedScan | undefined;
  let freezeFrame: FreezeFrame | undefined;
  try {
    before = await look();
    if (before.stored.some((code) => !c.codes.includes(code))) return answer({ status: 'refused', reason: 'new_codes', before });
    freezeFrame = await e.freezeFrame();
    await keep(before, freezeFrame);
    // Last of all, so that as little as possible can change between the look and the act.
    const engine = await e.engine();
    if (engine !== 'off') return answer({ status: 'refused', reason: engine === 'running' ? 'running' : 'unconfirmed', before, freezeFrame });
    if (expired()) return answer({ status: 'refused', reason: 'expired', before, freezeFrame });
    await e.clearDtcs();
  } catch (x) {
    const refused = x instanceof ObdError && x.code === 'REJECTED';
    return answer({ status: 'failed', reason: refused ? 'car_refused' : 'no_answer', before, freezeFrame });
  }
  await new Promise((r) => setTimeout(r, settle));
  const after = await look().catch(() => undefined);
  // Without a second look nobody knows whether it worked.
  return after ? answer({ status: 'done', before, freezeFrame, after }) : answer({ status: 'failed', reason: 'no_answer', before, freezeFrame });
}
