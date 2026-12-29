/** Pure parsing of ELM327 replies. No I/O here. */

export type ObdErrorCode =
  | 'NO_DATA'
  | 'UNABLE_TO_CONNECT'
  | 'BUS_ERROR'
  | 'UNSUPPORTED'
  | 'REJECTED'
  | 'BAD_REPLY'
  | 'TIMEOUT'
  | 'DISCONNECTED'
  | 'NOT_ELM'
  | 'BLUETOOTH_OFF'
  | 'BLUETOOTH_DENIED'
  | 'BLUETOOTH_MISSING';

export class ObdError extends Error {
  constructor(public code: ObdErrorCode, detail = '') {
    super(detail ? `${code}: ${detail}` : code);
  }
}

export type Protocol = { can: boolean; headerChars: 0 | 3 | 8 };

/** ATDPN reply, e.g. "A6": auto-detected protocol 6. */
export function parseProtocol(reply: string): Protocol {
  const n = reply.replace(/[^0-9A-C]/gi, '').slice(-1).toUpperCase();
  if (n === '6' || n === '8') return { can: true, headerChars: 3 };
  if (n === '7' || n === '9') return { can: true, headerChars: 8 };
  return { can: false, headerChars: 0 };
}

export function throwIfError(raw: string): void {
  const s = raw.toUpperCase().replace(/\s+/g, '');
  if (s.includes('UNABLETOCONNECT')) throw new ObdError('UNABLE_TO_CONNECT');
  if (s.includes('NODATA')) throw new ObdError('NO_DATA');
  if (/ERROR|BUSBUSY|BUFFERFULL|STOPPED|LVRESET|ERR\d/.test(s)) throw new ObdError('BUS_ERROR', raw.trim());
  if (s === '?') throw new ObdError('UNSUPPORTED');
}

const toBytes = (hex: string) => (hex.match(/../g) ?? []).map((h) => parseInt(h, 16));

const hexLines = (raw: string) =>
  raw
    .toUpperCase()
    .split(/[\r\n]+/)
    .map((l) => l.replace(/\s+/g, ''))
    .filter((l) => /^[0-9A-F]+$/.test(l));

export type Message = { ecu: string; data: number[] };

/** Splits a reply into one payload per message, joining ISO-TP frames per ECU on CAN. */
export function parseMessages(raw: string, p: Protocol): Message[] {
  if (!p.can) return hexLines(raw).filter((l) => l.length % 2 === 0).map((l) => ({ ecu: '', data: toBytes(l) }));

  const out: Message[] = [];
  const partial = new Map<string, { data: number[]; length: number; next: number }>();
  for (const line of hexLines(raw)) {
    const ecu = line.slice(0, p.headerChars);
    const b = toBytes(line.slice(p.headerChars));
    if (b.length < 2) continue;
    const type = b[0] >> 4;
    if (type === 0) {
      const length = b[0] & 0x0f;
      if (length > 0 && b.length > length) out.push({ ecu, data: b.slice(1, 1 + length) });
    } else if (type === 1) {
      partial.set(ecu, { data: b.slice(2), length: ((b[0] & 0x0f) << 8) | b[1], next: 1 });
    } else if (type === 2) {
      const m = partial.get(ecu);
      if (!m) continue;
      if ((b[0] & 0x0f) !== m.next) {
        throw new ObdError('BAD_REPLY', 'missing frame');
      }
      m.next = (m.next + 1) & 0x0f;
      m.data.push(...b.slice(1));
      if (m.data.length >= m.length) {
        out.push({ ecu, data: m.data.slice(0, m.length) });
        partial.delete(ecu);
      }
    }
  }
  // A lost frame must not look like "nothing found".
  if (partial.size > 0) throw new ObdError('BAD_REPLY', 'incomplete multi-frame message');
  return out;
}

export function decodeDtc(a: number, b: number): string {
  return 'PCBU'[a >> 6] + ((a >> 4) & 3) + (a & 0x0f).toString(16).toUpperCase() + b.toString(16).toUpperCase().padStart(2, '0');
}

/** Trouble codes in the replies to mode 03, 07 or 0A. */
export function parseDtcs(messages: Message[], mode: number, can: boolean): string[] {
  const codes = new Set<string>();
  for (const { data } of messages) {
    if (data[0] !== mode + 0x40) continue;
    // CAN replies carry a count byte before the codes, older protocols do not.
    const body = data.slice(can ? 2 : 1);
    for (let i = 0; i + 1 < body.length; i += 2) {
      if (body[i] || body[i + 1]) codes.add(decodeDtc(body[i], body[i + 1]));
    }
  }
  return [...codes];
}

export function parseVin(messages: Message[], can: boolean): string | undefined {
  const parts = messages.filter((m) => m.data[0] === 0x49 && m.data[1] === 0x02);
  const chars = can ? (parts[0]?.data.slice(3) ?? []) : parts.flatMap((m) => m.data.slice(3));
  const vin = String.fromCharCode(...chars.filter((c) => c > 0x20 && c < 0x7f));
  return /^[A-HJ-NPR-Z0-9]{17}$/.test(vin) ? vin : undefined;
}

/** PIDs flagged in a "supported PIDs" reply (0100, 0120, ...). */
export function parseSupported(messages: Message[], base: number): number[] {
  const pids = new Set<number>();
  for (const { data } of messages) {
    if (data[0] !== 0x41 || data[1] !== base) continue;
    data.slice(2, 6).forEach((byte, i) => {
      for (let bit = 0; bit < 8; bit++) if (byte & (0x80 >> bit)) pids.add(base + i * 8 + bit + 1);
    });
  }
  return [...pids];
}
