import type { Transport } from './transport';

/** A small ELM327 on an 11-bit CAN car. Used by demo mode and by the tests. */
export const DEMO_VIN = 'DEM00000000000001';

export class ElmSimulator {
  /** Older cars do not give their mileage. */
  odometerKm?: number;
  /** Set to false to switch the simulated car off. */
  ignition = true;
  /** Set to false for a car that is switched on but not started. */
  engine = true;
  private headers = false;
  private echo = true;
  private cleared = false;
  private started = Date.now();

  constructor(private vin = DEMO_VIN) {}

  reply(cmdRaw: string): string {
    const cmd = cmdRaw.replace(/\s+/g, '').toUpperCase();
    const echo = this.echo ? cmdRaw + '\r' : '';
    return echo + this.answer(cmd) + '\r\r>';
  }

  private answer(cmd: string): string {
    if (cmd === 'ATZ') {
      this.headers = false;
      this.echo = true;
      return '\r\rELM327 v1.5';
    }
    if (cmd === 'ATE0') this.echo = false;
    if (cmd === 'ATH0' || cmd === 'ATH1') this.headers = cmd === 'ATH1';
    if (cmd === 'ATRV') return this.ignition && this.engine ? '14.1V' : '12.4V';
    if (cmd === 'ATDPN') return 'A6';
    if (cmd.startsWith('AT')) return 'OK';

    if (!this.ignition) return 'UNABLE TO CONNECT';

    const t = (Date.now() - this.started) / 1000;
    const rpm = this.engine ? Math.round((1500 + 900 * Math.sin(t / 3)) * 4) : 0;
    const word = (n: number) => [n >> 8, n & 0xff];
    const table: Record<string, number[]> = {
      '0100': [0x41, 0x00, 0x98, 0x1b, 0x80, 0x03],
      '0120': [0x41, 0x20, 0x80, 0x03, 0x80, 0x01],
      '0140': [0x41, 0x40, 0x54, 0x0c, 0x80, 0x30 + (this.odometerKm ? 1 : 0)],
      ...(this.odometerKm && {
        '0160': [0x41, 0x60, 0, 0, 0, 1],
        '0180': [0x41, 0x80, 0, 0, 0, 1],
        '01A0': [0x41, 0xa0, 0x04, 0, 0, 0],
        '01A6': [0x41, 0xa6, 0, ...[16, 8, 0].map((n) => ((this.odometerKm! * 10) >> n) & 0xff)],
      }),
      '0101': [0x41, 0x01, this.cleared ? 0x00 : 0x82, 0x07, 0x65, this.cleared ? 0x65 : 0x00],
      '0104': [0x41, 0x04, Math.round(90 + 50 * Math.sin(t / 3))],
      '0105': [0x41, 0x05, 40 + 88],
      '010C': [0x41, 0x0c, ...word(rpm)],
      '010D': [0x41, 0x0d, this.engine ? Math.round(45 + 25 * Math.sin(t / 5)) : 0],
      '010F': [0x41, 0x0f, 40 + 24],
      '0110': [0x41, 0x10, ...word(Math.round((rpm / 4) * 0.6))],
      '0111': [0x41, 0x11, Math.round(60 + 30 * Math.sin(t / 3))],
      '011F': [0x41, 0x1f, ...word(this.engine ? Math.round(t) + 1 : 0)],
      '0121': [0x41, 0x21, ...word(this.cleared ? 0 : 120)],
      '012F': [0x41, 0x2f, 158],
      '0130': [0x41, 0x30, this.cleared ? 0 : 61],
      '0131': [0x41, 0x31, ...word(this.cleared ? 0 : 2140)],
      '0142': [0x41, 0x42, ...word(14100)],
      '0144': [0x41, 0x44, 0x80, 0x00],
      '0146': [0x41, 0x46, 40 + 11],
      '014D': [0x41, 0x4d, ...word(this.cleared ? 0 : 150)],
      '014E': [0x41, 0x4e, ...word(this.cleared ? 0 : 3300)],
      '0151': [0x41, 0x51, 0x01],
      '015B': [0x41, 0x5b, 140],
      '015C': [0x41, 0x5c, 40 + 92],
      '0902': [0x49, 0x02, 0x01, ...[...this.vin].map((c) => c.charCodeAt(0))],
      ...(this.cleared ? {} : { '020200': [0x42, 0x02, 0x00, 0x04, 0x20], '020C00': [0x42, 0x0c, 0x00, ...word(2000 * 4)], '020500': [0x42, 0x05, 0x00, 40 + 90] }),
      '03': this.cleared ? [0x43, 0x00] : [0x43, 0x02, 0x04, 0x20, 0x01, 0x71],
      '07': this.cleared ? [0x47, 0x00] : [0x47, 0x01, 0x03, 0x02],
      '0A': [0x4a, 0x00],
    };
    if (cmd === '04') {
      this.cleared = true;
      return this.frames([0x44]);
    }
    return table[cmd] ? this.frames(table[cmd]) : 'NO DATA';
  }

  private frames(data: number[]): string {
    const hex = (b: number[]) => b.map((n) => n.toString(16).toUpperCase().padStart(2, '0')).join('');
    if (!this.headers) return hex(data);
    const pad = (b: number[]) => [...b, ...Array(8 - b.length).fill(0)];
    if (data.length <= 7) return '7E8' + hex(pad([data.length, ...data]));
    const lines = ['7E8' + hex([0x10 | (data.length >> 8), data.length & 0xff, ...data.slice(0, 6)])];
    for (let i = 6, n = 1; i < data.length; i += 7, n++) {
      lines.push('7E8' + hex(pad([0x20 | (n & 0x0f), ...data.slice(i, i + 7)])));
    }
    return lines.join('\r');
  }
}

export function createDemoTransport(): Transport {
  const sim = new ElmSimulator();
  let open = false;
  const t: Transport = {
    onData: () => {},
    onClose: () => {},
    open: async () => {
      open = true;
    },
    write: (text) => {
      setTimeout(() => open && t.onData(sim.reply(text.trim())), 40);
    },
    close: () => {
      open = false;
    },
  };
  return t;
}
