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
import type { Pid } from './pids';
import { PIDS } from './pids';
import {
  ObdError,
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
};

const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');
const COMMAND_TIMEOUT_MS = 6000;
/** The first request makes the adapter try every protocol, which is slow. */
const SEARCH_TIMEOUT_MS = 30000;
const RECOVERY_TIMEOUT_MS = 2000;

export class Elm327 {
  onDisconnect: (reason?: string) => void = () => {};
  adapter = '';
  vin?: string;
  pids: Pid[] = [];
  /** undefined when this car gives nothing to work fuel use out from. */
  fuelSource?: FuelSource;

  private hasLambda = false;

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
    const status = (await this.optional('0101')).filter(({ data }) => data[0] === 0x41 && data[1] === 0x01 && data.length >= 3);
    return {
      stored,
      pending,
      permanent,
      checkEngine: status.length ? status.some(({ data }) => (data[2] & 0x80) !== 0) : undefined,
    };
  }

  async clearDtcs(): Promise<void> {
    const messages = await this.request('04');
    if (!messages.some(({ data }) => data[0] === 0x44)) {
      throw new ObdError(messages.some(({ data }) => data[0] === 0x7f) ? 'REJECTED' : 'BAD_REPLY');
    }
  }

  /** The VIN is a nicety: a car that garbles it must still connect. */
  private async readVin(): Promise<string | undefined> {
    try {
      return parseVin(await this.optional('0902'), this.protocol.can);
    } catch (e) {
      if (this.dead) throw e;
      return undefined;
    }
  }

  private async dtcs(mode: number): Promise<string[] | undefined> {
    const messages = await this.optional(hex2(mode));
    if (!messages.some(({ data }) => data[0] === mode + 0x40)) return undefined;
    return parseDtcs(messages, mode, this.protocol.can);
  }

  private async loadSupported(): Promise<void> {
    const supported = new Set<number>();
    for (let base = 0; base <= 0x40; base += 0x20) {
      if (base > 0 && !supported.has(base)) break;
      const messages = base === 0 ? await this.request('0100') : await this.optional('01' + hex2(base));
      parseSupported(messages, base).forEach((p) => supported.add(p));
    }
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
