import { ObdError } from './protocol';
import type { Transport } from './transport';

/** What the app needs from one Bluetooth LE device. UUIDs are lower case, 16-bit ones as four digits. */
export interface GattLink {
  name: string;
  connect(): Promise<GattCharacteristic[]>;
  read(c: GattCharacteristic): Promise<number[]>;
  subscribe(c: GattCharacteristic): Promise<void>;
  write(c: GattCharacteristic, bytes: number[]): Promise<void>;
  /** Also gives up on a connection that is still being made. */
  close(): void;
  onData: (service: string, characteristic: string, bytes: number[]) => void;
  /** Called if the device drops the link. */
  onClose: () => void;
}
export type GattCharacteristic = { service: string; uuid: string; properties: string[] };
export type BleDevice = { id: string; name?: string; rssi: number; likely: boolean };

/** Serial ports of ELM327 adapters. There is no standard one; `notify` carries the adapter's replies. */
const SERIAL_PORTS = [
  // Vgate iCar Pro, vLinker.
  { service: '18f0', notify: '2af0', write: '2af1' },
  { service: 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', notify: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f', write: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f' },
  // OBDLink CX, Veepeak, Carista and most clones.
  { service: 'fff0', notify: 'fff1', write: 'fff2' },
  // LELink and HM-10 style clones; some have a separate characteristic for commands.
  { service: 'ffe0', notify: 'ffe1', write: 'ffe1' },
  { service: 'ffe0', notify: 'ffe1', write: 'ffe2' },
  // Microchip RN4020 (MLDP), the module in SAVY adapters.
  { service: '00035b03-58e6-07dd-021a-08123a000300', notify: '00035b03-58e6-07dd-021a-08123a000301', write: '00035b03-58e6-07dd-021a-08123a000301' },
  // Microchip RN4870 and BM70.
  { service: '49535343-fe7d-4ae5-8fa9-9fafd205e455', notify: '49535343-1e4d-4bd9-ba61-23c647249616', write: '49535343-8841-43f4-a8d4-ecbe34729bb3' },
  // Nordic UART.
  { service: '6e400001-b5a3-f393-e0a9-e50e24dcca9e', notify: '6e400003-b5a3-f393-e0a9-e50e24dcca9e', write: '6e400002-b5a3-f393-e0a9-e50e24dcca9e' },
];

/** Device information worth reporting. The serial number (2a25) is left out: the report gets shared. */
const DEVICE_INFO: Record<string, string> = { '2a29': 'Manufacturer', '2a24': 'Model', '2a27': 'Hardware', '2a26': 'Firmware', '2a28': 'Software' };

const LIKELY_NAME = /obd|elm|vgate|v-?link|icar|veepeak|konnwei|viecar|carista|lelink|savy|aytomic|rn4020/i;

const CONNECT_TIMEOUT_MS = 15000;
/** Long enough to answer an iPhone pairing request. */
const SUBSCRIBE_TIMEOUT_MS = 30000;
const READ_TIMEOUT_MS = 3000;
const PROBE_TIMEOUT_MS = 2500;
/** The first command can be lost while the adapter wakes up. */
const PROBE_ATTEMPTS = 2;
const SETTLE_MS = 200;
/** Asks an ELM327 for its name; it does not touch the car. */
const PROBE = 'ATI\r';

export function looksLikeAdapter(name: string | undefined, services: string[] = []): boolean {
  return LIKELY_NAME.test(name ?? '') || services.some((s) => SERIAL_PORTS.some((p) => p.service === s.toLowerCase()));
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
export function createBleTransport(link: GattLink, patient = false): Transport {
  let closed = false;
  let port: { notify: GattCharacteristic; write: GattCharacteristic } | undefined;
  /** While the port is being looked for: everything the device says. */
  let heard: ((c: { service: string; uuid: string }, bytes: number[]) => void) | undefined;

  const stopIfClosed = () => {
    if (closed) throw new ObdError('DISCONNECTED');
  };

  const findPort = async (all: GattCharacteristic[]) => {
    const log: string[] = [];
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
      try {
        await within(link.subscribe(notify), SUBSCRIBE_TIMEOUT_MS);
        for (let i = 0; i < PROBE_ATTEMPTS; i++) {
          stopIfClosed();
          await within(link.write(write, toBytes(PROBE)), PROBE_TIMEOUT_MS);
          const ok = await within(answer, PROBE_TIMEOUT_MS).then(() => true, () => false);
          if (ok) {
            // A second, late reply must not be taken for the answer to the next command.
            await wait(SETTLE_MS);
            return { notify, write };
          }
        }
        log.push(`${notify.service} / ${notify.uuid}: sent ATI, ${replies.length ? `got ${hex(replies)}  "${printable(replies)}"` : 'no reply'}`);
      } catch (e) {
        stopIfClosed();
        log.push(`${notify.service} / ${notify.uuid}: ${e instanceof Error ? e.message : typeof e === 'string' ? e : JSON.stringify(e)}`);
      }
    }
    throw new NotElmError(await describe(all, log));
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
        if (port) {
          if (service === port.notify.service && uuid === port.notify.uuid) t.onData(toText(bytes));
        } else heard?.({ service, uuid }, bytes);
      };
      try {
        const all = await Promise.race([patient ? link.connect() : within(link.connect(), CONNECT_TIMEOUT_MS), dropped]);
        stopIfClosed();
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
      if (port) link.write(port.write, toBytes(text)).catch(() => {});
    },
    close: () => {
      closed = true;
      link.close();
    },
  };
  return t;
}
