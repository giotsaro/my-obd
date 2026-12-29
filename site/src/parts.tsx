import { useState, type ReactNode } from 'react';
import { FUEL_LEVEL_PID, PIDS } from '../../src/obd/pids';
import { warnings } from '../../src/warnings';
import { duration, kmh, stopSeconds, sum, tripSeconds } from './format';
import type { Reading, Trip } from './types';

export function Tile({ label, value, unit }: { label: string; value: ReactNode; unit?: string }) {
  return (
    <div className="tile">
      <p className="dim">{label}</p>
      <p className="value">
        {value} {unit && <small>{unit}</small>}
      </p>
    </div>
  );
}

export function Readings({ reading: r }: { reading: Reading }) {
  return (
    <div className="grid">
      {r.voltage !== undefined && <Tile label="აკუმულატორი" value={r.voltage.toFixed(1)} unit="V" />}
      {PIDS.filter((p) => r.values[p.pid] !== undefined).map((p) => (
        <Tile key={p.pid} label={p.label} value={r.values[p.pid].toFixed(p.digits)} unit={p.unit} />
      ))}
      {r.fuel && <Tile label={`საწვავის ხარჯი${r.fuel.estimated ? ' (დაახლ.)' : ''}`} value={r.fuel.litres.toFixed(1)} unit={r.fuel.per === 'hour' ? 'ლ/სთ' : 'ლ/100 კმ'} />}
    </div>
  );
}

export function Warnings({ reading }: { reading: Reading }) {
  return warnings(reading.voltage, reading.values[FUEL_LEVEL_PID]).map((w) => (
    <p key={w} className="warning">
      {w}
    </p>
  ));
}

/** What the trips add up to. Fuel counts only the trips whose fuel is known. */
export function Totals({ trips }: { trips: Trip[] }) {
  const fuelled = trips.filter((t) => t.litres !== undefined && t.km > 0);
  const timed = trips.filter((t) => t.movingSeconds !== undefined);
  const stops = trips.flatMap((t) => t.stops);
  const km = sum(trips, (t) => t.km);
  const seconds = sum(trips, tripSeconds);
  const litres = sum(fuelled, (t) => t.litres!);
  const about = fuelled.some((t) => t.estimated) ? ' (დაახლ.)' : '';
  return (
    <div className="grid">
      {trips.length > 1 && <Tile label="მგზავრობა" value={trips.length} />}
      <Tile label="მანძილი" value={km.toFixed(km < 100 ? 1 : 0)} unit="კმ" />
      <Tile label="დრო" value={duration(seconds)} />
      <Tile label="საშუალო სიჩქარე" value={kmh(km, seconds).toFixed(0)} unit="კმ/სთ" />
      {timed.length > 0 && (
        <Tile label="საშუალო მოძრაობისას" value={kmh(sum(timed, (t) => t.km), sum(timed, (t) => t.movingSeconds!)).toFixed(0)} unit="კმ/სთ" />
      )}
      <Tile label="მაქსიმალური სიჩქარე" value={Math.max(...trips.map((t) => t.maxSpeed)).toFixed(0)} unit="კმ/სთ" />
      {fuelled.length > 0 && <Tile label={`საწვავი${about}`} value={litres.toFixed(1)} unit="ლ" />}
      {fuelled.length > 0 && <Tile label={`ხარჯი${about}`} value={((litres / sum(fuelled, (t) => t.km)) * 100).toFixed(1)} unit="ლ/100 კმ" />}
      <Tile label="გაჩერება" value={stops.length} />
      {stops.length > 0 && <Tile label="გაჩერებული" value={duration(sum(stops, stopSeconds))} />}
    </div>
  );
}

/** Asks once more before doing something that cannot be undone. */
export function Confirm({ label, yes, act, children }: { label: string; yes: string; act: () => Promise<unknown>; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!open) return <button onClick={() => setOpen(true)}>{label}</button>;
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      await act();
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <div className="ask">
      {children}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="danger" disabled={busy} onClick={go}>{yes}</button>
      <button disabled={busy} onClick={() => setOpen(false)}>გაუქმება</button>
    </div>
  );
}
