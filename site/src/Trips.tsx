import { useEffect, useState } from 'react';
import { api, query } from './api';
import { clock, duration, kmh, stopSeconds, tripSeconds, when } from './format';
import { TripMap, type Located } from './Map';
import { Confirm, Totals } from './parts';
import type { Point, Trip } from './types';

const PAGE = 30;

export function Trips({ trips }: { trips: Trip[] }) {
  const [shown, setShown] = useState(PAGE);
  return (
    <>
      <h1>მგზავრობები</h1>
      {!trips.length && <p className="card">მგზავრობა ჯერ არ არის. ის აპიდან აიტვირთება, როცა ტელეფონს ინტერნეტი ექნება.</p>}
      {trips.slice(0, shown).map((t) => (
        <a key={t.id} className="card trip" href={`#/trip/${t.id}`}>
          <span className="dim">{when(t.id)} – {clock(t.end)}</span>
          <strong>{t.km.toFixed(1)} კმ · {duration(tripSeconds(t))}</strong>
          <span>
            საშუალო {kmh(t.km, tripSeconds(t)).toFixed(0)} კმ/სთ
            {t.litres !== undefined && ` · ${t.litres.toFixed(1)} ლ`}
            {t.stops.length > 0 && ` · გაჩერება: ${t.stops.length}`}
          </span>
        </a>
      ))}
      {trips.length > shown && <button onClick={() => setShown(shown + PAGE)}>მეტის ჩვენება</button>}
    </>
  );
}

export function TripPage({ vin, trip, reload }: { vin: string; trip?: Trip; reload: () => Promise<void> }) {
  const [path, setPath] = useState<Point[]>();
  const [error, setError] = useState('');
  const key = trip && query({ vin, id: trip.id });
  useEffect(() => {
    if (key) api<Point[]>('GET', `path?${key}`).then(setPath, (e: Error) => setError(e.message || 'მარშრუტი ვერ ჩაიტვირთა.'));
  }, [key]);
  const back = <a className="button" href="#/trips">ყველა მგზავრობა</a>;
  if (!trip) return <><h1>მგზავრობა ვერ მოიძებნა</h1>{back}</>;

  const stops = trip.stops.filter((s): s is Located => s.lat !== undefined && s.lon !== undefined);
  return (
    <>
      <div>
        <h1>{trip.km.toFixed(1)} კმ</h1>
        <p className="dim">{when(trip.id)} – {clock(trip.end)}</p>
      </div>
      {error ? <p className="error" role="alert">{error}</p>
        : !path ? <p className="card dim">მარშრუტი იტვირთება…</p>
        : path.length + stops.length > 0 ? <TripMap path={path} stops={stops} start={trip.id} end={trip.end} />
        : <p className="card dim">ამ მგზავრობას მარშრუტი არ აქვს: აპში მდებარეობა გამორთული იყო.</p>}
      <Totals trips={[trip]} />
      {trip.gaps && <p className="dim">გზის ნაწილი არ ჩაიწერა, ამიტომ ნამდვილი მანძილი მეტია.</p>}
      <div className="card">
        <h2>გაჩერებები</h2>
        {!trip.stops.length && <p className="dim">2 წუთზე ხანგრძლივი გაჩერება არ იყო.</p>}
        {trip.stops.map((s) => <p key={s.at}>{clock(s.at)} – {clock(s.until)}, <span className="dim">{duration(stopSeconds(s))}</span></p>)}
      </div>
      {back}
      <Confirm
        label="მგზავრობის წაშლა…"
        yes="წაშლა"
        act={async () => {
          await api('DELETE', `trip?${key}`);
          await reload();
          location.hash = '#/trips';
        }}
      >
        <p>წაიშლება მხოლოდ საიტიდან. აღდგენა ვერ მოხერხდება.</p>
      </Confirm>
    </>
  );
}
