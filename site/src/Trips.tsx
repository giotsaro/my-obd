import { useEffect, useRef, useState } from 'react';
import { api, query } from './api';
import { clock, duration, kmh, stopSeconds, tripSeconds, when } from './format';
import { TripMap, type Located } from './Map';
import { Confirm, Totals } from './parts';
import type { Point, Trip } from './types';

const PAGE = 30;

/** Room for the list and a trip side by side. The same width is in style.css. */
const wideQuery = matchMedia('(min-width: 1100px)');
function useWide() {
  const [wide, setWide] = useState(wideQuery.matches);
  useEffect(() => {
    const change = () => setWide(wideQuery.matches);
    wideQuery.addEventListener('change', change);
    return () => wideQuery.removeEventListener('change', change);
  }, []);
  return wide;
}

/** On a wide screen the list stays on the left of the chosen trip, on a phone they are two pages. */
export function Trips({ vin, trips, id, reload }: { vin: string; trips: Trip[]; id?: string; reload: () => Promise<void> }) {
  const wide = useWide();
  const chosen = id ?? (wide ? trips[0]?.id : undefined);
  const page = chosen !== undefined && <TripPage key={chosen} vin={vin} trip={trips.find((t) => t.id === chosen)} reload={reload} back={!wide} />;
  if (!wide) return page || <TripList trips={trips} />;
  if (!trips.length) return <TripList trips={trips} />;
  return (
    <div className="split">
      <TripList trips={trips} chosen={chosen} />
      <div className="split-page">{page}</div>
    </div>
  );
}

function TripList({ trips, chosen }: { trips: Trip[]; chosen?: string }) {
  const at = trips.findIndex((t) => t.id === chosen);
  const [more, setMore] = useState(PAGE);
  const shown = Math.max(more, at + 1);
  const box = useRef<HTMLDivElement>(null);
  // A trip opened from the map may be far down the list.
  useEffect(() => {
    const list = box.current!;
    const row = list.querySelector<HTMLElement>('[aria-current]');
    if (!row) return;
    const [l, r] = [list.getBoundingClientRect(), row.getBoundingClientRect()];
    if (r.top < l.top || r.bottom > l.bottom) list.scrollTop += r.top - l.top - (l.height - r.height) / 2;
  }, [chosen]);
  return (
    <div className="trip-list" ref={box}>
      <h1>მგზავრობები</h1>
      {!trips.length && <p className="card">მგზავრობა ჯერ არ არის. ის აპიდან აიტვირთება, როცა ტელეფონს ინტერნეტი ექნება.</p>}
      {trips.slice(0, shown).map((t) => (
        <a key={t.id} className="card trip" href={`#/trip/${t.id}`} aria-current={t.id === chosen || undefined}>
          <span className="dim">{when(t.id)} – {clock(t.end)}</span>
          <strong>{t.km.toFixed(1)} კმ · {duration(tripSeconds(t))}</strong>
          <span>
            საშუალო {kmh(t.km, tripSeconds(t)).toFixed(0)} კმ/სთ
            {t.litres !== undefined && ` · ${t.litres.toFixed(1)} ლ`}
            {t.stops.length > 0 && ` · გაჩერება: ${t.stops.length}`}
          </span>
        </a>
      ))}
      {trips.length > shown && <button onClick={() => setMore(shown + PAGE)}>მეტის ჩვენება</button>}
    </div>
  );
}

function TripPage({ vin, trip, reload, back: withBack }: { vin: string; trip?: Trip; reload: () => Promise<void>; back: boolean }) {
  const [path, setPath] = useState<Point[]>();
  const [error, setError] = useState('');
  const key = trip && query({ vin, id: trip.id });
  useEffect(() => {
    if (key) api<Point[]>('GET', `path?${key}`).then(setPath, (e: Error) => setError(e.message || 'მარშრუტი ვერ ჩაიტვირთა.'));
  }, [key]);
  const back = withBack && <a className="button" href="#/trips">ყველა მგზავრობა</a>;
  if (!trip) return <><h1>მგზავრობა ვერ მოიძებნა</h1>{back}</>;

  const stops = trip.stops.filter((s): s is Located => s.lat !== undefined && s.lon !== undefined);
  return (
    <>
      <div>
        <h1>{trip.km.toFixed(1)} კმ</h1>
        <p className="dim">{when(trip.id)} – {clock(trip.end)}</p>
      </div>
      {error ? <p className="error" role="alert">{error}</p>
        : !path ? <p className="map card dim">მარშრუტი იტვირთება…</p>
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
