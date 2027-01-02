import {
  chooseFuelSource,
  FUEL_RATE,
  FUEL_TYPE,
  fuelUse,
  LAMBDA,
  lambdaOf,
  litresPerHourFromAir,
  MAF,
  mafGramsPerSecond,
  rateLitresPerHour,
  type FuelSource,
  type FuelUse,
} from './fuel';
import { monitorsOf, type Monitors } from './monitors';
import { PIDS, RPM_PID, SPEED_PID, type Pid } from './pids';
import {
  ObdError,
  decodeDtc,
  parseDtcs,
  parseMessages,
  parseProtocol,
  parseSupported,
  parseVin,
  throwIfError,
  type Message,
  type Protocol,
} from './protocol';
import type { Transport } from './transport';

export type ScanResult = {
  stored: string[];
  pending: string[];
  /** undefined when the car does not support reading them. */
  permanent?: string[];
  checkEngine?: boolean;
  /** How far the car went, and for how many minutes its engine ran, with the warning light on. */
  milKm?: number;
  milMinutes?: number;
  /** Since the codes were last cleared: distance, minutes of running, and how often the engine warmed up. */
  clearedKm?: number;
  clearedMinutes?: number;
  warmUps?: number;
  monitors?: Monitors;
};
/** What the car measured when it stored `code`: values by PID. */
export type FreezeFrame = { code: string; values: Record<number, number> };

const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');
const COMMAND_TIMEOUT_MS = 6000;
/** The first request makes the adapter try every protocol, which is slow. */
const SEARCH_TIMEOUT_MS = 30000;
const RECOVERY_TIMEOUT_MS = 2000;
const RUN_TIME = 0x1f;
const MIL_KM = 0x21;
const MIL_MINUTES = 0x4d;
const WARM_UPS = 0x30;
const CLEARED_KM = 0x31;
const CLEARED_MINUTES = 0x4e;
/** A hybrid that is ready to drive keeps its 12 V battery at or above this (Kia Niro: 12.8 to 15.1 V). */
const READY_VOLTS = 12.8;

const lightOf = (status: number[][]) =>
  status.length ? { on: status.some(([a]) => (a & 0x80) !== 0), codes: status.reduce((n, [a]) => n + (a & 0x7f), 0) } : undefined;

export class Elm327 {
  onDisconnect: (reason?: string) => void = () => {};
  adapter = '';
  vin?: string;
  pids: Pid[] = [];
  /** undefined when this car gives nothing to work fuel use out from. */
  fuelSource?: FuelSource;

  private hasLambda = false;
  private supported = new Set<number>();

  private protocol: Protocol = { can: false, headerChars: 0 };
  private buffer = '';
  private pending?: { resolve: (s: string) => void; reject: (e: Error) => void };
  private queue: Promise<unknown> = Promise.resolve();
  private dead = false;

  constructor(private transport: Transport) {
    transport.onData = (text) => {
      this.buffer += text.replace(/\0/g, '');
      const end = this.buffer.indexOf('>');
      if (end < 0) return;
      const reply = this.buffer.slice(0, end);
      this.buffer = this.buffer.slice(end + 1);
      const p = this.pending;
      this.pending = undefined;
      p?.resolve(reply);
    };
    transport.onClose = (reason) => this.fail(reason);
  }

  async connect(): Promise<void> {
    await this.openAdapter();
    try {
      await this.openCar();
    } catch (e) {
      this.close();
      throw e;
    }
  }

  /** Reaches the adapter only; the car may be switched off. */
  async openAdapter(): Promise<void> {
    await this.transport.open();
    try {
      this.adapter = (await this.command('ATZ')).replace(/ATZ/i, '').trim();
      for (const c of ['ATE0', 'ATL0', 'ATS0']) await this.command(c);
    } catch (e) {
      this.close();
      throw e;
    }
  }

  /** Finds the car's protocol and what it can report. Fails if the ignition is off; can be tried again. */
  async openCar(): Promise<void> {
    this.protocol = { can: false, headerChars: 0 };
    for (const c of ['ATH0', 'ATSP0']) await this.command(c);
    throwIfError(await this.command('0100', SEARCH_TIMEOUT_MS));
    this.protocol = parseProtocol(await this.command('ATDPN'));
    if (this.protocol.can) await this.command('ATH1');
    await this.loadSupported();
    this.vin = await this.readVin();
  }

