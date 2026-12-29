import { useState } from 'react';
import { Chart } from './Chart';
import { codesOf } from './Codes';
import { when } from './format';
import { ParkedMap } from './Map';
import { Readings, Totals, Warnings } from './parts';
import type { CarData, Live } from './types';

const PERIODS: [days: number, label: string][] = [[7, '7 დღე'], [30, '30 დღე'], [0, 'სულ']];
const ENGINE = { off: 'ძრავი გამორთულია', running: 'ძრავი მუშაობს', unknown: '' };

export function Home({ name, vin, data, live }: { name: string; vin: string; data: CarData; live?: Live }) {
  const [days, setDays] = useState(30);
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1);
  const trips = days ? data.trips.filter((t) => new Date(t.id) >= from) : data.trips;
  const { parked } = data;
  const scan = data.scans[0];
  const reading = live ?? data.reading;
  return (
    <>
      <div>
        <h1>{name}</h1>
        {vin && <p className="dim">VIN: {vin}</p>}
      </div>
      {reading && <Warnings reading={reading} />}
      {scan && (codesOf(scan).length > 0
        ? <a className="button danger" href="#/codes">შეცდომის კოდები: {codesOf(scan).length}</a>
        : <p className="card ok">კოდები არ მოიძებნა · {when(scan.at)}</p>)}
      {live && (
        <>
          <h2 className="live">ცოცხლად{ENGINE[live.engine] && ` · ${ENGINE[live.engine]}`}</h2>
          <Readings reading={live} />
        </>
      )}
      {data.trips.length > 0 && (
        <>
          <div className="chips" role="group" aria-label="პერიოდი">
            {PERIODS.map(([d, label]) => <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>{label}</button>)}
          </div>
          {trips.length ? <><Totals trips={trips} /><Chart trips={trips} days={days} /></> : <p className="card dim">ამ დროში მგზავრობა არ ჩაწერილა.</p>}
        </>
      )}
      {parked && (
        <div className="card">
          <h2>სად დგას მანქანა</h2>
          <p className="dim">{when(parked.at)}</p>
          <ParkedMap place={parked} />
          <a className="button" href={`https://maps.apple.com/?daddr=${parked.lat},${parked.lon}`} target="_blank" rel="noreferrer">გზის ჩვენება</a>
        </div>
      )}
      {!live && data.reading && (
        <>
          <div>
            <h2>ბოლო მაჩვენებლები</h2>
            <p className="dim">{when(data.reading.at)}</p>
          </div>
          <Readings reading={data.reading} />
        </>
      )}
    </>
  );
}
