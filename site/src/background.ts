import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import type L from 'leaflet';
import { setWorkerUrl, type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

setWorkerUrl(workerUrl);

const link = (href: string, text: string) => `<a href="${href}">${text}</a>`;
const customAttribution = `${link('https://openfreemap.org/', 'OpenFreeMap')} ${link('https://www.openmaptiles.org/', '© OpenMapTiles')} ${link('https://www.openstreetmap.org/copyright', '© OpenStreetMap')}`;

async function loadStyle(): Promise<StyleSpecification> {
  const r = await fetch('https://tiles.openfreemap.org/styles/liberty');
  if (!r.ok) throw new Error(`Map style: ${r.status}`);
  const style: StyleSpecification = await r.json();
  // Names come in Latin and Georgian letters together. One of them is enough, and takes half the room.
  for (const l of style.layers) {
    if (l.type === 'symbol' && l.layout && JSON.stringify(l.layout['text-field'] ?? '').includes('name')) {
      l.layout['text-field'] = ['coalesce', ['get', 'name:ka'], ['get', 'name']];
    }
  }
  return style;
}
let style: Promise<StyleSpecification> | undefined;

/** Streets from OpenFreeMap, drawn under everything else on the map. */
export async function addBackground(m: L.Map, gone: () => boolean) {
  style ??= loadStyle();
  try {
    const s = await style;
    if (!gone()) maplibreGL({ style: s, attributionControl: { customAttribution } }).addTo(m);
  } catch (e) {
    style = undefined;
    throw e;
  }
}
