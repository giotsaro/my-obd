import { StrictMode, useCallback, useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { vehicleName } from '../../src/vehicle';
import { api, DEMO, query, SignedOut } from './api';
import { Codes } from './Codes';
import { Home } from './Home';
import { useLive } from './live';
import { Confirm } from './parts';
import './style.css';
import { TripPage, Trips } from './Trips';
import type { Car, CarData } from './types';

type Listed = { vin: string; car: Car | null };
type State = { cars: Listed[]; vin?: string; data?: CarData };

const TABS = [['', 'მთავარი'], ['trips', 'მგზავრობები'], ['codes', 'კოდები'], ['settings', 'პარამეტრები']];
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
  const { live, poke } = useLive(state?.vin);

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
  if (!state) return <main>{problem || <p className="dim">იტვირთება…</p>}</main>;

  const { cars, data } = state;
  const car = cars.find((c) => c.vin === vin);
  const signOut = async () => {
    await api('POST', 'logout');
    await load();
  };
  let content;
  if (page === 'settings') {
    content = (
      <>
        <h1>პარამეტრები</h1>
        {!DEMO && <DemoLink />}
        {!DEMO && <button onClick={() => signOut().catch((e: Error) => setError(e.message))}>გასვლა</button>}
        {car && !DEMO && (
          <Confirm label="ამ მანქანის მონაცემების წაშლა…" yes="წაშლა" act={async () => { await api('DELETE', `car?${query({ vin: car.vin })}`); await load(); }}>
            <p>საიტიდან წაიშლება ყველაფერი, რაც შენახულია: {nameOf(car)}. აღდგენა ვერ მოხერხდება.</p>
          </Confirm>
        )}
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
  } else if (page === 'trips') content = <Trips trips={data.trips} />;
  else if (page === 'trip') content = <TripPage key={id} vin={car.vin} trip={data.trips.find((t) => t.id === id)} reload={reload} />;
  else if (page === 'codes') content = <Codes vin={car.vin} data={data} live={live} poke={poke} reload={reload} />;
  else content = <Home name={nameOf(car)} vin={car.vin} data={data} live={live} />;

  return (
    <>
      <main>
        {DEMO && <p className="demo">სატესტო მაგალითი: ყველა მონაცემი გამოგონილია და არსად ინახება. <a href="/">დახურვა</a></p>}
        {problem}
        {cars.length > 1 && page !== 'trip' && (
          <div className="chips" role="group" aria-label="მანქანა">
            {cars.map((c) => <button key={c.vin} aria-pressed={c.vin === vin} onClick={() => load(c.vin)}>{nameOf(c)}</button>)}
          </div>
        )}
        {content}
      </main>
      <nav>
        {TABS.map(([to, label]) => <a key={to} href={`#/${to}`} aria-current={to === (page === 'trip' ? 'trips' : page) ? 'page' : undefined}>{label}</a>)}
      </nav>
    </>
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
    <main>
      <h1>ჩემი OBD</h1>
      <form className="card" onSubmit={submit}>
        <label htmlFor="key">გასაღები</label>
        <input id="key" name="key" type="password" autoComplete="current-password" required />
        <button className="primary" disabled={busy}>შესვლა</button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
      <DemoLink />
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
