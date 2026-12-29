import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import type L from 'leaflet';
import { setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { mapStyle } from './mapStyle';
import { currentTheme } from './theme';

setWorkerUrl(workerUrl);

const link = (href: string, text: string) => `<a href="${href}">${text}</a>`;
const customAttribution = `${link('https://openfreemap.org/', 'OpenFreeMap')} ${link('https://www.openmaptiles.org/', '© OpenMapTiles')} ${link('https://www.openstreetmap.org/copyright', '© OpenStreetMap')}`;

/** Streets from OpenFreeMap, drawn under everything else on the map. They follow the theme. */
export function addBackground(m: L.Map) {
  const layer = maplibreGL({ style: mapStyle(currentTheme()), attributionControl: { customAttribution } }).addTo(m);
  const o = new MutationObserver(() => layer.getMaplibreMap().setStyle(mapStyle(currentTheme())));
  o.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  m.on('unload', () => o.disconnect());
}
