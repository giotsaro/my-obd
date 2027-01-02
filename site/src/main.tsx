import { StrictMode, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { vehicleName } from '../../src/vehicle';
import { api, DEMO, query, SignedOut } from './api';
import { Cars } from './Cars';
import { Codes } from './Codes';
import { Home } from './Home';
import { hasVin } from './format';
import { useLive } from './live';
import { MapPage } from './MapPage';
import { Confirm } from './parts';
import { Shell } from './Shell';
import './style.css';
import { Terminal } from './Terminal';
import { Backup } from './Backup';
import { Push } from './Push';
import { Bluetooth } from './Bluetooth';
import { PhoneCard } from './PhoneCard';
import { withLatest } from './phone';
import { Trips } from './Trips';
import type { CarData, Listed } from './types';

type State = { cars: Listed[]; vin?: string; data?: CarData };

const DemoLink = () => <a className="button" href="/?demo">სატესტო მაგალითის ნახვა</a>;
/** Two of the same model are told apart by the end of the VIN. */
function nameOf(c: Listed, all: Listed[]): string {
  const name = (x: Listed) => x.car && vehicleName(x.car);
  const end = c.vin.slice(-6);
  if (!c.car) return hasVin(c.vin) ? `მანქანა …${end}` : 'მანქანა VIN-ის გარეშე';
  return all.some((x) => x !== c && name(x) === name(c)) ? `${name(c)} …${end}` : name(c)!;
}

/** As in the app's own demo mode, src/obd/simulator.ts. */
const DEMO_VIN = 'DEM00000000000001';

function useRoute() {
  const read = () => location.hash.replace(/^#\//, '').split('/');
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const change = () => {
      setRoute(read());
      scrollTo(0, 0);
    };
    addEventListener('hashchange', change);
    return () => removeEventListener('hashchange', change);
  }, []);
  return route;
}

