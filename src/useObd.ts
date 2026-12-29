import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Elm327, type ScanResult } from './obd/elm327';
import type { FuelUse } from './obd/fuel';
import { SPEED_PID, type Pid } from './obd/pids';
import { ObdError } from './obd/protocol';
import { createDemoTransport } from './obd/simulator';
import { createBleLink, stopBleScan } from './obd/ble';
import { createBleTransport, NotElmError } from './obd/gatt';
import { createTcpTransport } from './obd/tcp';

type Ble = { id: string; name?: string };
/** `ble` is the Bluetooth adapter used last. */
export type Settings = { link: 'wifi' | 'ble'; host: string; port: string; ble?: Ble };
export type Target = 'demo' | 'wifi' | Ble;
export type SavedScan = ScanResult & { at: string; vin?: string };
/** What was read from the last real car, kept for after the link is gone. */
export type SavedCar = { at: string; vin?: string; adapter: string; voltage?: number; values: Record<number, number>; fuel?: FuelUse };
type Status = 'idle' | 'connecting' | 'connected';

const DEFAULTS: Settings = { link: 'wifi', host: '192.168.0.10', port: '35000' };
const SETTINGS_KEY = 'settings';
const SCANS_KEY = 'scans';
const CAR_KEY = 'lastCar';
const SAVE_EVERY_MS = 5000;
const MAX_SCANS = 50;
const POLL_PAUSE_MS = 150;
const SPEED_PAUSE_MS = 50;

export function explain(e: unknown, bluetooth: boolean): string {
  switch (e instanceof ObdError ? e.code : undefined) {
    case 'UNABLE_TO_CONNECT':
    case 'NO_DATA':
      return 'ადაპტერი პასუხობს, მანქანა კი არა. ჩართეთ ანთება და სცადეთ თავიდან.';
    case 'REJECTED':
      return 'მანქანამ წაშლაზე უარი თქვა. დატოვეთ ანთება ჩართული, ძრავი გამორთეთ და სცადეთ თავიდან.';
    case 'DISCONNECTED':
      return bluetooth
        ? 'კავშირი გაწყდა. შეამოწმეთ, რომ ტელეფონი ადაპტერთან ახლოსაა და ანთება ჩართულია.'
        : 'კავშირი გაწყდა. შეამოწმეთ, ტელეფონი ისევ ადაპტერის Wi-Fi-ზეა თუ არა.';
    case 'TIMEOUT':
      return 'ადაპტერმა დროულად არ უპასუხა. სცადეთ თავიდან.';
    case 'NOT_ELM':
      return 'ადაპტერთან Bluetooth კავშირი დამყარდა, მაგრამ ის ELM327-ის ენაზე არ პასუხობს, ამიტომ აპი მას ჯერ ვერ იყენებს. ანგარიში „დაკავშირების“ გვერდზეა.';
    case 'BLUETOOTH_OFF':
      return 'Bluetooth გამორთულია. ჩართეთ და სცადეთ თავიდან.';
    case 'BLUETOOTH_DENIED':
      return 'აპს Bluetooth-ზე წვდომა არ აქვს. ჩართეთ: პარამეტრები → კონფიდენციალურობა → Bluetooth.';
    case 'BLUETOOTH_MISSING':
      return 'ამ მოწყობილობას Bluetooth არ აქვს.';
    case undefined:
      if (bluetooth) return 'ადაპტერთან დაკავშირება ვერ მოხერხდა. დახურეთ სხვა აპი, რომელიც მას იყენებს, მიუახლოვდით და თავიდან მოძებნეთ.';
      return 'ადაპტერთან დაკავშირება ვერ მოხერხდა. შეამოწმეთ, რომ ტელეფონი ადაპტერის Wi-Fi-ზეა, IP და პორტი სწორია და აპს ადგილობრივ ქსელზე წვდომა აქვს (პარამეტრები → კონფიდენციალურობა → ადგილობრივი ქსელი).';
    default:
      return 'მანქანასთან კავშირის შეცდომა. სცადეთ თავიდან.';
  }
}

