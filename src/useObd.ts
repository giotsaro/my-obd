import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Elm327, type ScanResult } from './obd/elm327';
import type { Pid } from './obd/pids';
import { ObdError } from './obd/protocol';
import { createDemoTransport } from './obd/simulator';
import { createTcpTransport } from './obd/tcp';

export type Settings = { host: string; port: string };
export type SavedScan = ScanResult & { at: string; vin?: string };
type Status = 'idle' | 'connecting' | 'connected';

const DEFAULTS: Settings = { host: '192.168.0.10', port: '35000' };
const SETTINGS_KEY = 'settings';
const SCANS_KEY = 'scans';
const MAX_SCANS = 50;
const POLL_PAUSE_MS = 150;

function explain(e: unknown): string {
  switch (e instanceof ObdError ? e.code : undefined) {
    case 'UNABLE_TO_CONNECT':
    case 'NO_DATA':
      return 'ადაპტერი პასუხობს, მანქანა კი არა. ჩართეთ ანთება და სცადეთ თავიდან.';
    case 'REJECTED':
      return 'მანქანამ წაშლაზე უარი თქვა. დატოვეთ ანთება ჩართული, ძრავი გამორთეთ და სცადეთ თავიდან.';
    case 'DISCONNECTED':
      return 'კავშირი გაწყდა. შეამოწმეთ, ტელეფონი ისევ ადაპტერის Wi-Fi-ზეა თუ არა.';
    case 'TIMEOUT':
      return 'ადაპტერმა დროულად არ უპასუხა. სცადეთ თავიდან.';
    case undefined:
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
  const [car, setCar] = useState<{ vin?: string; adapter: string; pids: Pid[] }>();
  const [values, setValues] = useState<Record<number, number | undefined>>({});
  const [voltage, setVoltage] = useState<number>();
  const [scans, setScans] = useState<SavedScan[]>([]);
  const [scan, setScan] = useState<SavedScan>();
  const [busy, setBusy] = useState<'scan' | 'clear'>();
  const elm = useRef<Elm327>(undefined);

  useEffect(() => {
    AsyncStorage.getItem(SETTINGS_KEY).then((s) => s && setSettings(JSON.parse(s)));
    AsyncStorage.getItem(SCANS_KEY).then((s) => s && setScans(JSON.parse(s)));
    return () => elm.current?.close();
  }, []);

  const disconnect = useCallback(() => {
    const e = elm.current;
    elm.current = undefined;
    e?.close();
    setStatus('idle');
  }, []);

  const poll = async (e: Elm327) => {
    while (elm.current === e) {
      for (const pid of e.pids) {
        if (elm.current !== e) return;
        // One unanswered reading blanks its tile; a dead link ends the loop through onDisconnect.
        const v = await e.read(pid).catch(() => undefined);
        if (elm.current === e) setValues((old) => ({ ...old, [pid.pid]: v }));
      }
      const v = await e.voltage().catch(() => undefined);
      if (elm.current === e) setVoltage(v);
      await new Promise((r) => setTimeout(r, POLL_PAUSE_MS));
    }
  };

  const connect = async (useDemo: boolean) => {
    const host = settings.host.trim();
    const port = Number(settings.port);
    if (!useDemo && (!host || !Number.isInteger(port) || port < 1 || port > 65535)) {
      setError('შეამოწმეთ IP მისამართი და პორტი.');
      return;
    }
    setError(undefined);
    setScan(undefined);
    setValues({});
    setVoltage(undefined);
    setCar(undefined);
    setDemo(useDemo);
    setStatus('connecting');
    if (!useDemo) AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

    const e = new Elm327(useDemo ? createDemoTransport() : createTcpTransport(host, port));
    elm.current = e;
    e.onDisconnect = () => {
      if (elm.current !== e) return;
      elm.current = undefined;
      setStatus('idle');
      setError(explain(new ObdError('DISCONNECTED')));
    };
    try {
      await e.connect();
      if (elm.current !== e) return e.close();
      setCar({ vin: e.vin, adapter: e.adapter, pids: e.pids });
      setStatus('connected');
      poll(e);
    } catch (err) {
      if (elm.current !== e) return;
      elm.current = undefined;
      setStatus('idle');
      setError(explain(err));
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
      if (elm.current === e) setError(explain(err));
    } finally {
      setBusy(undefined);
    }
  };

  return { settings, setSettings, status, demo, error, car, values, voltage, scan, scans, busy, connect, disconnect, act };
}