function App() {
  const [page, id] = useRoute();
  const [state, setState] = useState<State>();
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState('');
  const { lives, phone, log, clearLog, tell, poke, check, demoOn, setDemoOn } = useLive(!!state);
  /** The car to show; undefined for the one used last. */
  const wanted = useRef<string>(undefined);
  /** Only the newest answer counts. */
  const asked = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++asked.current;
    try {
      const cars = await api<Listed[]>('GET', 'cars');
      const vin = wanted.current ?? cars[0]?.vin;
      const data = vin === undefined ? undefined : await api<CarData>('GET', `car?${query({ vin })}`);
      if (mine !== asked.current) return;
      wanted.current = vin;
      setState({ cars, vin, data });
      setSignedOut(false);
      setError('');
    } catch (e) {
      if (mine !== asked.current) return;
      if (e instanceof SignedOut) {
        setSignedOut(true);
        setState(undefined);
      } else setError((e as Error).message);
    }
  }, []);
  const show = useCallback((vin: string | undefined) => {
    wanted.current = vin;
    return reload();
  }, [reload]);
  const vin = state?.vin;
  const live = vin === undefined ? undefined : lives[vin];

  useEffect(() => void reload(), [reload]);
  // A notice was tapped while the site was open.
  useEffect(() => {
    const open = ({ data }: MessageEvent) => {
      if (typeof data?.open !== 'string') return;
      location.hash = data.open;
      void reload();
    };
    navigator.serviceWorker?.addEventListener('message', open);
    return () => navigator.serviceWorker?.removeEventListener('message', open);
  }, [reload]);
  // The drive that has just ended is uploaded about then.
  const sending = Object.keys(lives).sort().join();
  const before = useRef(sending);
  const picked = useRef(false);
  useEffect(() => {
    if (before.current === sending) return;
    before.current = sending;
    const [first] = Object.keys(lives);
    // The car being driven is shown by itself, unless another was chosen here.
    if (first !== undefined && !picked.current && wanted.current !== first && !(wanted.current! in lives)) void show(first);
    else void reload();
  }, [sending, lives, show, reload]);
  // A car seen for the first time: its name comes with its first upload.
  const nameless = !!state && Object.keys(lives).some((v) => !state.cars.some((c) => c.vin === v && (c.car || !hasVin(v))));
  useEffect(() => {
    if (!nameless) return;
    const t = setInterval(reload, 15000);
    return () => clearInterval(t);
  }, [nameless, reload]);
  // A drive may have been uploaded while the page was in the background.
  useEffect(() => {
    const back = () => document.visibilityState === 'visible' && !signedOut && reload();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [reload, signedOut]);

  if (signedOut) return <Login done={reload} />;
  const problem = error && (
    <>
      <p className="error" role="alert">{error}</p>
      <button onClick={reload}>თავიდან ცდა</button>
    </>
  );
  if (!state) return <Shell>{problem || <p className="dim">იტვირთება…</p>}</Shell>;

  const data = state.data && phone && (phone.vin ?? '') === vin ? { ...state.data, scans: withLatest(state.data.scans, phone.scan) } : state.data;
  // A new car is seen here before its first upload.
  const cars = [...state.cars, ...[...new Set([...Object.keys(lives), ...(vin === undefined ? [] : [vin])])].filter((v) => !state.cars.some((c) => c.vin === v)).map((v): Listed => ({ vin: v, car: null }))];
  const car = cars.find((c) => c.vin === vin);
  const signOut = async () => {
    if (DEMO) return void location.assign('/');
    try {
      await api('POST', 'logout');
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  let content;
  if (page === 'settings') {
    content = (
      <>
        <h1>პარამეტრები</h1>
        <div className="options">
          {!DEMO && <Push />}
          {!DEMO && <Backup />}
          {cars.map((c) => (
            <div key={c.vin} className="card">
              <h2>{nameOf(c, cars)}</h2>
              <p className="dim">{hasVin(c.vin) ? `VIN: ${c.vin}` : 'ეს მანქანა VIN-ს არ გასცემს.'}</p>
              {!DEMO && (
                <Confirm label="ამ მანქანის მონაცემების წაშლა…" yes="წაშლა" act={async () => { await api('DELETE', `car?${query({ vin: c.vin })}`); await show(c.vin === vin ? undefined : vin); }}>
                  <p>საიტიდან წაიშლება ყველაფერი, რაც შენახულია: {nameOf(c, cars)}. აღდგენა ვერ მოხერხდება.</p>
                </Confirm>
              )}
            </div>
          ))}
          <div className="card">
            <h2>სხვა მანქანა</h2>
            <p>არაფრის დამატება არ არის საჭირო. ადაპტერი შეაერთეთ სხვა მანქანაში და გახსენით აპი: მანქანა აქ თავისით გამოჩნდება, მარკით, მოდელითა და წლით.</p>
            {!DEMO && <DemoLink />}
          </div>
        </div>
      </>
    );
  } else if (page === 'cars') {
    const now = (v: string) => v in lives || (phone?.state === 'connected' && (phone.vin ?? '') === v);
    // The app's made-up car was never connected.
    content = <Cars cars={cars.filter((c) => c.vin !== DEMO_VIN)} now={now} name={(c) => nameOf(c, cars)} open={(v) => { picked.current = true; location.hash = '#/'; void show(v); }} />;
  } else if (page === 'terminal') content = <Terminal phone={phone} sending={Object.keys(lives).length > 0} log={log} clearLog={clearLog} tell={tell} />;
  else if (page === 'bluetooth') content = <Bluetooth />;
  else if (!car || !data) {
    content = (
      <>
        <h1>ჩემი OBD</h1>
        <PhoneCard phone={phone} />
        <p className="card">მონაცემები ჯერ არ არის. აპში ჩაწერეთ ამ საიტის მისამართი და გასაღები. პირველი ატვირთვის შემდეგ მანქანა აქ გამოჩნდება.</p>
        <DemoLink />
      </>
    );
  } else if (page === 'trips' || page === 'trip') content = <Trips key={car.vin} vin={car.vin} trips={data.trips} id={page === 'trip' ? id : undefined} reload={reload} />;
  else if (page === 'map') content = <MapPage key={car.vin} vin={car.vin} data={data} />;
  else if (page === 'codes') content = <Codes key={car.vin} vin={car.vin} data={data} live={live} phone={phone} poke={poke} check={check} reload={reload} />;
  else content = <Home key={`${car.vin} ${demoOn}`} name={nameOf(car, cars)} vin={car.vin} data={data} live={live} phone={phone} />;

  return (
    <Shell page={page === 'trip' ? 'trips' : page === 'bluetooth' ? 'terminal' : page} title={car && nameOf(car, cars)} signOut={signOut}>
      {DEMO && (
        <div className="demo">
          <p>სატესტო მაგალითი: ყველა მონაცემი გამოგონილია და არსად ინახება. <a href="/">დახურვა</a></p>
          <button onClick={() => setDemoOn(!demoOn)}>{demoOn ? 'მანქანის გამორთვა' : 'მანქანის ჩართვა'}</button>
        </div>
      )}
      {problem}
      {cars.length > 1 && !['cars', 'settings', 'terminal', 'bluetooth'].includes(page) && (
        <div className="chips cars" role="group" aria-label="მანქანა">
          {cars.map((c) => (
            <button
              key={c.vin}
              aria-pressed={c.vin === vin}
              onClick={() => {
                picked.current = true;
                if (page === 'trip') location.hash = '#/trips';
                void show(c.vin);
              }}
            >
              {nameOf(c, cars)}{c.vin in lives && <span className="live">აგზავნის</span>}
            </button>
          ))}
        </div>
      )}
      {content}
    </Shell>
  );
}

function Login({ done }: { done: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const key = String(new FormData(e.currentTarget).get('key'));
    setBusy(true);
    try {
      await api('POST', 'login', { key });
      done();
    } catch (x) {
      setError((x as Error).message);
      setBusy(false);
    }
  };
  return (
    <Shell>
      <h1>ჩემი OBD</h1>
      <form className="card" onSubmit={submit}>
        <label htmlFor="key">გასაღები</label>
        <input id="key" name="key" type="password" autoComplete="current-password" required />
        <button className="primary" disabled={busy}>შესვლა</button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
      <DemoLink />
    </Shell>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
