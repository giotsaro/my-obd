import L from 'leaflet';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, query } from './api';
import { clock, duration, sum, when } from './format';
import { newMap, route, routeEdge } from './Map';
import { inPeriod, Period, startOf } from './period';
import { parkPlaces, stopPlaces, type Place } from './places';
import type { CarData, LatLon, Trip } from './types';

const LAYERS = { ways: 'გადაადგილება', stops: 'გაჩერებები', parks: 'სად იდგა', car: 'მანქანა ახლა' };
type Layer = keyof typeof LAYERS;

/** Text only, never HTML. */
function note(lines: string[], link?: string): HTMLElement {
  const box = document.createElement('div');
  for (const l of lines) box.append(Object.assign(document.createElement('p'), { textContent: l }));
  if (link) box.append(Object.assign(document.createElement('a'), { textContent: 'მგზავრობის ნახვა', href: link }));
  return box;
}
const tripNote = (t: Trip) => note([`${when(t.id)} – ${clock(t.end)}`, `${t.km.toFixed(1)} კმ`], `#/trip/${t.id}`);
const placeNote = (name: string, p: Place) => note([name, p.times > 1 ? `${p.times}-ჯერ, სულ ${duration(p.seconds)}` : duration(p.seconds)]);

export function MapPage({ vin, data }: { vin: string; data: CarData }) {
  const [days, setDays] = useState(7);
  const [hidden, setHidden] = useState<Layer[]>([]);
  const [paths, setPaths] = useState<Record<string, LatLon[]>>();
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map>(undefined);
  const trips = useMemo(() => inPeriod(data.trips, days), [data.trips, days]);

  useEffect(() => {
    let current = true;
    setError('');
    api<Record<string, LatLon[]>>('GET', `paths?${query({ vin, from: startOf(days).toISOString() })}`).then(
      (p) => current && setPaths(p),
      (e: Error) => current && setError(e.message || 'მარშრუტები ვერ ჩაიტვირთა.'),
    );
    return () => {
      current = false;
    };
  }, [vin, days, data.trips]);

  useEffect(() => {
    const m = newMap(box.current!);
    m.setView([41.7151, 44.8271], 11);
    map.current = m;
    const o = new ResizeObserver(() => m.invalidateSize());
    o.observe(box.current!);
    return () => {
      o.disconnect();
      m.remove();
    };
  }, []);

  const layers = useMemo(() => {
    if (!paths) return undefined;
    const ways = L.featureGroup();
    const edges = L.featureGroup();
    for (const t of trips) {
      const line = paths[t.id];
      if (!line?.length) continue;
      routeEdge(line).addTo(edges);
      route(line).bindPopup(tripNote(t)).addTo(ways);
    }
    const spots = (places: Place[], name: string, fillColor: string) => {
      const group = L.featureGroup();
      for (const p of places) L.circleMarker(p.at, { radius: Math.min(14, 6 + p.times), color: '#fff', weight: 2, fillColor, fillOpacity: 1 }).bindPopup(placeNote(name, p)).addTo(group);
      return group;
    };
    const car = L.featureGroup();
    if (data.parked) {
      const icon = L.divIcon({ className: 'car-pin', html: '<svg viewBox="0 0 24 24"><path d="M5 11l1.5-4.5A2 2 0 0 1 8.4 5h7.2a2 2 0 0 1 1.9 1.5L19 11v7h-2.5v-2h-9v2H5z"/></svg>', iconSize: [36, 36] });
      L.marker([data.parked.lat, data.parked.lon], { icon, alt: 'მანქანა', zIndexOffset: 1000 }).bindPopup(note(['მანქანა აქ დგას', when(data.parked.at)])).addTo(car);
    }
    return { ways, edges, parks: spots(parkPlaces(data.trips, new Set(trips.map((t) => t.id)), paths), 'მანქანა იდგა', '#7A4FC9'), stops: spots(stopPlaces(trips), 'გაჩერება გზაში', '#E09600'), car };
  }, [paths, trips, data]);

  // The view moves only when there is something else to see, not when a layer is switched.
  useEffect(() => {
    if (!layers) return;
    const all = L.latLngBounds([]);
    for (const l of [layers.ways, layers.stops, layers.car]) if (l.getLayers().length) all.extend(l.getBounds());
    if (all.isValid()) map.current!.fitBounds(all.pad(0.08), { maxZoom: 16 });
  }, [layers]);
  useEffect(() => {
    if (!layers) return;
    const shown = (Object.keys(LAYERS) as Layer[]).filter((k) => !hidden.includes(k)).map((k): L.FeatureGroup => layers[k]);
    if (shown.includes(layers.ways)) shown.push(layers.edges);
    for (const l of shown) l.addTo(map.current!);
    // Lines are drawn last and must not cover the dots.
    layers.ways.bringToBack();
    layers.edges.bringToBack();
    return () => shown.forEach((l) => l.remove());
  }, [layers, hidden]);

  const drawn = paths ? trips.filter((t) => paths[t.id]?.length).length : 0;
  return (
    <>
      <h1>რუკა</h1>
      <Period today days={days} set={setDays} />
      {error && <p className="error" role="alert">{error}</p>}
      <div className="map-frame">
        <div className="map full" ref={box} />
        <div className="legend" role="group" aria-label="რა ჩანს რუკაზე">
          {(Object.keys(LAYERS) as Layer[]).map((k) => (
            <label key={k}>
              <input type="checkbox" checked={!hidden.includes(k)} onChange={() => setHidden(hidden.includes(k) ? hidden.filter((x) => x !== k) : [...hidden, k])} />
              <i className={`mark ${k}`} /> {LAYERS[k]}
            </label>
          ))}
        </div>
      </div>
      <p className="dim" role="status">
        {!paths ? !error && 'მარშრუტები იტვირთება…' : trips.length === 0 ? 'ამ დროში მგზავრობა არ ჩაწერილა.' : (
          <>
            მგზავრობა: {trips.length} · {sum(trips, (t) => t.km).toFixed(0)} კმ · გაჩერება: {sum(trips, (t) => t.stops.length)}
            {drawn < trips.length && ` · მარშრუტით: ${drawn}`}
          </>
        )}
      </p>
    </>
  );
}
