import type { GattCharacteristic, GattLink } from './gatt';

/** A made-up Bluetooth adapter. Used by the tests and the browser preview. */
export function createSimulatedLink(
  name: string,
  characteristics: GattCharacteristic[],
  answer: (text: string, to: GattCharacteristic, acknowledged: boolean) => string | undefined,
): GattLink {
  const listening = new Set<GattCharacteristic>();
  let open = true;
  const link: GattLink = {
    name,
    onData: () => {},
    onClose: () => {},
    connect: async () => characteristics,
    read: async () => [...name].map((c) => c.charCodeAt(0)),
    subscribe: async (c) => void listening.add(c),
    write: async (c, bytes, acknowledged) => {
      const reply = answer(String.fromCharCode(...bytes), c, acknowledged);
      // Real adapters send at most 20 bytes at a time.
      for (let i = 0; reply && i < reply.length; i += 20) {
        const part = [...reply.slice(i, i + 20)].map((x) => x.charCodeAt(0));
        setTimeout(() => open && listening.forEach((l) => l.service === c.service && link.onData(l.service, l.uuid, part)), 5);
      }
    },
    close: () => {
      open = false;
    },
  };
  return link;
}

const characteristic = (service: string, uuid: string, ...properties: string[]): GattCharacteristic => ({ service, uuid, properties });

export const CLONE_GATT = [
  characteristic('180a', '2a29', 'Read'),
  characteristic('fff0', 'fff1', 'Notify'),
  characteristic('fff0', 'fff2', 'WriteWithoutResponse'),
];
const MLDP = '00035b03-58e6-07dd-021a-08123a0003';
export const RN4020_GATT = [
  characteristic('180a', '2a29', 'Read'),
  characteristic('180a', '2a25', 'Read'),
  characteristic(MLDP + '00', MLDP + '01', 'Read', 'Write', 'WriteWithoutResponse', 'Notify', 'Indicate'),
  characteristic(MLDP + '00', MLDP + 'ff', 'Read', 'Write'),
];