  close(): void {
    this.dead = true;
    this.transport.close();
    this.pending?.reject(new ObdError('DISCONNECTED'));
    this.pending = undefined;
  }

  /** undefined when the car gives no answer for this PID right now. */
  async read(pid: Pid): Promise<number | undefined> {
    const b = await this.live(pid.pid, pid.bytes);
    return b && pid.decode(b);
  }

  /** Current fuel use. Pass the latest speed to get litres per 100 km while moving. */
  async readFuel(speedKmh: number | undefined): Promise<FuelUse | undefined> {
    if (this.fuelSource === 'rate') {
      const b = await this.live(FUEL_RATE, 2);
      return b && fuelUse(rateLitresPerHour(b), speedKmh, 'rate');
    }
    if (this.fuelSource === 'maf') {
      const air = await this.live(MAF, 2);
      if (!air) return undefined;
      const mix = this.hasLambda ? await this.live(LAMBDA, 2) : undefined;
      return fuelUse(litresPerHourFromAir(mafGramsPerSecond(air), mix && lambdaOf(mix)), speedKmh, 'maf');
    }
    return undefined;
  }

  /** Data bytes of one mode 01 reading. */
  private async live(pid: number, bytes: number): Promise<number[] | undefined> {
    const m = (await this.optional('01' + hex2(pid))).find(
      ({ data }) => data[0] === 0x41 && data[1] === pid && data.length >= 2 + bytes,
    );
    return m?.data.slice(2);
  }

  /** Battery voltage as the adapter measures it. */
  async voltage(): Promise<number | undefined> {
    const v = parseFloat(await this.command('ATRV'));
    return Number.isFinite(v) ? v : undefined;
  }

  async scan(): Promise<ScanResult> {
    const stored = await this.dtcs(0x03);
    if (!stored) throw new ObdError('NO_DATA');
    const pending = (await this.dtcs(0x07)) ?? [];
    const permanent = await this.dtcs(0x0a);
    const status = await this.status();
    const monitors = monitorsOf(status);
    return { stored, pending, permanent, checkEngine: lightOf(status)?.on, ...(await this.counters()), ...(monitors && { monitors }) };
  }

  /** The state of the check engine light and the number of confirmed codes. Much quicker than a scan. */
  async warningLight(): Promise<{ on: boolean; codes: number } | undefined> {
    return lightOf(await this.status());
  }

  /** PID 01 from every control module that gives it. */
  private async status(): Promise<number[][]> {
    return (await this.optional('0101')).filter(({ data }) => data[0] === 0x41 && data[1] === 0x01 && data.length >= 3).map(({ data }) => data.slice(2, 6));
  }

  private async counters(): Promise<Pick<ScanResult, 'milKm' | 'milMinutes' | 'clearedKm' | 'clearedMinutes' | 'warmUps'>> {
    const found: Record<string, number> = {};
    for (const [name, pid, bytes] of [
      ['milKm', MIL_KM, 2],
      ['milMinutes', MIL_MINUTES, 2],
      ['clearedKm', CLEARED_KM, 2],
      ['clearedMinutes', CLEARED_MINUTES, 2],
      ['warmUps', WARM_UPS, 1],
    ] as const) {
      const b = this.supported.has(pid) ? await this.live(pid, bytes) : undefined;
      if (b) found[name] = b.slice(0, bytes).reduce((n, x) => n * 256 + x, 0);
    }
    return found;
  }

  /** undefined when the car keeps none. */
  async freezeFrame(): Promise<FreezeFrame | undefined> {
    const frame = async (pid: number, bytes: number) =>
      (await this.optional('02' + hex2(pid) + '00')).find(({ data }) => data[0] === 0x42 && data[1] === pid && data.length >= 3 + bytes)?.data.slice(3);
    const dtc = await frame(0x02, 2);
    if (!dtc || (!dtc[0] && !dtc[1])) return undefined;
    const values: Record<number, number> = {};
    for (const p of this.pids) {
      const b = await frame(p.pid, p.bytes);
      if (b) values[p.pid] = p.decode(b);
    }
    return { code: decodeDtc(dtc[0], dtc[1]), values };
  }

