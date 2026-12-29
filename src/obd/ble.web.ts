import type { BleDevice, GattLink } from './gatt';
import { CLONE_GATT, createSimulatedLink, RN4020_GATT } from './gatt-simulator';
import { ElmSimulator } from './simulator';

/** The browser preview has no Bluetooth, so it offers made-up adapters: ones that work, one that talks another language. */
const DEVICES: BleDevice[] = [
  { id: 'phone', rssi: -80, likely: false },
  { id: 'tv', name: 'TV', rssi: -50, likely: false },
  { id: 'elm', name: 'OBDII (simulated)', rssi: -60, likely: true },
  { id: 'elm-off', name: 'OBDII, engine off (simulated)', rssi: -65, likely: true },
  { id: 'elm-2', name: 'OBDII, another car (simulated)', rssi: -66, likely: true },
  { id: 'savy', name: 'SAVY (simulated)', rssi: -70, likely: true },
];

export async function scanBle(onDevice: (d: BleDevice) => void): Promise<void> {
  for (const d of DEVICES) {
    await new Promise((r) => setTimeout(r, 100));
    onDevice(d);
  }
}

export function stopBleScan(): void {}

export function createBleLink({ id, name }: { id: string; name?: string }): GattLink {
  const sim = new ElmSimulator(id === 'elm-2' ? '1FAHP3F20CL000000' : 'KNDCB3LC8K5000000');
  sim.engine = id !== 'elm-off';
  return id.startsWith('elm')
    ? createSimulatedLink(name ?? id, CLONE_GATT, (text) => sim.reply(text.trim()))
    : createSimulatedLink(name ?? id, RN4020_GATT, () => '\x01\x02OK');
}
