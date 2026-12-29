import { StrictMode, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { vehicleName } from '../../src/vehicle';
import { api, DEMO, query, SignedOut } from './api';
import { Codes } from './Codes';
import { Home } from './Home';
import { useLive } from './live';
import { MapPage } from './MapPage';
import { Confirm } from './parts';
import { Shell } from './Shell';
import './style.css';
import { Trips } from './Trips';
import type { Car, CarData } from './types';

type Listed = { vin: string; car: Car | null };
type State = { cars: Listed[]; vin?: string; data?: CarData };

const DemoLink = () => <a className="button" href="/?demo">სატესტო მაგალითის ნახვა</a>;
const nameOf = (c: Listed) => (c.car ? vehicleName(c.car) : 'ჩემი მანქანა');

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
  const { live, poke, demoOn, setDemoOn } = useLive(state?.vin);

  const load = useCallback(async (wanted?: string) => {
    try {
      const cars = await api<Listed[]>('GET', 'cars');
      const vin = (cars.find((c) => c.vin === wanted) ?? cars[0])?.vin;
      const data = vin === undefined ? undefined : await api<CarData>('GET', `car?${query({ vin })}`);
      setState({ cars, vin, data });
      setSignedOut(false);
      setError('');
    } catch (e) {
      if (e instanceof SignedOut) {
        setSignedOut(true);
        setState(undefined);
      } else setError((e as Error).message);
    }
  }, []);
  const vin = state?.vin;
  const reload = useCallback(() => load(vin), [load, vin]);

  useEffect(() => void load(), [load]);
  // The drive that has just ended is uploaded about then.
  const wasLive = useRef(false);
  useEffect(() => {
    if (wasLive.current && !live) void reload();
    wasLive.current = !!live;
  }, [live, reload]);
  // A drive may have been uploaded while the page was in the background.
  useEffect(() => {
    const back = () => document.visibilityState === 'visible' && !signedOut && reload();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [reload, signedOut]);

  if (signedOut) return <Login done={() => load()} />;
  const problem = error && (
    <>
      <p className="error" role="alert">{error}</p>
      <button onClick={reload}>თავიდან ცდა</button>
    </>
  );
  if (!state) return <Shell>{problem || <p className="dim">იტვირთება…</p>}</Shell>;

  const { cars, data } = state;
  const car = cars.find((c) => c.vin === vin);
  const signOut = async () => {
    if (DEMO) return void location.assign('/');
    try {
      await api('POST', 'logout');
      await load();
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
          {DEMO ? <p className="card">სატესტო მაგალითში შესაცვლელი არაფერია.</p> : <DemoLink />}
          {car && !DEMO && (
            <Confirm label="ამ მანქანის მონაცემების წაშლა…" yes="წაშლა" act={async () => { await api('DELETE', `car?${query({ vin: car.vin })}`); await load(); }}>
              <p>საიტიდან წაიშლება ყველაფერი, რაც შენახულია: {nameOf(car)}. აღდგენა ვერ მოხერხდება.</p>
            </Confirm>
          )}
        </div>
      </>
    );
  } else if (!car || !data) {
    content = (
      <>
        <h1>ჩემი OBD</h1>
        <p className="card">მონაცემები ჯერ არ არის. აპში ჩაწერეთ ამ საიტის მისამართი და გასაღები. პირველი ატვირთვის შემდეგ მანქანა აქ გამოჩნდება.</p>
        <DemoLink />
      </>
    );
  } else if (page === 'trips' || page === 'trip') content = <Trips key={car.vin} vin={car.vin} trips={data.trips} id={page === 'trip' ? id : undefined} reload={reload} />;
  else if (page === 'map') content = <MapPage vin={car.vin} data={data} />;
  else if (page === 'codes') content = <Codes vin={car.vin} data={data} live={live} poke={poke} reload={reload} />;
  else content = <Home key={String(demoOn)} name={nameOf(car)} vin={car.vin} data={data} live={live} />;

  return (
    <Shell page={page === 'trip' ? 'trips' : page} title={car && nameOf(car)} signOut={signOut}>
      {DEMO && (
        <div className="demo">
          <p>სატესტო მაგალითი: ყველა მონაცემი გამოგონილია და არსად ინახება. <a href="/">დახურვა</a></p>
          <button onClick={() => setDemoOn(!demoOn)}>{demoOn ? 'მანქანის გამორთვა' : 'მანქანის ჩართვა'}</button>
        </div>
      )}
      {problem}
      {cars.length > 1 && page !== 'trip' && (
        <div className="chips" role="group" aria-label="მანქანა">
          {cars.map((c) => <button key={c.vin} aria-pressed={c.vin === vin} onClick={() => load(c.vin)}>{nameOf(c)}</button>)}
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
