import type { Elm327 } from './obd/elm327';
import type { FuelUse } from './obd/fuel';
import { RPM_PID, SPEED_PID } from './obd/pids';
import type { Sample } from './trip';

/** A running engine (or a hybrid that is ready to drive) usually charges the battery above this. A full lithium one, as in the Kia Niro, rests below it. */
const CHARGING_VOLTS = 13.6;
/** Below this nothing is charging it. */
const RESTING_VOLTS = 13;

const TIMING = {
  pollPause: 150,
  speedPause: 50,
  /** How often fuel is still read while only the speed is on screen. */
  fuelEvery: 3000,
  voltageCheck: 5000,
  /** After this long without the car, look rarely: the adapter may stay plugged in for days. */
  patience: 10 * 60000,
  voltageCheckLate: 60000,
  /** A car that did not answer is left alone this long. */
  retryCar: 60000,
  parked: 5 * 60000,
};
/** Rounds of readings without a single answer before the car counts as switched off. */
const SILENT_ROUNDS = 3;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Waits for the car to be switched on. Only the adapter's own voltmeter is read
 * meanwhile, because every question on the car's bus wakes its computers and
 * drains the battery. Resolves to false when `active` turns false.
 */
export async function waitForCar(
  e: Elm327,
  h: { active: () => boolean; /** True once after the person asks to try now. */ takeWish: () => boolean },
  timing = TIMING,
): Promise<boolean> {
  const since = Date.now();
  let triedAt = -Infinity;
  let wish = h.takeWish();
  while (h.active()) {
    const early = Date.now() - since < timing.patience;
    const volts = await e.voltage().catch(() => undefined);
    if (!h.active()) return false;
    const maybeOn = volts === undefined ? early : volts >= CHARGING_VOLTS;
    if (wish || (maybeOn && Date.now() - triedAt >= timing.retryCar)) {
      triedAt = Date.now();
      const on = await e.openCar().then(() => true, () => false);
      if (!h.active()) return false;
      if (on) return true;
    }
    wish = false;
    const until = Date.now() + (early ? timing.voltageCheck : timing.voltageCheckLate);
    while (h.active() && !wish && Date.now() < until) {
      await wait(Math.min(500, timing.voltageCheck));
      wish = h.takeWish();
    }
  }
  return false;
}

export type DriveHooks = {
  active: () => boolean;
  speedOnly: () => boolean;
  /** Nobody is looking at the app. */
  background: () => boolean;
  onValue: (pid: number, value: number | undefined) => void;
  onFuel: (f: FuelUse | undefined) => void;
  onVoltage: (v: number | undefined) => void;
  onSample: (s: Sample) => void;
  onRound: () => void | Promise<void>;
};

/** Reads the car over and over. Resolves to 'off' when it is switched off, 'closed' when `active` turns false. */
export async function readCar(e: Elm327, h: DriveHooks, timing = TIMING): Promise<'off' | 'closed'> {
  let silent = 0;
  let stillSince: number | undefined;
  let fuelAt = 0;
  let rpm: number | undefined;
  let volts: number | undefined;

  // Speed and fuel are read back to back, so that both belong to the same moment.
  const readSpeed = async (withFuel: boolean) => {
    const pid = e.pids.find((p) => p.pid === SPEED_PID);
    const speed = pid && (await e.read(pid).catch(() => undefined));
    const at = Date.now();
    if (!h.active()) return undefined;
    h.onValue(SPEED_PID, speed);
    let fuel: FuelUse | undefined;
    if (withFuel && e.fuelSource) {
      fuel = await e.readFuel(speed).catch(() => undefined);
      fuelAt = at;
      if (!h.active()) return speed;
      h.onFuel(fuel);
    }
    h.onSample({ at, speed, fuel });
    return speed;
  };

  while (h.active()) {
    let answers = 0;
    let speed: number | undefined;
    if (h.speedOnly() && e.pids.some((p) => p.pid === SPEED_PID)) {
      speed = await readSpeed(Date.now() - fuelAt >= timing.fuelEvery);
      if (speed !== undefined) answers++;
      // Lets the screen draw even if the adapter answers at once.
      await wait(timing.speedPause);
    } else {
      for (const pid of e.pids) {
        if (!h.active() || h.speedOnly()) break;
        // One unanswered reading blanks its tile.
        const v = pid.pid === SPEED_PID ? await readSpeed(true) : await e.read(pid).catch(() => undefined);
        if (!h.active()) break;
        if (v !== undefined) answers++;
        if (pid.pid === SPEED_PID) speed = v;
        else h.onValue(pid.pid, v);
        if (pid.pid === RPM_PID) rpm = v;
      }
      if (h.speedOnly() && !answers) continue;
      if (h.active()) {
        volts = await e.voltage().catch(() => undefined);
        if (h.active()) h.onVoltage(volts);
      }
      await wait(timing.pollPause);
    }
    if (!h.active()) break;
    await h.onRound();
    if (!h.active()) break;

    silent = answers || !e.pids.length ? 0 : silent + 1;
    if (silent >= SILENT_ROUNDS) return 'off';

    // Some cars keep answering for as long as they are asked. Let them sleep once parked.
    const still = !speed && !rpm && volts !== undefined && volts < RESTING_VOLTS;
    stillSince = still ? (stillSince ?? Date.now()) : undefined;
    if (stillSince !== undefined && h.background() && Date.now() - stillSince >= timing.parked) return 'off';
  }
  return 'closed';
}
