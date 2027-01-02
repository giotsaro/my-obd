/** The checks that the car runs on itself. After the codes are cleared, each has to be completed again while driving. */
export type Monitor =
  | 'misfire' | 'fuel' | 'components'
  | 'catalyst' | 'heatedCatalyst' | 'evap' | 'secondaryAir' | 'gpf' | 'o2' | 'o2Heater' | 'egr'
  | 'nox' | 'boost' | 'exhaustSensor' | 'dpf';
/** Only those that the car has. */
export type Monitors = { ready: Monitor[]; waiting: Monitor[] };

const CONTINUOUS: Monitor[] = ['misfire', 'fuel', 'components'];
const SPARK: (Monitor | undefined)[] = ['catalyst', 'heatedCatalyst', 'evap', 'secondaryAir', 'gpf', 'o2', 'o2Heater', 'egr'];
const DIESEL: (Monitor | undefined)[] = ['catalyst', 'nox', undefined, 'boost', undefined, 'exhaustSensor', 'dpf', 'egr'];

/** `replies`: the bytes A to D of PID 01 from every control module. One that is not done anywhere is not done. */
export function monitorsOf(replies: number[][]): Monitors | undefined {
  const has = new Set<Monitor>();
  const waiting = new Set<Monitor>();
  for (const [, b, c, d] of replies) {
    CONTINUOUS.forEach((m, i) => {
      if (!(b & (1 << i))) return;
      has.add(m);
      if (b & (0x10 << i)) waiting.add(m);
    });
    (b & 0x08 ? DIESEL : SPARK).forEach((m, i) => {
      if (!m || !(c & (1 << i))) return;
      has.add(m);
      if (d & (1 << i)) waiting.add(m);
    });
  }
  return has.size ? { ready: [...has].filter((m) => !waiting.has(m)), waiting: [...waiting] } : undefined;
}
