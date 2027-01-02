import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { hideCard, showCard } from './card';
import { readCar, waitForCar } from './drive';
import { noteCodes, type CodeLog } from './codeLog';
import { Elm327, type ScanResult } from './obd/elm327';
import type { FuelUse } from './obd/fuel';
import { COOLANT_PID, FUEL_LEVEL_PID, ODOMETER_PID, RPM_PID, SPEED_PID, type Pid } from './obd/pids';
import { ObdError } from './obd/protocol';
import { createDemoTransport } from './obd/simulator';
import { createBleLink, stopBleScan } from './obd/ble';
import { createBleTransport, createRawBleTransport, NotElmError } from './obd/gatt';
import { createTcpTransport } from './obd/tcp';
import { addReading, CODES_KEY, loadParked, PARKED_KEY, SCANS_KEY, type ParkedCar, type SavedReading, type SavedScan, load, VEHICLE_PREFIX } from './history';
import { allowParking, currentPlace, startFollowing, stopFollowing } from './parking';
import { SETTLE_MS, type ClearAnswer } from './remoteClear';
import { useRemote } from './useRemote';
import { useService } from './useService';
import { useSite } from './useSite';
import { useTerminal } from './useTerminal';
import { useTrips } from './useTrips';
import { vehicleName, type Vehicle } from './vehicle';
import { warnings } from './warnings';

type Ble = { id: string; name?: string };
export type Settings = {
  /** What the connection page shows. */
  link: 'wifi' | 'ble';
  host: string;
  port: string;
  /** The Bluetooth adapter tried last. */
  ble?: Ble;
  /** Connect without being asked, to `known`: the last adapter that a car answered through. */
  auto: boolean;
  known?: 'wifi' | Ble;
  /** Use the phone's location: for the route, for where the car was left, and to go on working in the background. */
  parking: boolean;
  /** The person has been asked about that once. */
  parkingAsked?: boolean;
  /** Let the site clear trouble codes. */
  remoteClear: boolean;
};
export type Target = 'demo' | 'wifi' | Ble;
/** What was read from the last real car, kept for after the link is gone. */
export type SavedCar = SavedReading & { adapter: string };
/**
 * waiting: looking for the known adapter without being asked.
 * asleep: the adapter is connected, the car is switched off.
 */
type Status = 'idle' | 'waiting' | 'connecting' | 'asleep' | 'connected';

const DEFAULTS: Settings = { link: 'wifi', host: '192.168.0.10', port: '35000', auto: true, parking: false, remoteClear: false };
const SETTINGS_KEY = 'settings';
const CAR_KEY = 'lastCar';
const SAVE_EVERY_MS = 5000;
const MAX_SCANS = 50;
/** The site takes the app for closed after 25 s without news. */
const MIRROR_EVERY_MS = 10000;
/** How often a drive looks for new codes: a quick question about the warning light, and a full check. */
const LIGHT_EVERY_MS = 60000;
const SCAN_EVERY_MS = 5 * 60000;
/** Soon enough that iOS has not paused the app yet: from then on it waits for a Bluetooth adapter by itself. */
const FIRST_RETRY_MS = 1000;
const RETRY_MS = 5000;
const MAX_RETRY_MS = 60000;
/** After the car or the link is gone, go on working in the background this long: it may be a short stop. */
const GRACE_MS = 10 * 60000;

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

const codesOf = (s: ScanResult) => JSON.stringify([s.stored, s.pending, s.permanent ?? []].map((c) => [...c].sort()));

