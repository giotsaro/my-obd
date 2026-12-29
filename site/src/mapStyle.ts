import type { ExpressionSpecification, FilterSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { Theme } from './theme';

/** Colours from the two pictures Giorgi sent, one for each theme. */
const COLORS = {
  light: {
    ground: '#EDF0F4', built: '#E6EAF0', wood: '#B4E8CB', park: '#C4F0D9', field: '#D6F1E2', sand: '#F1EEDF', water: '#91D9EE', building: '#DCE1E9', buildingEdge: '#CDD3DD',
    minor: '#CBD2E0', middle: '#B7C2D8', major: '#9BABCB', edge: '#8797B8', path: '#A9BCB6', rail: '#B3B9C4', border: '#8D93A3',
    text: '#4A5160', place: '#3A404C', halo: '#F7F9FB', waterText: '#2F7F9C', parkText: '#2C7D55', poi: '#5468B8',
  },
  dark: {
    ground: '#28364B', built: '#26344A', wood: '#102D33', park: '#154043', field: '#1A393F', sand: '#34404F', water: '#07080C', building: '#1F2A3A', buildingEdge: '#1A2433',
    minor: '#3A4A66', middle: '#4A5D7C', major: '#5F7596', edge: '#22304A', path: '#3C5A5E', rail: '#46546A', border: '#7C889B',
    text: '#B6BCC5', place: '#D5DAE2', halo: '#1B2636', waterText: '#6FA3C4', parkText: '#6DB295', poi: '#8FB2F2',
  },
} satisfies Record<Theme, Record<string, string>>;

const NAME: ExpressionSpecification = ['coalesce', ['get', 'name:ka'], ['get', 'name']];
const is = (field: string, ...values: string[]): ExpressionSpecification => ['match', ['get', field], values, true, false];
/** Width in pixels at zooms 10, 14 and 18. */
const wide = (a: number, b: number, c: number): ExpressionSpecification => ['interpolate', ['exponential', 1.5], ['zoom'], 10, a, 14, b, 18, c];

/** The streets of OpenFreeMap (OpenMapTiles schema) in our colours. */
export function mapStyle(theme: Theme): StyleSpecification {
  const c = COLORS[theme];
  const layers: LayerSpecification[] = [{ id: 'ground', type: 'background', paint: { 'background-color': c.ground } }];
  const base = (id: string, layer: string, filter?: FilterSpecification, minzoom = 0) => ({ id, source: 'streets', 'source-layer': layer, minzoom, ...(filter && { filter }) });
  const fill = (id: string, layer: string, color: string, filter?: FilterSpecification, minzoom?: number, edge?: string) =>
    layers.push({ ...base(id, layer, filter, minzoom), type: 'fill', paint: { 'fill-color': color, ...(edge && { 'fill-outline-color': edge }) } });
  const line = (id: string, layer: string, color: string, width: ExpressionSpecification | number, filter?: FilterSpecification, minzoom?: number, dash?: number[]) =>
    layers.push({ ...base(id, layer, filter, minzoom), type: 'line', layout: { 'line-cap': dash ? 'butt' : 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width, ...(dash && { 'line-dasharray': dash }) } });
  const label = (id: string, layer: string, color: string, size: number, more: { filter?: FilterSpecification; minzoom?: number; maxzoom?: number; along?: boolean; font?: string }) =>
    layers.push({
      ...base(id, layer, more.filter, more.minzoom), ...(more.maxzoom && { maxzoom: more.maxzoom }), type: 'symbol',
      layout: { 'text-field': NAME, 'text-font': [more.font ?? 'Noto Sans Regular'], 'text-size': size, 'text-max-width': 8, ...(more.along && { 'symbol-placement': 'line', 'symbol-spacing': 300 }) },
      paint: { 'text-color': color, 'text-halo-color': c.halo, 'text-halo-width': 1.3 },
    });

  fill('built', 'landuse', c.built, is('class', 'residential', 'commercial', 'industrial', 'retail'));
  fill('field', 'landcover', c.field, is('class', 'grass', 'farmland', 'wetland'));
  fill('sand', 'landcover', c.sand, is('class', 'sand', 'rock'));
  fill('wood', 'landcover', c.wood, is('class', 'wood'));
  fill('park', 'landcover', c.park, is('subclass', 'park', 'garden', 'recreation_ground', 'village_green', 'golf_course'));
  fill('green', 'landuse', c.park, is('class', 'cemetery', 'pitch', 'playground', 'stadium', 'zoo'));
  line('stream', 'waterway', c.water, wide(0.5, 1.5, 6), ['!=', ['get', 'brunnel'], 'tunnel']);
  fill('water', 'water', c.water, ['!=', ['get', 'brunnel'], 'tunnel']);
  fill('building', 'building', c.building, undefined, 14, c.buildingEdge);
  fill('runway', 'aeroway', c.minor, ['==', ['geometry-type'], 'Polygon'], 11);

  line('path', 'transportation', c.path, wide(0.5, 0.8, 2), is('class', 'path'), 14, [2, 2]);
  line('rail', 'transportation', c.rail, wide(0.5, 1, 3), is('class', 'rail', 'transit'), 11, [4, 2]);
  const roads: [string, string, ExpressionSpecification, FilterSpecification, number][] = [
    ['service', c.minor, wide(0, 1, 9), is('class', 'service', 'track'), 14],
    ['minor', c.minor, wide(0.3, 2.5, 16), is('class', 'minor'), 12],
    ['middle', c.middle, wide(0.8, 3.5, 20), is('class', 'secondary', 'tertiary'), 9],
    ['major', c.major, wide(1.8, 5, 26), is('class', 'motorway', 'trunk', 'primary'), 5],
  ];
  const [, , majorWidth, majorOnly] = roads[3];
  for (const [id, color, width, filter, minzoom] of roads) {
    // A thin edge keeps the big roads apart where they run side by side.
    if (id === 'major') layers.push({ ...base('major-edge', 'transportation', majorOnly, 13), type: 'line', layout: { 'line-join': 'round' }, paint: { 'line-color': c.edge, 'line-width': 1, 'line-gap-width': majorWidth } });
    line(id, 'transportation', color, width, filter, minzoom);
  }
  line('border', 'boundary', c.border, 1, ['all', ['<=', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]], 0, [4, 3]);

  label('river-name', 'waterway', c.waterText, 12, { along: true, minzoom: 12, font: 'Noto Sans Italic' });
  label('lake-name', 'water_name', c.waterText, 12, { filter: ['==', ['geometry-type'], 'Point'], font: 'Noto Sans Italic' });
  label('minor-name', 'transportation_name', c.text, 10, { along: true, minzoom: 15, filter: is('class', 'minor', 'service') });
  label('road-name', 'transportation_name', c.text, 11, { along: true, minzoom: 13, filter: is('class', 'motorway', 'trunk', 'primary', 'secondary', 'tertiary') });
  label('park-name', 'poi', c.parkText, 11, { minzoom: 14, filter: is('class', 'park') });
  label('poi-name', 'poi', c.poi, 10, { minzoom: 16, filter: ['all', ['!', is('class', 'park')], ['<=', ['get', 'rank'], 20]] });
  label('district', 'place', c.text, 11, { minzoom: 12, maxzoom: 16, filter: is('class', 'suburb', 'quarter', 'neighbourhood') });
  label('village', 'place', c.place, 11, { minzoom: 10, filter: is('class', 'village', 'hamlet') });
  label('town', 'place', c.place, 12, { minzoom: 7, filter: is('class', 'town') });
  label('city', 'place', c.place, 15, { minzoom: 4, maxzoom: 15, filter: is('class', 'city'), font: 'Noto Sans Bold' });
  label('country', 'place', c.place, 13, { maxzoom: 7, filter: is('class', 'country') });

  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: { streets: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    layers,
  };
}
