import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
import { clock } from './format';
import type { Parked, Point, Stop } from './types';

export function newMap(box: HTMLElement): L.Map {
  const m = L.map(box, { minZoom: 1, maxZoom: 19 });
  m.attributionControl.setPrefix(false);
  let gone = false;
  m.on('unload', () => (gone = true));
  // Fetched only when a map is opened: it is larger than the rest of the site. Routes show even if it fails.
  import('./background').then((b) => gone || b.addBackground(m)).catch((e) => console.warn('Map background', e));
  return m;
}

/** A route and the edge that lifts it off the streets. The colours come from style.css, by theme. */
export const routeEdge = (line: [number, number][]) => L.polyline(line, { className: 'route-edge', weight: 8, interactive: false });
export const route = (line: [number, number][]) => L.polyline(line, { className: 'route', weight: 4.5 });

function useMap(draw: (m: L.Map) => void, deps: unknown[]) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const m = newMap(box.current!);
    draw(m);
    return () => void m.remove();
  }, deps);
  return box;
}

const dot = (at: [number, number], fillColor: string, label: string, radius = 8) =>
  L.circleMarker(at, { radius, color: '#fff', weight: 2, fillColor, fillOpacity: 1 }).bindTooltip(label);

export function ParkedMap({ place }: { place: Parked }) {
  const box = useMap(
    (m) => {
      m.setView([place.lat, place.lon], 16);
      dot([place.lat, place.lon], '#1F6FD0', 'მანქანა').addTo(m);
    },
    [place],
  );
  return <div className="map small" ref={box} />;
}

export type Located = Stop & { lat: number; lon: number };

export function TripMap({ path, stops, start, end }: { path: Point[]; stops: Located[]; start: string; end: string }) {
  const box = useMap(
    (m) => {
      const line = path.map((p): [number, number] => [p[1], p[2]]);
      m.fitBounds(L.latLngBounds([...line, ...stops.map((s): [number, number] => [s.lat, s.lon])]).pad(0.1), { maxZoom: 16 });
      if (line.length) {
        routeEdge(line).addTo(m);
        route(line).addTo(m);
        dot(line[0], '#1E8E5A', `დასაწყისი, ${clock(start)}`).addTo(m);
        dot(line[line.length - 1], '#D43D32', `დასასრული, ${clock(end)}`).addTo(m);
      }
      for (const s of stops) dot([s.lat, s.lon], '#E09600', `გაჩერება, ${clock(s.at)} – ${clock(s.until)}`, 7).addTo(m);
    },
    [path],
  );
  return <div className="map" ref={box} />;
}