  /**
   * Whether the ignition is on without the car having been started. A hybrid's engine
   * also stands still while it is ready to drive, and its run time may stay at zero
   * until it moves (SAE J1979), so the battery must show that nothing is charging it.
   */
  async engine(): Promise<'off' | 'running' | 'unknown'> {
    const rpm = await this.live(RPM_PID, 2);
    const speed = await this.live(SPEED_PID, 1);
    if (rpm?.some((b) => b > 0) || speed?.some((b) => b > 0)) return 'running';
    const runTime = this.supported.has(RUN_TIME) ? await this.live(RUN_TIME, 2) : undefined;
    const volts = await this.voltage();
    if (!rpm || !speed || !runTime || volts === undefined) return 'unknown';
    return runTime.every((b) => b === 0) && volts < READY_VOLTS ? 'off' : 'unknown';
  }

  async clearDtcs(): Promise<void> {
    const messages = await this.request('04');
    if (!messages.some(({ data }) => data[0] === 0x44)) {
      throw new ObdError(messages.some(({ data }) => data[0] === 0x7f) ? 'REJECTED' : 'BAD_REPLY');
    }
  }

  /** The VIN is a nicety: a car that garbles it must still connect. */
  private async readVin(again = true): Promise<string | undefined> {
    try {
      const vin = parseVin(await this.optional('0902'), this.protocol.can);
      if (vin) return vin;
    } catch (e) {
      if (this.dead) throw e;
    }
    // One garbled reply must not turn a known car into an unknown one.
    return again ? this.readVin(false) : undefined;
  }

  private async dtcs(mode: number): Promise<string[] | undefined> {
    const messages = await this.optional(hex2(mode));
    if (!messages.some(({ data }) => data[0] === mode + 0x40)) return undefined;
    return parseDtcs(messages, mode, this.protocol.can);
  }

  private async loadSupported(): Promise<void> {
    const supported = new Set<number>();
    for (let base = 0; base <= 0xa0; base += 0x20) {
      if (base > 0 && !supported.has(base)) break;
      const messages = base === 0 ? await this.request('0100') : await this.optional('01' + hex2(base));
      parseSupported(messages, base).forEach((p) => supported.add(p));
    }
    this.supported = supported;
    this.pids = PIDS.filter((p) => supported.has(p.pid));
    const fuelType = supported.has(FUEL_TYPE) ? (await this.live(FUEL_TYPE, 1))?.[0] : undefined;
    this.fuelSource = chooseFuelSource(supported, fuelType);
    this.hasLambda = supported.has(LAMBDA);
  }

  private async request(cmd: string): Promise<Message[]> {
    const raw = await this.command(cmd);
    throwIfError(raw);
    return parseMessages(raw, this.protocol);
  }

  /** Like request, but an ECU that does not answer is an empty result, not an error. */
  private async optional(cmd: string): Promise<Message[]> {
    try {
      return await this.request(cmd);
    } catch (e) {
      if (e instanceof ObdError && (e.code === 'NO_DATA' || e.code === 'UNSUPPORTED')) return [];
      throw e;
    }
  }

  /** Sends one command at a time: the ELM327 aborts the current one if it receives anything. */
  private command(cmd: string, timeoutMs = COMMAND_TIMEOUT_MS): Promise<string> {
    const run = this.queue.then(async () => {
      try {
        return await this.exchange(cmd + '\r', timeoutMs);
      } catch (e) {
        if (e instanceof ObdError && e.code === 'TIMEOUT') await this.recover();
        throw e;
      }
    });
    this.queue = run.catch(() => {});
    return run;
  }

  /** Interrupts a stuck command and waits for its prompt, so a late reply is never taken for the next one. */
  private async recover(): Promise<void> {
    try {
      await this.exchange(' ', RECOVERY_TIMEOUT_MS);
    } catch {
      this.transport.close();
      this.fail('adapter stopped answering');
    }
  }

  private exchange(text: string, timeoutMs: number): Promise<string> {
    if (this.dead) return Promise.reject(new ObdError('DISCONNECTED'));
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending = undefined;
        reject(new ObdError('TIMEOUT', text.trim()));
      }, timeoutMs);
      this.pending = {
        resolve: (s) => (clearTimeout(timer), resolve(s)),
        reject: (e) => (clearTimeout(timer), reject(e)),
      };
      this.transport.write(text);
    });
  }

  private fail(reason?: string): void {
    if (this.dead) return;
    this.dead = true;
    this.pending?.reject(new ObdError('DISCONNECTED', reason));
    this.pending = undefined;
    this.onDisconnect(reason);
  }
}