export function useObd() {
  const [settings, setSettings] = useState(DEFAULTS);
  const [status, setStatus] = useState<Status>('idle');
  const [demo, setDemo] = useState(false);
  const [error, setError] = useState<string>();
  const [report, setReport] = useState<string>();
  const [car, setCar] = useState<{ vin?: string; adapter: string; pids: Pid[]; hasFuel: boolean }>();
  const [values, setValues] = useState<Record<number, number | undefined>>({});
  const [fuel, setFuel] = useState<FuelUse>();
  const [voltage, setVoltage] = useState<number>();
  const [scans, setScans] = useState<SavedScan[]>([]);
  const [scan, setScan] = useState<SavedScan>();
  const [lastCar, setLastCar] = useState<SavedCar>();
  const [busy, setBusy] = useState<'scan' | 'clear'>();
  const elm = useRef<Elm327>(undefined);
  const speedOnly = useRef(false);

  useEffect(() => {
    AsyncStorage.getItem(SETTINGS_KEY).then((s) => s && setSettings({ ...DEFAULTS, ...JSON.parse(s) }));
    AsyncStorage.getItem(SCANS_KEY).then((s) => s && setScans(JSON.parse(s)));
    AsyncStorage.getItem(CAR_KEY).then((s) => s && setLastCar(JSON.parse(s)));
    return () => elm.current?.close();
  }, []);

  /** Asks for nothing but the speed, so that it updates as fast as the adapter can. */
  const setSpeedOnly = useCallback((on: boolean) => {
    speedOnly.current = on;
  }, []);

  const disconnect = useCallback(() => {
    const e = elm.current;
    elm.current = undefined;
    e?.close();
    setStatus('idle');
  }, []);

  const saveCar = (c: SavedCar) => {
    setLastCar(c);
    AsyncStorage.setItem(CAR_KEY, JSON.stringify(c)).catch(() => {});
  };

  const poll = async (e: Elm327, isDemo: boolean) => {
    const seen: SavedCar = { at: new Date().toISOString(), vin: e.vin, adapter: e.adapter, values: {} };
    const save = () => !isDemo && saveCar({ ...seen, values: { ...seen.values } });
    save();
    let savedAt = 0;
    while (elm.current === e) {
      const speed = speedOnly.current && e.pids.find((p) => p.pid === SPEED_PID);
      if (speed) {
        const v = await e.read(speed).catch(() => undefined);
        if (elm.current === e) setValues((old) => ({ ...old, [SPEED_PID]: v }));
        // Lets the screen draw even if the adapter answers at once.
        await new Promise((r) => setTimeout(r, SPEED_PAUSE_MS));
        continue;
      }
      for (const pid of e.pids) {
        if (elm.current !== e || speedOnly.current) break;
        // One unanswered reading blanks its tile; a dead link ends the loop through onDisconnect.
        const v = await e.read(pid).catch(() => undefined);
        if (v !== undefined) {
          seen.values[pid.pid] = v;
          seen.at = new Date().toISOString();
        }
        if (elm.current === e) setValues((old) => ({ ...old, [pid.pid]: v }));
        // Right after the speed, so that both belong to the same moment.
        if (pid.pid === SPEED_PID && e.fuelSource) {
          const f = await e.readFuel(v).catch(() => undefined);
          if (f) seen.fuel = f;
          if (elm.current === e) setFuel(f);
        }
      }
      const v = await e.voltage().catch(() => undefined);
      if (v !== undefined) seen.voltage = v;
      if (elm.current === e) setVoltage(v);
      if (Date.now() - savedAt >= SAVE_EVERY_MS) {
        save();
        savedAt = Date.now();
      }
      await new Promise((r) => setTimeout(r, POLL_PAUSE_MS));
    }
    // Unless another car is being connected already, keep the very last readings.
    if (!elm.current) save();
  };

  /** Resolves to true once the car answers. */
  const connect = async (target: Target): Promise<boolean> => {
    const useDemo = target === 'demo';
    const bluetooth = typeof target === 'object';
    const host = settings.host.trim();
    const port = Number(settings.port);
    if (target === 'wifi' && (!host || !Number.isInteger(port) || port < 1 || port > 65535)) {
      setError('შეამოწმეთ IP მისამართი და პორტი.');
      return false;
    }
    setError(undefined);
    setReport(undefined);
    setScan(undefined);
    setValues({});
    setFuel(undefined);
    setVoltage(undefined);
    setCar(undefined);
    setDemo(useDemo);
    setStatus('connecting');
    if (!useDemo) {
      const next: Settings = bluetooth ? { ...settings, link: 'ble', ble: { id: target.id, name: target.name } } : { ...settings, link: 'wifi' };
      setSettings(next);
      AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    }
    if (bluetooth) stopBleScan();

    const e = new Elm327(
      useDemo ? createDemoTransport() : bluetooth ? createBleTransport(createBleLink(target)) : createTcpTransport(host, port),
    );
    elm.current = e;
    e.onDisconnect = () => {
      if (elm.current !== e) return;
      elm.current = undefined;
      setStatus('idle');
      setError(explain(new ObdError('DISCONNECTED'), bluetooth));
    };
    try {
      await e.connect();
      if (elm.current !== e) {
        e.close();
        return false;
      }
      setCar({ vin: e.vin, adapter: e.adapter, pids: e.pids, hasFuel: !!e.fuelSource });
      setStatus('connected');
      poll(e, useDemo);
      return true;
    } catch (err) {
      if (elm.current !== e) return false;
      elm.current = undefined;
      setStatus('idle');
      setError(explain(err, bluetooth));
      if (err instanceof NotElmError) setReport(err.report);
      return false;
    }
  };

  const runScan = async (e: Elm327) => {
    const result: SavedScan = { ...(await e.scan()), at: new Date().toISOString(), vin: e.vin };
    setScan(result);
    if (demo) return;
    const next = [result, ...scans].slice(0, MAX_SCANS);
    setScans(next);
    await AsyncStorage.setItem(SCANS_KEY, JSON.stringify(next));
  };

  const act = async (kind: 'scan' | 'clear') => {
    const e = elm.current;
    if (!e || busy) return;
    setBusy(kind);
    setError(undefined);
    try {
      if (kind === 'clear') await e.clearDtcs();
      await runScan(e);
    } catch (err) {
      if (elm.current === e) setError(explain(err, settings.link === 'ble'));
    } finally {
      setBusy(undefined);
    }
  };

  return { settings, setSettings, status, demo, error, report, car, values, fuel, voltage, scan, scans, lastCar, busy, connect, disconnect, act, setSpeedOnly };
}
