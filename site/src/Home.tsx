import { useState } from 'react';
import { Chart } from './Chart';
import { codesOf } from './Codes';
import { clock, duration, hasVin, tripSeconds, when } from './format';
import { ParkedMap } from './Map';
import { inPeriod, Period } from './period';
import { Readings, Totals, Warnings } from './parts';
import { OilWarning, PhoneCard, Service, Underway } from './PhoneCard';
import type { Phone } from './phone';
import type { CarData, Live, Reading, Trip } from './types';

const ENGINE = { off: 'ძრავი გამორთულია', running: 'ძრავი მუშაობს', unknown: '' };

const TripLink = ({ trip, day }: { trip: Trip; day?: boolean }) => (
  <a className="button row" href={`#/trip/${trip.id}`}>
    <span className="dim">{day ? when(trip.id) : clock(trip.id)} – {clock(trip.end)}</span>
    <span>{trip.km.toFixed(1)} კმ · {duration(tripSeconds(trip))}</span>
  </a>
);

function Today({ trips, last }: { trips: Trip[]; last?: Trip }) {
  return (
    <div className="card">
      <h2>დღევანდელი მგზავრობები</h2>
      {trips.map((t) => <TripLink key={t.id} trip={t} />)}
      {!trips.length && <p>დღეს მგზავრობა ჯერ არ ჩაწერილა.</p>}
      {!trips.length && last && <><p className="dim">ბოლო მგზავრობა:</p><TripLink trip={last} day /></>}
    </div>
  );
}

export function Home({ name, vin, data, live, phone }: { name: string; vin: string; data: CarData; live?: Live; phone?: Phone }) {
  // Until something is chosen: live while the car is sending, otherwise today.
  const [chosen, choose] = useState<number | 'live'>();
  const watching = !!live && (chosen ?? 'live') === 'live';
  const days = typeof chosen === 'number' ? chosen : 1;
  const trips = inPeriod(data.trips, days);
  const { parked } = data;
  const scan = data.scans[0];
  const reading = live ?? data.reading;
  /** The app shows this very car. */
  const own = phone && (phone.vin ?? '') === vin ? phone : undefined;
  const service: Pick<Reading, 'mileage' | 'oil'> = own && (own.mileage || own.oil) ? own : (data.reading ?? {});
  return (
    <>
      <div className="top">
        <div>
          <h1>{name}</h1>
          <p className="dim">{hasVin(vin) ? `VIN: ${vin}` : 'ეს მანქანა VIN-ს არ გასცემს.'}</p>
        </div>
        {scan && (codesOf(scan).length > 0
          ? <a className="button danger" href="#/codes">შეცდომის კოდები: {codesOf(scan).length}</a>
          : <p className="card ok">კოდები არ მოიძებნა · {when(scan.at)}</p>)}
      </div>
      <PhoneCard phone={phone} sending={!!live} />
      {reading && <Warnings reading={reading} />}
      <OilWarning oil={service.oil} />
      {(live || data.trips.length > 0) && (
        <Period days={watching ? undefined : days} set={choose}>
          {live && <button className="live" aria-pressed={watching} onClick={() => choose('live')}>ცოცხლად</button>}
        </Period>
      )}
      {watching && (
        <div className="now">
          {ENGINE[live.engine] && <p className="dim">{ENGINE[live.engine]}</p>}
          <Readings reading={live} />
          {own?.trip && <Underway trip={own.trip} />}
          {trips.length > 0 && <h2>დღეს</h2>}
        </div>
      )}
      {trips.length > 0 && <Totals trips={trips} />}
      <div className="pair">
        {days === 1 ? data.trips.length > 0 && <Today trips={trips} last={data.trips[0]} />
          : trips.length > 0 ? <Chart trips={trips} days={days} />
          : <p className="card dim">ამ დროში მგზავრობა არ ჩაწერილა.</p>}
        <Service {...service} />
        {parked && live?.engine !== 'running' && (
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
