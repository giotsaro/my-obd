import { ObdError } from './protocol';
import type { Transport } from './transport';

/** What the app needs from one Bluetooth LE device. UUIDs are lower case, 16-bit ones as four digits. */
export interface GattLink {
  name: string;
  connect(): Promise<GattCharacteristic[]>;
  read(c: GattCharacteristic): Promise<number[]>;
  subscribe(c: GattCharacteristic): Promise<void>;
  /** An `acknowledged` write fails if the device refuses it; the other kind is faster but fails silently. */
  write(c: GattCharacteristic, bytes: number[], acknowledged: boolean): Promise<void>;
  /** Also gives up on a connection that is still being made. */
  close(): void;
  onData: (service: string, characteristic: string, bytes: number[]) => void;
  /** Called if the device drops the link. */
  onClose: () => void;
}
export type GattCharacteristic = { service: string; uuid: string; properties: string[] };
export type BleDevice = { id: string; name?: string; rssi: number; likely: boolean };

/** Serial ports of ELM327 adapters. There is no standard one; `notify` carries the adapter's replies. */
export const SERIAL_PORTS = [
  // Vgate iCar Pro, vLinker.
  { service: '18f0', notify: '2af0', write: '2af1' },
  { service: 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', notify: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f', write: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f' },
  // OBDLink CX, Veepeak, Carista and most clones.
  { service: 'fff0', notify: 'fff1', write: 'fff2' },
  // LELink and HM-10 style clones; some have a separate characteristic for commands.
  { service: 'ffe0', notify: 'ffe1', write: 'ffe1' },
  { service: 'ffe0', notify: 'ffe1', write: 'ffe2' },
  // Microchip RN4020 (MLDP), the module in SAVY adapters.
  { service: '00035b03-58e6-07dd-021a-08123a000300', notify: '00035b03-58e6-07dd-021a-08123a000301', write: '00035b03-58e6-07dd-021a-08123a000301', speaksFirst: true },
  // Microchip RN4870 and BM70.
  { service: '49535343-fe7d-4ae5-8fa9-9fafd205e455', notify: '49535343-1e4d-4bd9-ba61-23c647249616', write: '49535343-8841-43f4-a8d4-ecbe34729bb3' },
  // Nordic UART.
  { service: '6e400001-b5a3-f393-e0a9-e50e24dcca9e', notify: '6e400003-b5a3-f393-e0a9-e50e24dcca9e', write: '6e400002-b5a3-f393-e0a9-e50e24dcca9e' },
];

/** Device information worth reporting. The serial number is wanted by the adapter's own app and may not be printed on it. */
const DEVICE_INFO: Record<string, string> = { '2a25': 'Serial number', '2a29': 'Manufacturer', '2a24': 'Model', '2a27': 'Hardware', '2a26': 'Firmware', '2a28': 'Software' };

const LIKELY_NAME = /obd|elm|vgate|v-?link|icar|veepeak|konnwei|viecar|carista|lelink|savy|aytomic|rn4020/i;

const CONNECT_TIMEOUT_MS = 15000;
/** Long enough to answer an iPhone pairing request. */
const SUBSCRIBE_TIMEOUT_MS = 30000;
const READ_TIMEOUT_MS = 3000;
const PROBE_TIMEOUT_MS = 2500;
/** How long an adapter that did not answer is listened to, in case it speaks first or hangs up: SAVY's link once ended after 47 s. */
const LISTEN_MS = 40000;
/**
 * What else an adapter that ignores ATI is asked, one after another: an empty line, the names of ELM327 and STN chips
 * with other line endings, and which values the car has (0100). All of it only reads. Nothing binary is sent:
 * in an unknown protocol it could mean anything.
 */
export const QUESTIONS = ['\r\n', 'ATI\r\n', 'ATI\n', 'STI\r\n', '0100\r', '0100\r\n'];
const QUESTION_MS = 1500;
/** SAVY has sent something before it was asked anything. */
const FIRST_WORDS_MS = 3000;
const MAX_PACKETS = 40;
const SETTLE_MS = 200;
/** Asks an ELM327 for its name; it does not touch the car. */
const PROBE = 'ATI\r';

export function looksLikeAdapter(name: string | undefined, services: string[] = []): boolean {
  return LIKELY_NAME.test(name ?? '') || services.some((s) => SERIAL_PORTS.some((p) => p.service === s.toLowerCase()));
}

/**
 * The adapter to connect to without asking: the one used last, or else the only likely one.
 * undefined if the person has to choose.
 */
export function pickAdapter(devices: BleDevice[], lastId?: string): BleDevice | undefined {
  const likely = devices.filter((d) => d.likely);
  return devices.find((d) => d.id === lastId) ?? (likely.length === 1 ? likely[0] : undefined);
}

/** The adapter connected but does not talk like an ELM327. `report` says what it is, for sharing. */
export class NotElmError extends ObdError {
  constructor(public report: string) {
    super('NOT_ELM');
  }
}

const toBytes = (text: string) => [...text].map((c) => c.charCodeAt(0));
const toText = (bytes: number[]) => String.fromCharCode(...bytes);
const printable = (bytes: number[]) => toText(bytes.map((b) => (b >= 0x20 && b < 0x7f ? b : 0x2e)));
const hex = (bytes: number[]) => bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
const reason = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'string' ? e : JSON.stringify(e));
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('no answer')), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/**
 * Finds the adapter's serial port by asking on each known one, then carries text over it.
 * A `patient` one waits for the adapter to come into range, however long that takes.
 */
