import { useState } from 'react';
import { Chart } from './Chart';
import { codesOf } from './Codes';
import { when } from './format';
import { ParkedMap } from './Map';
import { inPeriod, Period } from './period';
import { Readings, Totals, Warnings } from './parts';
import type { CarData, Live } from './types';

const ENGINE = { off: 'ძრავი გამორთულია', running: 'ძრავი მუშაობს', unknown: '' };

export function Home({ name, vin, data, live }: { name: string; vin: string; data: CarData; live?: Live }) {
  const [days, setDays] = useState(30);
  const trips = inPeriod(data.trips, days);
  const { parked } = data;
  const scan = data.scans[0];
  const reading = live ?? data.reading;
  return (
    <>
      <div className="top">
        <div>
          <h1>{name}</h1>
          {vin && <p className="dim">VIN: {vin}</p>}
        </div>
        {scan && (codesOf(scan).length > 0
          ? <a className="button danger" href="#/codes">შეცდომის კოდები: {codesOf(scan).length}</a>
          : <p className="card ok">კოდები არ მოიძებნა · {when(scan.at)}</p>)}
      </div>
      {reading && <Warnings reading={reading} />}
      {live && (
        <>
          <h2 className="live">ცოცხლად{ENGINE[live.engine] && ` · ${ENGINE[live.engine]}`}</h2>
          <Readings reading={live} />
        </>
      )}
      {data.trips.length > 0 && (
        <>
          <Period days={days} set={setDays} />
          {trips.length ? <Totals trips={trips} /> : <p className="card dim">ამ დროში მგზავრობა არ ჩაწერილა.</p>}
        </>
      )}
      <div className="pair">
        {trips.length > 0 && <Chart trips={trips} days={days} />}
        {parked && (
          <div className="card">
            <h2>სად დგას მანქანა</h2>
            <p className="dim">{when(parked.at)}</p>
            <ParkedMap place={parked} />
            <a className="button" href={`https://maps.apple.com/?daddr=${parked.lat},${parked.lon}`} target="_blank" rel="noreferrer">გზის ჩვენება</a>
          </div>
        )}
      </div>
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