export function useObd() {
  const [settings, setSettingsState] = useState(DEFAULTS);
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
  const [parked, setParked] = useState<ParkedCar[]>([]);
  /** The car whose trips and codes the person looks at; undefined: the newest one. */
  const [viewed, setViewed] = useState<{ vin?: string }>();
  const [vehiclesChanged, setVehiclesChanged] = useState(0);
  const [codeLog, setCodeLog] = useState<CodeLog>({ events: [], checked: {} });
  const [remoteAnswer, setRemoteAnswer] = useState<ClearAnswer>();
  const [busy, setBusyState] = useState<'scan' | 'clear'>();
  const { trips, begin: beginTrip, add: addToTrip, end: endTrip, current: currentTrip, running: runningTrip } = useTrips();
  const site = useSite(currentTrip);
  const service = useService(trips, status === 'connected' ? { vin: car?.vin, km: values[ODOMETER_PID] } : undefined);

  /** Mileage and oil as the site gets them. */
  const serviceShown = useRef((_vin?: string): Pick<SavedReading, 'mileage' | 'oil'> => ({}));
  serviceShown.current = (vin) => {
    const { km, total, oil, left } = service.of(vin);
    return {
      mileage: total === undefined ? undefined : { km: Math.round(total), exact: !!km?.car },
      oil: oil && { ...oil, left: left === undefined ? undefined : Math.round(left) },
    };
  };

  const elm = useRef<Elm327>(undefined);
  const speedOnly = useRef(false);
  // A connection outlives many renders, so it reads these instead of the state of the render it began in.
  const settingsNow = useRef(DEFAULTS);
  const scansNow = useRef<SavedScan[]>([]);
  const codesNow = useRef<CodeLog>({ events: [], checked: {} });
  const busyNow = useRef<'scan' | 'clear'>(undefined);
  /** The car being read now, for the site. */
  const live = useRef<{ e: Elm327; seen: SavedCar }>(undefined);
  const setBusy = (b?: 'scan' | 'clear') => {
    busyNow.current = b;
    setBusyState(b);
  };
  /** Set by "disconnect": the app must not reconnect against the person's wish. */
  const paused = useRef(false);
  const wish = useRef(false);
  const demoNow = useRef(false);
  /** Location is on, so iOS does not pause the app. */
  const following = useRef<{ on: boolean; timer?: ReturnType<typeof setTimeout> }>({ on: false });
  const retry = useRef<{ timer?: ReturnType<typeof setTimeout>; count: number }>({ count: 0 });

  const follow = async () => {
    clearTimeout(following.current.timer);
    if (!settingsNow.current.parking) return;
    following.current.on = await startFollowing().then(() => true, () => false);
  };
  const unfollow = useCallback(async () => {
    clearTimeout(following.current.timer);
    following.current.on = false;
    await stopFollowing().catch(() => {});
  }, []);

  const setSettings = useCallback((next: Settings, store = false) => {
    settingsNow.current = next;
    setSettingsState(next);
    if (store) AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  /** Every check counts here, also one that found nothing new: it narrows down when the next code comes on. */
  const noteScan = (result: SavedScan) => {
    codesNow.current = noteCodes(codesNow.current, result);
    setCodeLog(codesNow.current);
    AsyncStorage.setItem(CODES_KEY, JSON.stringify(codesNow.current)).catch(() => {});
  };

  /** Rejects if the phone could not save it. */
  const storeScan = async (result: SavedScan) => {
    noteScan(result);
    scansNow.current = [result, ...scansNow.current].slice(0, MAX_SCANS);
    setScans(scansNow.current);
    await AsyncStorage.setItem(SCANS_KEY, JSON.stringify(scansNow.current));
    site.send();
  };

  /** How many codes the last check found. */
  const codeCount = useRef<number>(undefined);
  const showScan = (result: SavedScan) => {
    setScan(result);
    codeCount.current = new Set([...result.stored, ...result.pending, ...(result.permanent ?? [])]).size;
  };

  const saveCar = (c: SavedCar) => {
    setLastCar(c);
    AsyncStorage.setItem(CAR_KEY, JSON.stringify(c)).catch(() => {});
  };

  /** Asks for nothing but the speed, so that it updates as fast as the adapter can. */
  const setSpeedOnly = useCallback((on: boolean) => {
    speedOnly.current = on;
  }, []);

  /** Checks for trouble codes without being asked. Only a change is worth a line in the history. */
  const checkHealth = async (e: Elm327) => {
    if (busyNow.current) return;
    setBusy('scan');
    try {
      const result: SavedScan = { ...(await e.scan()), at: new Date().toISOString(), vin: e.vin };
      if (elm.current !== e) return;
      showScan(result);
      const before = scansNow.current.find((x) => x.vin === e.vin);
      if (!before || codesOf(before) !== codesOf(result)) await storeScan(result).catch(() => {});
      else noteScan(result);
    } catch {
      // The person can still read them by hand, and sees the error then.
    } finally {
      setBusy(undefined);
    }
  };

  const remote = useRemote({
    access: site.access,
    // The demo is a car of its own there, so that the site can be tried without a real one.
    hasSite: !!site.address,
    onNews: () => mirror(),
    onTerminal: (m) => terminal.fromSite(m),
    // A car that is switched off is asked once; if it answers, its codes are checked anyway.
    onCheck: () => {
      if (live.current) act('scan');
      else if (elm.current) tryCar();
    },
    online: !!site.address && (status === 'connected' || status === 'asleep'),
    allowed: () => settingsNow.current.remoteClear,
    asleep: () => !!elm.current && !live.current,
    wake: () => {
      wish.current = true;
    },
    car: () => live.current && { e: live.current.e, reading: live.current.seen, rpm: live.current.seen.values[RPM_PID], speed: live.current.seen.values[SPEED_PID] },
    exclusive: async (work) => {
      while (busyNow.current) await new Promise((r) => setTimeout(r, 300));
      setBusy('clear');
      try {
        return await work();
      } finally {
        setBusy(undefined);
      }
    },
    keep: storeScan,
    onAnswer: async (answer, vin) => {
      setRemoteAnswer(answer);
      if (answer.after) {
        const result: SavedScan = { ...answer.after, vin };
        showScan(result);
        await storeScan(result).catch(() => {});
      }
      site.send();
    },
  });

  /** From the moment the car answers until it is switched off or the link ends. */
  const useCar = async (e: Elm327, isDemo: boolean): Promise<'off' | 'closed'> => {
    const active = () => elm.current === e;
    const seen: SavedCar = { at: new Date().toISOString(), vin: e.vin, adapter: e.adapter, values: {} };
    const save = () => !isDemo && saveCar({ ...seen, values: { ...seen.values } });
    let savedAt = 0;
    let lastVolts: number | undefined;
    setValues({});
    setFuel(undefined);
    setVoltage(undefined);
    setScan(undefined);
    codeCount.current = undefined;
    setViewed(undefined);
    setCar({ vin: e.vin, adapter: e.adapter, pids: e.pids, hasFuel: !!e.fuelSource });
    setError(undefined);
    setStatus('connected');
    save();
    await beginTrip(e.vin);
    await follow();
    await checkHealth(e);
    let scannedAt = Date.now();
    let lightAt = scannedAt;
    let light = JSON.stringify(await e.warningLight().catch(() => undefined));
    if (active()) {
      live.current = { e, seen };
      remote.check();
    }

    const why = await readCar(e, {
      active,
      speedOnly: () => speedOnly.current,
      background: () => AppState.currentState !== 'active',
      onValue: (pid, v) => {
        if (v !== undefined) {
          seen.values[pid] = v;
          seen.at = new Date().toISOString();
        }
        setValues((old) => ({ ...old, [pid]: v }));
      },
      onFuel: (f) => {
        if (f) seen.fuel = f;
        setFuel(f);
      },
      onVoltage: (v) => {
        if (v !== undefined) {
          // The lower of two in a row would also catch the moment of starting.
          if (!seen.values[RPM_PID] && !seen.values[SPEED_PID] && lastVolts !== undefined) seen.restVoltage = Math.min(seen.restVoltage ?? Infinity, Math.max(v, lastVolts));
          seen.voltage = v;
        }
        lastVolts = v;
        setVoltage(v);
      },
      onSample: (x) => addToTrip(x, !isDemo && following.current.on),
      onRound: async () => {
        if (Date.now() - lightAt >= LIGHT_EVERY_MS) {
          lightAt = Date.now();
          const now = JSON.stringify(await e.warningLight().catch(() => undefined));
          if (now !== light || lightAt - scannedAt >= SCAN_EVERY_MS) {
            light = now;
            scannedAt = lightAt;
            await checkHealth(e);
          }
        }
        if (!active() || Date.now() - savedAt < SAVE_EVERY_MS) return;
        const known = isDemo || !e.vin ? undefined : await load<Vehicle>(VEHICLE_PREFIX + e.vin);
        const [coolant, fuelPercent] = [COOLANT_PID, FUEL_LEVEL_PID].map((p) => (seen.values[p] === undefined ? undefined : Math.round(seen.values[p])));
        showCard({
          car: isDemo ? 'დემო მანქანა' : known ? vehicleName(known) : 'ჩემი მანქანა',
          coolant,
          fuel: fuelPercent,
          volts: seen.voltage === undefined ? undefined : Number(seen.voltage.toFixed(1)),
          codes: codeCount.current,
          warning: warnings(seen.voltage, fuelPercent).length > 0,
        });
        save();
        savedAt = Date.now();
      },
    });

    if (live.current?.e === e) live.current = undefined;
    hideCard();
    endTrip();
    if (following.current.on) {
      const place = isDemo ? undefined : currentPlace();
      clearTimeout(following.current.timer);
      following.current.timer = setTimeout(unfollow, GRACE_MS);
      if (place) {
        const here = { ...place, vin: e.vin };
        const all = [here, ...(await loadParked()).filter((p) => p.vin !== e.vin)];
        setParked(all);
        AsyncStorage.setItem(PARKED_KEY, JSON.stringify(all)).catch(() => {});
      }
    }
    // Unless another car is being connected already, keep the very last readings.
    if (!elm.current || active()) save();
    if (Object.keys(seen.values).length) await addReading({ ...seen, ...serviceShown.current(e.vin) }).catch(() => {});
    site.send();
    return why;
  };

  /** Goes on for as long as the adapter is connected: the car may be switched off and on again. */
  const stay = async (e: Elm327, isDemo: boolean, carIsOn: boolean) => {
    const active = () => elm.current === e;
    let on = carIsOn;
    while (active()) {
      if (on && (await useCar(e, isDemo)) === 'closed') return;
      if (!active()) return;
      setStatus('asleep');
      on = await waitForCar(e, {
        active,
        takeWish: () => {
          const w = wish.current;
          wish.current = false;
          return w;
        },
      });
    }
  };

  /** Resolves to true once the car answers, or, without being asked (`auto`), once the adapter does. */
  const connect = async (target: Target, auto = false): Promise<boolean> => {
    const isDemo = target === 'demo';
    const bluetooth = typeof target === 'object';
    const host = settingsNow.current.host.trim();
    const port = Number(settingsNow.current.port);
    if (target === 'wifi' && (!host || !Number.isInteger(port) || port < 1 || port > 65535)) {
      setError('შეამოწმეთ IP მისამართი და პორტი.');
      return false;
    }
    clearTimeout(retry.current.timer);
    const old = elm.current;
    elm.current = undefined;
    old?.close();
    paused.current = false;
    if (!auto) {
      setError(undefined);
      setReport(undefined);
      retry.current.count = 0;
      if (!isDemo) {
        const now = settingsNow.current;
        setSettings(bluetooth ? { ...now, link: 'ble', ble: { id: target.id, name: target.name } } : { ...now, link: 'wifi' }, true);
      }
      if (bluetooth) stopBleScan();
    }
    setDemo(isDemo);
    demoNow.current = isDemo;
    setStatus(auto ? 'waiting' : 'connecting');

    const e = new Elm327(
      isDemo ? createDemoTransport() : bluetooth ? createBleTransport(createBleLink(target), auto) : createTcpTransport(host, port),
    );
    elm.current = e;
    e.onDisconnect = () => {
      if (elm.current !== e) return;
      elm.current = undefined;
      setStatus('idle');
      if (!auto || AppState.currentState === 'active') setError(explain(new ObdError('DISCONNECTED'), bluetooth));
      connectAgain();
    };
    try {
      if (auto) await e.openAdapter();
      else await e.connect();
      if (elm.current !== e) {
        e.close();
        return false;
      }
      retry.current.count = 0;
      const watched = AppState.currentState === 'active';
      if (watched && !settingsNow.current.parkingAsked) {
        setSettings({ ...settingsNow.current, parkingAsked: true }, true);
        const parking = await allowParking().catch(() => false);
        setSettings({ ...settingsNow.current, parking }, true);
        if (elm.current !== e) return false;
      }
      if (auto) wish.current = watched;
      else if (!isDemo) setSettings({ ...settingsNow.current, known: bluetooth ? { id: target.id, name: target.name } : 'wifi' }, true);
      stay(e, isDemo, !auto);
      return true;
    } catch (err) {
      if (elm.current !== e) return false;
      elm.current = undefined;
      setStatus('idle');
      if (!auto) {
        setError(explain(err, bluetooth));
        if (err instanceof NotElmError) setReport(err.report);
      }
      connectAgain();
      return false;
    }
  };

  /** Looks for the known adapter again, less and less often. Over Bluetooth iOS itself waits for it, even with the app closed. */
  const connectAgain = () => {
    const { auto, known } = settingsNow.current;
    clearTimeout(retry.current.timer);
    if (!auto || !known || paused.current || elm.current) return;
    const n = retry.current.count++;
    const delay = n === 0 ? FIRST_RETRY_MS : Math.min(MAX_RETRY_MS, RETRY_MS * 2 ** (n - 1));
    setStatus('waiting');
    retry.current.timer = setTimeout(() => {
      // iOS pauses the app soon in the background; then the next try over Wi-Fi is when the app is opened.
      if (!elm.current && (typeof known === 'object' || following.current.on || AppState.currentState === 'active')) connect(known, true);
    }, delay);
  };

  const start = useRef(() => {});
  start.current = () => {
    const { auto, known } = settingsNow.current;
    if (elm.current) {
      // The app was opened: worth one question to the car, even if its battery is resting.
      wish.current = true;
    } else if (auto && known && !paused.current) {
      retry.current.count = 0;
      connect(known, true);
    }
  };

  useEffect(() => {
    const read = async <T,>(key: string, use: (v: T) => void) => {
      const s = await AsyncStorage.getItem(key).catch(() => null);
      if (s) use(JSON.parse(s));
    };
    (async () => {
      await Promise.all([
        read<Settings>(SETTINGS_KEY, (v) => setSettings({ ...DEFAULTS, ...v })),
        read<SavedScan[]>(SCANS_KEY, (v) => {
          scansNow.current = v;
          setScans(v);
        }),
        read<CodeLog>(CODES_KEY, (v) => {
          codesNow.current = v;
          setCodeLog(v);
        }),
        read(CAR_KEY, setLastCar),
        loadParked().then(setParked),
      ]);
      // Left over if iOS ended the app during a drive.
      if (!elm.current) {
        hideCard();
        await unfollow();
      }
      start.current();
    })();
    const app = AppState.addEventListener('change', (s) => s === 'active' && start.current());
    return () => {
      app.remove();
      clearTimeout(retry.current.timer);
      elm.current?.close();
    };
  }, [setSettings, unfollow]);

  const disconnect = useCallback(() => {
    const e = elm.current;
    elm.current = undefined;
    paused.current = true;
    clearTimeout(retry.current.timer);
    e?.close();
    setStatus('idle');
    unfollow();
  }, [unfollow]);

  /**
   * Lends the adapter to the terminal: an adapter has room for one link. The app's own ends first.
   * `giveBack` lets the app connect by itself again, if it did so before.
   */
  const lend = useCallback(() => {
    const wasPaused = paused.current;
    const { link, ble, host, port } = settingsNow.current;
    const transport = demoNow.current ? createDemoTransport() : link === 'wifi' ? createTcpTransport(host.trim(), Number(port)) : ble && createRawBleTransport(createBleLink(ble));
    disconnect();
    const giveBack = () => {
      if (wasPaused) return;
      paused.current = false;
      start.current();
    };
    return { transport, giveBack };
  }, [disconnect]);

  const terminal = useTerminal({ lend, explain: (e) => explain(e, settingsNow.current.link === 'ble'), onOut: (out) => remote.tell('terminal-out', out) });

  const homeVin = status === 'connected' ? car?.vin : lastCar?.vin;
  /** What the app shows besides the car's values, for the site. */
  const shown = {
    state: status,
    link: demo ? 'demo' : settings.link,
    adapter: status === 'connected' || status === 'asleep' ? car?.adapter : settings.link === 'ble' ? settings.ble?.name : undefined,
    vin: homeVin,
    error,
    report,
    busy,
    // A check that found nothing new is not uploaded, but the app shows it.
    scan: scan && { at: scan.at, stored: scan.stored, pending: scan.pending, permanent: scan.permanent, clearedKm: scan.clearedKm, clearedMinutes: scan.clearedMinutes, warmUps: scan.warmUps, monitors: scan.monitors },
    remoteClear: settings.remoteClear,
    savedAt: site.at,
    ...serviceShown.current(homeVin),
    terminal: terminal.state,
  };
  const mirror = () => {
    const t = runningTrip();
    const trip = t && { start: t.start, km: t.km, maxSpeed: t.maxSpeed, movingSeconds: t.movingSeconds, litres: t.litres };
    remote.tell('app', { at: new Date().toISOString(), ...shown, trip });
  };
  const mirrorNow = useRef(mirror);
  mirrorNow.current = mirror;
  const changed = JSON.stringify(shown);
  useEffect(() => {
    mirrorNow.current();
    const timer = setInterval(() => mirrorNow.current(), MIRROR_EVERY_MS);
    return () => clearInterval(timer);
  }, [changed]);

  const setAuto = (auto: boolean) => {
    setSettings({ ...settingsNow.current, auto }, true);
    if (auto) {
      paused.current = false;
      if (!elm.current) start.current();
    } else if (status === 'waiting') disconnect();
  };

  const setParking = async (parking: boolean) => {
    if (parking && !(await allowParking().catch(() => false))) {
      setError('აპს მდებარეობაზე წვდომა არ აქვს. ჩართეთ: პარამეტრები → კონფიდენციალურობა → მდებარეობის სერვისები → ჩემი OBD.');
      return;
    }
    setSettings({ ...settingsNow.current, parking, parkingAsked: true }, true);
    if (!parking) unfollow();
    else if (live.current) await follow();
  };

  const setRemoteClear = (remoteClear: boolean) => {
    setSettings({ ...settingsNow.current, remoteClear }, true);
    if (remoteClear) remote.check();
  };

  /** Asks a car that seems switched off right now. */
  const tryCar = () => {
    wish.current = true;
  };

  const act = async (kind: 'scan' | 'clear') => {
    const e = elm.current;
    if (!e || busyNow.current) return;
    setBusy(kind);
    setError(undefined);
    try {
      if (kind === 'clear') {
        // The person is at the car and sees its state, so only a certain "running" stops this.
        if ((await e.engine()) === 'running') {
          setError('ძრავი მუშაობს ან მანქანა მოძრაობს. გამორთეთ, დატოვეთ მხოლოდ ანთება და სცადეთ თავიდან.');
          return;
        }
        const before: SavedScan = { ...(await e.scan()), at: new Date().toISOString(), vin: e.vin, freezeFrame: await e.freezeFrame() };
        await storeScan(before).catch(() => {});
        await e.clearDtcs();
        await new Promise((r) => setTimeout(r, SETTLE_MS));
      }
      const result: SavedScan = { ...(await e.scan()), at: new Date().toISOString(), vin: e.vin };
      showScan(result);
      await storeScan(result).catch(() => {});
    } catch (err) {
      if (elm.current === e) setError(explain(err, settingsNow.current.link === 'ble'));
    } finally {
      setBusy(undefined);
    }
  };

  const connectedCar = status === 'connected' ? car : undefined;
  const newest = connectedCar ?? lastCar;
  const cars = [...new Set([...(newest ? [newest.vin] : []), ...trips.map((t) => t.vin), ...scans.map((x) => x.vin), ...parked.map((p) => p.vin)])];
  // Only the demo was tried so far: it is not kept as the last car.
  const shownVin = viewed ? viewed.vin : newest ? newest.vin : cars[0];
  const showCar = (vin?: string) => setViewed({ vin });
  /** The model of a car has just become known. */
  const onVehicle = useCallback(() => {
    setVehiclesChanged((n) => n + 1);
    site.send();
  }, [site.send]);

  return {
    cars, shownVin, showCar, onVehicle, vehiclesChanged,
    settings, setSettings, setAuto, setParking, status, demo, error, report, car, values, fuel, voltage, scan, scans, lastCar, trips, parked, site, busy,
    codeLog, remoteAnswer, setRemoteClear, connect, disconnect, terminal, service, tryCar, act, setSpeedOnly,
  };
}