export function createBleTransport(link: GattLink, patient = false, listenMs = LISTEN_MS): Transport {
  let closed = false;
  let connectedAt = 0;
  /** What happened since the connection and when, to see for example when an adapter hangs up. */
  const events: string[] = [];
  const at = () => `${((Date.now() - connectedAt) / 1000).toFixed(1)} s`;
  const note = (text: string) => void events.push(`${at()} ${text}`);
  let packets = 0;
  let reading = false;
  let unanswered = false;
  const history = () => ['', 'What happened:', ...events].join('\n');
  let port: { notify: GattCharacteristic; write: GattCharacteristic; acknowledged: boolean } | undefined;
  /** While the port is being looked for: everything the device says. */
  let heard: ((c: { service: string; uuid: string }, bytes: number[]) => void) | undefined;
  /** While the report is made: the end of the link is part of it, not a failure. */
  let hungUp: (() => void) | undefined;

  const stopIfClosed = () => {
    if (closed) throw new ObdError('DISCONNECTED');
  };

  const findPort = async (all: GattCharacteristic[]) => {
    const log: string[] = [];
    const unclear: GattCharacteristic[] = [];
    for (const known of SERIAL_PORTS) {
      const find = (uuid: string) => all.find((c) => c.service === known.service && c.uuid === uuid);
      const notify = find(known.notify);
      const write = find(known.write);
      if (!notify || !write) continue;

      const replies: number[] = [];
      let answered = () => {};
      const answer = new Promise<void>((r) => (answered = r));
      heard = (c, bytes) => {
        if (c.service !== notify.service || c.uuid !== notify.uuid) return;
        replies.push(...bytes);
        if (toText(replies).includes('>')) answered();
      };
      let subscribed = false;
      try {
        await within(link.subscribe(notify), SUBSCRIBE_TIMEOUT_MS);
        subscribed = true;
        note('listening');
        if ('speaksFirst' in known) await wait(Math.min(FIRST_WORDS_MS, listenMs));
        // Twice, since the first command can be lost while the adapter wakes up. Then acknowledged: an adapter
        // that wants pairing first drops the other kind without a word.
        const both = write.properties.includes('Write') && write.properties.includes('WriteWithoutResponse');
        const only = !write.properties.includes('WriteWithoutResponse');
        for (const acknowledged of both ? [false, false, true] : [only, only]) {
          stopIfClosed();
          note(`asked ${JSON.stringify(PROBE)}${acknowledged ? ', to be confirmed' : ''}`);
          await within(link.write(write, toBytes(PROBE), acknowledged), acknowledged ? SUBSCRIBE_TIMEOUT_MS : PROBE_TIMEOUT_MS);
          const ok = await within(answer, PROBE_TIMEOUT_MS).then(() => true, () => false);
          if (ok) {
            // A second, late reply must not be taken for the answer to the next command.
            await wait(SETTLE_MS);
            return { notify, write, acknowledged };
          }
          unanswered = true;
        }
        log.push(`${notify.service} / ${notify.uuid}: sent ATI, ${replies.length ? `got ${hex(replies)}  "${printable(replies)}"` : 'no reply'}`);
        // Also one that said something else: SAVY sends an empty line of its own accord.
        unclear.push(write);
      } catch (e) {
        stopIfClosed();
        log.push(`${notify.service} / ${notify.uuid}: ${reason(e)}`);
        if (subscribed) unclear.push(write);
      }
    }
    const report = await describe(all, log);
    if (unclear.length) await listen(all, unclear);
    throw new NotElmError(`${report}\n${history()}`);
  };

  const describe = async (all: GattCharacteristic[], log: string[]) => {
    const lines = [`Name: ${link.name}`];
    for (const c of all) {
      const label = c.service === '180a' && DEVICE_INFO[c.uuid];
      if (!label) continue;
      const value = await within(link.read(c), READ_TIMEOUT_MS).catch(() => undefined);
      if (value) lines.push(`${label}: ${printable(value)}`);
    }
    lines.push('', 'Services:');
    for (const service of new Set(all.map((c) => c.service))) {
      lines.push(service);
      for (const c of all) if (c.service === service) lines.push(`  ${c.uuid} [${c.properties.join(', ')}]`);
    }
    lines.push('', 'Test:', ...(log.length ? log : ['no known serial port']));
    return lines.join('\n');
  };

  /** For an adapter that did not answer the command: is it silent, or does it speak another language? */
  const listen = async (all: GattCharacteristic[], unclear: GattCharacteristic[]) => {
    const end = new Promise<void>((r) => (hungUp = r));
    const work = async () => {
      for (const c of all) {
        if (!c.properties.includes('Read') || !unclear.some((w) => w.service === c.service)) continue;
        const value = await within(link.read(c), READ_TIMEOUT_MS).catch(() => undefined);
        note(`${c.uuid} holds: ${value ? `${hex(value)}  "${printable(value)}"` : 'cannot be read'}`);
      }
      heard = undefined;
      for (const w of unclear) {
        const acknowledged = w.properties.includes('Write');
        let held = '';
        for (const question of QUESTIONS) {
          if (closed) return;
          note(`asked ${JSON.stringify(question)}`);
          const problem = await within(link.write(w, toBytes(question), acknowledged), PROBE_TIMEOUT_MS).then(() => undefined, reason);
          if (problem) note(`not accepted: ${problem}`);
          await wait(Math.min(QUESTION_MS, listenMs));
          if (closed) return;
          // The answer may lie there to be read without being announced.
          if (!w.properties.includes('Read')) continue;
          reading = true;
          const value = await within(link.read(w), READ_TIMEOUT_MS).catch(() => undefined);
          reading = false;
          if (value && hex(value) !== held) note(`now holds: ${(held = hex(value))}  "${printable(value)}"`);
        }
      }
      await wait(listenMs);
    };
    stopIfClosed();
    await Promise.race([work(), end]);
    if (!closed) note(`still connected, ${packets} packets in all`);
  };

  const t: Transport = {
    onData: () => {},
    onClose: () => {},
    open: async () => {
      let opened = false;
      const dropped = new Promise<never>((_, reject) => {
        link.onClose = () => {
          if (closed) return;
          closed = true;
          if (!opened) note('the adapter ended the connection');
          if (hungUp) hungUp();
          else if (opened) t.onClose('connection closed');
          // Hung up on the questions: worth a report, unless it is just being waited for.
          else if (unanswered && !patient) reject(new NotElmError(`Name: ${link.name}\n${history()}`));
          else reject(new ObdError('DISCONNECTED'));
        };
      });
      link.onData = (service, uuid, bytes) => {
        if (port) {
          if (service === port.notify.service && uuid === port.notify.uuid) t.onData(toText(bytes));
        } else {
          // An iPhone may hand a value that was read over as if the adapter had sent it.
          if (++packets <= MAX_PACKETS) note(`${uuid}${reading ? ' (during a read)' : ''}: ${hex(bytes)}  "${printable(bytes)}"`);
          heard?.({ service, uuid }, bytes);
        }
      };
      try {
        const all = await Promise.race([patient ? link.connect() : within(link.connect(), CONNECT_TIMEOUT_MS), dropped]);
        stopIfClosed();
        connectedAt = Date.now();
        port = await Promise.race([findPort(all), dropped]);
        stopIfClosed();
        opened = true;
      } catch (e) {
        closed = true;
        link.close();
        throw e;
      }
    },
    write: (text) => {
      // A failed write shows up as a missing reply, which the caller handles anyway.
      if (port) link.write(port.write, toBytes(text), port.acknowledged).catch(() => {});
    },
    close: () => {
      closed = true;
      hungUp?.();
      link.close();
    },
  };
  return t;
}

