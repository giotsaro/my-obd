import BleManager, { type PeripheralInfo } from 'react-native-ble-manager';
import { looksLikeAdapter, type BleDevice, type GattLink } from './gatt';
import { ObdError } from './protocol';

/** Includes the time to answer the iPhone's permission question. */
const READY_TIMEOUT_MS = 60000;
const SCAN_SECONDS = 12;
/** Lets iOS start the app again when the adapter it waits for comes into range. */
const RESTORE_KEY = 'my-obd';
/** Time for iOS to report the end of a link, so that the next one does not take it for its own. */
const CLOSE_MS = 300;

let closing: Promise<void> = Promise.resolve();

/** Starts Bluetooth, which asks for permission the first time, and waits until it can be used. */
async function ready(): Promise<void> {
  await BleManager.start({ showAlert: false, restoreIdentifierKey: RESTORE_KEY });
  const state = await new Promise<string>((resolve) => {
    const done = (s: string) => {
      if (s === 'unknown' || s === 'resetting') return;
      clearTimeout(timer);
      sub.remove();
      resolve(s);
    };
    const timer = setTimeout(() => done('timeout'), READY_TIMEOUT_MS);
    const sub = BleManager.onDidUpdateState((e) => done(e.state));
    BleManager.checkState().then(done);
  });
  if (state === 'on') return;
  if (state === 'unauthorized') throw new ObdError('BLUETOOTH_DENIED');
  if (state === 'unsupported') throw new ObdError('BLUETOOTH_MISSING');
  throw new ObdError('BLUETOOTH_OFF');
}

/** Reports devices as they are heard. Resolves when the search ends; stopBleScan ends it early. */
export async function scanBle(onDevice: (d: BleDevice) => void): Promise<void> {
  await ready();
  const found = BleManager.onDiscoverPeripheral((p) => {
    const name = p.advertising?.localName || p.name;
    onDevice({ id: p.id, name, rssi: p.rssi, likely: looksLikeAdapter(name, p.advertising?.serviceUUIDs) });
  });
  let stopped: { remove(): void } | undefined;
  try {
    const end = new Promise<void>((r) => (stopped = BleManager.onStopScan(() => r())));
    await BleManager.scan({ seconds: SCAN_SECONDS });
    await end;
  } finally {
    found.remove();
    stopped?.remove();
  }
}

export function stopBleScan(): void {
  BleManager.stopScan().catch(() => {});
}

export function createBleLink({ id, name }: { id: string; name?: string }): GattLink {
  let subs: { remove(): void }[] = [];
  let closed = false;
  const release = () => {
    subs.forEach((s) => s.remove());
    subs = [];
  };
  const link: GattLink = {
    name: name ?? id,
    onData: () => {},
    onClose: () => {},
    connect: async () => {
      await ready();
      await closing;
      if (closed) throw new ObdError('DISCONNECTED');
      subs = [
        BleManager.onDisconnectPeripheral((e) => {
          if (e.peripheral !== id) return;
          release();
          link.onClose();
        }),
        BleManager.onDidUpdateValueForCharacteristic((e) => {
          if (e.peripheral === id) link.onData(e.service, e.characteristic, e.value);
        }),
      ];
      await BleManager.connect(id);
      const info: PeripheralInfo = await BleManager.retrieveServices(id);
      return (info.characteristics ?? []).map((c) => ({ service: c.service, uuid: c.characteristic, properties: Object.keys(c.properties) }));
    },
    read: (c) => BleManager.read(id, c.service, c.uuid),
    subscribe: (c) => BleManager.startNotification(id, c.service, c.uuid),
    write: (c, bytes) =>
      c.properties.includes('WriteWithoutResponse')
        ? BleManager.writeWithoutResponse(id, c.service, c.uuid, bytes)
        : BleManager.write(id, c.service, c.uuid, bytes),
    close: () => {
      closed = true;
      release();
      // On iOS this also cancels a connection attempt, which would otherwise wait forever.
      closing = BleManager.disconnect(id)
        .catch(() => {})
        .then(() => new Promise((r) => setTimeout(r, CLOSE_MS)));
    },
  };
  return link;
}