/**
 * Carries text without asking whether the adapter understands it: for the terminal. Uses the known serial port if there
 * is one, or else the first service that takes text and sends some.
 */
export function createRawBleTransport(link: GattLink): Transport {
  let port: { notify: GattCharacteristic; write: GattCharacteristic } | undefined;
  let closed = false;
  const can = (c: GattCharacteristic, ...any: string[]) => any.some((p) => c.properties.includes(p));
  const t: Transport = {
    onData: () => {},
    onClose: () => {},
    open: async () => {
      let opened = false;
      const dropped = new Promise<never>((_, reject) => {
        link.onClose = () => {
          if (closed) return;
          closed = true;
          if (opened) t.onClose('connection closed');
          else reject(new ObdError('DISCONNECTED'));
        };
      });
      link.onData = (service, uuid, bytes) => {
        if (service === port?.notify.service && uuid === port.notify.uuid) t.onData(toText(bytes));
      };
      try {
        const all = await Promise.race([within(link.connect(), CONNECT_TIMEOUT_MS), dropped]);
        for (const k of SERIAL_PORTS) {
          const [notify, write] = [k.notify, k.write].map((uuid) => all.find((c) => c.service === k.service && c.uuid === uuid));
          if (notify && write) port ??= { notify, write };
        }
        for (const notify of all.filter((c) => can(c, 'Notify'))) {
          const write = all.find((c) => c.service === notify.service && can(c, 'Write', 'WriteWithoutResponse'));
          if (write) port ??= { notify, write };
        }
        if (!port) throw new ObdError('NOT_ELM');
        await Promise.race([within(link.subscribe(port.notify), SUBSCRIBE_TIMEOUT_MS), dropped]);
        if (closed) throw new ObdError('DISCONNECTED');
        opened = true;
      } catch (e) {
        closed = true;
        link.close();
        throw e;
      }
    },
    write: (text) => {
      // Acknowledged if possible, so that a refusal can be shown.
      if (port) link.write(port.write, toBytes(text), can(port.write, 'Write')).catch((e) => t.onData(`\r[${reason(e)}]\r`));
    },
    close: () => {
      closed = true;
      link.close();
    },
  };
  return t;
}
