import { ElmSimulator } from '../../src/obd/simulator';
import { readOnly, visible } from '../../src/obd/terminal';
import type { FromTerminal, Phone, ToTerminal } from './phone';
import type { Car, CarData, Listed, Command, Live, Point, Trip } from './types';

/**
 * The example at /?demo. It takes the place of the server: everything is made up here in the browser, nothing is
 * sent or stored, and it works without a key or a database. To remove it, delete this file and what mentions DEMO.
 */
const VIN = 'TEST0000000000001';
const VIN_2 = 'TEST0000000000002';
const CARS: { vin: string; car: Car }[] = [
  { vin: VIN, car: { make: 'KIA', model: 'Niro', year: '2019' } },
  { vin: VIN_2, car: { make: 'TOYOTA', model: 'Camry', year: '2018' } },
];
const MINUTE = 60000;
const DAY = 1440 * MINUTE;
/** How long the made-up phone takes to answer a request. */
const ANSWER_MS = 5000;

const now = Date.now();
const iso = (t: number) => new Date(t).toISOString();

/**
 * Three drives along real streets of Tbilisi: Freedom Square to the north, on to the west side, and back, as
 * latitude,longitude in 1/100000 of a degree past 41 and 44. © OpenStreetMap contributors, routed by OSRM.
 */
const ROUTES = [
  '69320,80141 69320,80158 69325,80170 69339,80179 69351,80175 69394,80129 69426,80101 69521,80036 69550,80022 69588,80007 69681,79940 69748,79894 69772,79877 69825,79840 69885,79801 69913,79772 70005,79660 70081,79567 70173,79455 70260,79349 70285,79314 70285,79268 70292,79209 70304,79176 70328,79114 70359,79058 70381,79042 70416,79112 70448,79156 70469,79184 70481,79189 70503,79181 70544,79165 70604,79141 70647,79129 70681,79106 70699,79102 70711,79114 70719,79148 70719,79173 70733,79184 70749,79172 70783,79152 70815,79125 70895,79038 70941,78995 70975,78969 71008,78954 71129,78892 71175,78870 71209,78861 71283,78853 71344,78846 71386,78836 71417,78824 71482,78794 71562,78748 71654,78689 71734,78633 71867,78540 71973,78464 72090,78381 72170,78271 72208,78224 72283,78161 72415,78063 72436,78051 72469,78046 72488,78054 72502,78073 72585,78312 72604,78368 72600,78382 72572,78376 72528,78354 72511,78337 72510,78319 72514,78309 72599,78257 72633,78233 72652,78236 72659,78259 72657,78349 72740,78339 72912,78322 72976,78285 73016,78264 73040,78272 73062,78279 73085,78271 73162,78204 73315,78070 73470,77929 73551,77854 73701,77769 73820,77703 73951,77629 74025,77586 74050,77650',
  '74050,77650 74025,77586 73951,77629 73820,77703 73701,77769 73551,77854 73470,77929 73315,78070 73213,77929 73121,77802 73038,77688 72967,77778 72882,77911 72849,77964 72787,78043 72703,78133 72614,78212 72502,78285 72423,78326 72309,78376 72249,78416 72086,78532 71971,78613 71985,78639 72012,78649 72041,78676 72089,78795 72109,78853 72104,78875 72074,78909 71976,78982 71880,79053 71855,79071 71827,79060 71813,79041 71775,78950 71663,78665 71617,78591 71516,78457 71429,78341 71383,78280 71362,78232 71347,78204 71330,78195 71299,78184 71272,78166 71225,78122 71211,78097 71207,78059 71217,77987 71209,77915 71198,77806 71203,77706 71220,77623 71270,77465 71344,77237 71370,77150 71379,77073 71370,76935 71372,76830 71397,76642 71433,76447 71464,76328 71513,76232 71590,76132 71625,76064 71639,75998 71641,75854 71641,75605 71621,75520 71589,75427 71577,75338 71582,75261 71610,75149 71616,75068 71592,74928 71559,74654 71569,74576 71564,74538 71557,74524 71507,74520 71474,74524 71435,74542 71395,74586 71369,74643 71343,74768 71325,74794 71171,74819 71159,74804 71146,74695 71126,74488 71113,74418 71083,74353 71164,74275 71215,74255 71248,74197 71223,74133 71213,74103 71201,74055 71180,74023 71155,74013 71146,73996',
  '71146,73996 71158,74006 71158,74018 71180,74023 71194,74037 71217,74123 71250,74185 71248,74198 71215,74255 71164,74275 71083,74353 71107,74400 71121,74446 71156,74796 71172,74819 71359,74794 71373,74779 71400,74648 71426,74605 71459,74588 71492,74582 71515,74590 71535,74611 71549,74654 71579,74907 71606,75081 71600,75144 71571,75267 71568,75362 71579,75437 71623,75569 71629,75632 71631,75959 71622,76041 71597,76101 71483,76262 71452,76329 71439,76373 71395,76598 71365,76807 71358,76888 71371,77084 71361,77156 71226,77570 71193,77723 71190,77812 71199,77929 71225,78064 71274,78161 71276,78205 71269,78251 71286,78339 71269,78428 71217,78631 71155,78810 71114,78874 70951,78970 70808,79118 70540,79349 70447,79449 70424,79489 70332,79697 70288,79871 70266,79927 70222,79986 70144,80059 69982,80375 69906,80509 69862,80569 69739,80679 69699,80699 69679,80677 69647,80322 69602,80258 69578,80242 69411,80205 69395,80194 69348,80124 69332,80124 69320,80141',
].map((r) => r.split(' ').map((p): [lat: number, lon: number] => {
  const [lat, lon] = p.split(',');
  return [41 + Number(lat) / 1e5, 44 + Number(lon) / 1e5];
}));

const paths = new Map<string, Point[]>();

function makeTrip(daysAgo: number, hour: number, route: number, minutes: number, stopMinutes: number): Trip {
  const day = new Date(now - daysAgo * DAY);
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, (daysAgo * 17) % 50).getTime();
  const spots = ROUTES[route];
  const km = [0];
  for (const [i, [lat, lon]] of spots.slice(1).entries()) km.push(km[i] + Math.hypot((lat - spots[i][0]) * 111.1, (lon - spots[i][1]) * 83));
  const total = km[km.length - 1];
  const half = Math.floor(spots.length / 2);
  const driving = minutes * 60;
  const path = spots.map(([lat, lon], i): Point => [Math.round((driving * km[i]) / total) + (i > half ? stopMinutes * 60 : 0), lat, lon, 40]);
  const stopAt = start + path[half][0] * 1000;
  const id = iso(start);
  paths.set(id, path);
  return {
    id,
    end: iso(start + (driving + stopMinutes * 60) * 1000),
    km: total,
    maxSpeed: 58 + ((daysAgo * 11) % 34),
    movingSeconds: driving * 0.85,
    litres: total * (0.048 + (daysAgo % 5) * 0.003),
    estimated: true,
    stops: stopMinutes ? [{ at: iso(stopAt), until: iso(stopAt + stopMinutes * MINUTE), lat: path[half][1], lon: path[half][2] }] : [],
  };
}

const lit = now - 2 * DAY;
const seen = now - 40 * MINUTE;
// Of today, only what would be over by now.
const today = [makeTrip(0, 18, 1, 22, 0), makeTrip(0, 13, 0, 19, 4), makeTrip(0, 9, 2, 20, 0)].filter((t) => Date.parse(t.end) < seen);
const trips = today.concat([1, 2, 3, 5, 6, 8, 9, 10, 13, 15, 16, 19, 22, 24, 27, 33, 41]
  .flatMap((d) => [makeTrip(d, 18, 1, 21 + (d % 4), d % 3 ? 0 : 6), makeTrip(d, 13, 0, 17 + (d % 5), d % 2 ? 4 : 0), makeTrip(d, 9, 2, 19 + (d % 3), 0)]));

const [, ...home] = paths.get(trips[0].id)!.at(-1)!;
const data: CarData = {
  reading: { at: iso(seen), voltage: 12.4, values: { 12: 0, 13: 0, 5: 64, 47: 41, 70: 9 } },
  parked: { at: iso(seen), lat: home[0], lon: home[1] },
  scans: [
    { at: iso(seen), stored: ['P0301'], pending: ['P0171'], checkEngine: true, milKm: 28, clearedKm: 2140, warmUps: 90, monitors: { ready: ['misfire', 'fuel', 'components', 'catalyst', 'o2', 'o2Heater', 'egr'], waiting: ['evap'] } },
    { at: iso(lit - 9 * 60 * MINUTE), stored: [], pending: [], checkEngine: false },
  ],
  codes: [
    { code: 'P0171', firstSeen: iso(seen), notSeenAt: iso(seen - 20 * MINUTE) },
    { code: 'P0301', firstSeen: iso(lit), notSeenAt: iso(lit - 9 * 60 * MINUTE) },
    { code: 'P0128', firstSeen: iso(now - 30 * DAY), notSeenAt: iso(now - 31 * DAY), goneAt: iso(now - 26 * DAY) },
  ],
  trips,
  commands: [],
};

let started: number | undefined;
/** The next reading of a made-up drive: a minute of town traffic, over and over. */
export function drive(): Live {
  started ??= Date.now() - 12000;
  const s = (Date.now() - started) / 1000;
  const speed = Math.max(0, Math.round(34 - 34 * Math.cos((s * 2 * Math.PI) / 60) - 6 + 3 * Math.sin(s)));
  return {
    at: iso(Date.now()), vin: VIN, engine: 'running', voltage: 14.1 + 0.1 * Math.sin(s / 5),
    values: { 12: speed ? 1150 + speed * 17 + Math.round(60 * Math.sin(s)) : 780, 13: speed, 5: Math.min(90, 64 + Math.round(s / 4)), 47: 41, 70: 9 },
    fuel: speed ? { litres: 5.6 + 2 * Math.sin(s / 6), per: '100km', estimated: true } : { litres: 0.8, per: 'hour', estimated: true },
  };
}
export function park() {
  started = undefined;
  terminal = 'closed';
}

let terminal: Phone['terminal'] = 'closed';
let said = 0;
let checking = false;
let checkedAt: string | undefined;
/** The app's answer to "check now". */
export function checkNow(changed: () => void) {
  checking = true;
  changed();
  setTimeout(() => {
    checking = false;
    checkedAt = iso(Date.now());
    if (started !== undefined) changed();
  }, 2500);
}
let car = new ElmSimulator(VIN);
export function phoneNow(): Phone {
  const minutes = started === undefined ? 0 : (Date.now() - started) / MINUTE;
  return {
    state: 'connected', link: 'demo', adapter: 'ELM327 v1.5', vin: VIN, terminal, mileage: { km: 87420, exact: false }, oil: { km: 79800, every: 8000, left: 380 }, savedAt: data.scans[0].at,
    busy: checking ? 'scan' : undefined, scan: checkedAt ? { ...data.scans[0], at: checkedAt } : undefined,
    trip: { start: iso(started ?? Date.now()), km: minutes * 0.47, maxSpeed: 65, movingSeconds: minutes * 50, litres: minutes * 0.03 },
  };
}
/** The app's end of the terminal, with the simulated adapter that the app itself is tested with. */
export function toTerminal(m: ToTerminal, answer: (a: FromTerminal) => void, changed: () => void) {
  const say = (text: string) => answer({ n: ++said, text });
  if (m.do === 'send') {
    const cmd = readOnly(m.cmd);
    if (!cmd || terminal !== 'open') return;
    say(`\n→ ${cmd}\n`);
    setTimeout(() => say(visible(car.reply(cmd))), 300);
    return;
  }
  terminal = m.do === 'open' ? 'open' : 'closed';
  if (m.do === 'open') {
    said = 0;
    car = new ElmSimulator(VIN);
    say('[დაკავშირებულია]\n');
  } else say('\n[ტერმინალი დაიხურა]\n');
  if (started !== undefined) changed();
}

// The second car: fewer drives, and no codes.
const trips2 = [2, 4, 7, 12, 20].flatMap((d) => [makeTrip(d, 20, 2, 24, 0), makeTrip(d, 11, 1, 26, 5)]);
const [, ...home2] = paths.get(trips2[0].id)!.at(-1)!;
const data2: CarData = {
  reading: { at: trips2[0].end, voltage: 12.6, values: { 12: 0, 13: 0, 5: 88, 47: 63, 70: 7 } },
  parked: { at: trips2[0].end, lat: home2[0], lon: home2[1] },
  scans: [{ at: trips2[0].id, stored: [], pending: [], checkEngine: false, clearedKm: 35, clearedMinutes: 50, monitors: { ready: ['misfire', 'fuel', 'components'], waiting: ['catalyst', 'evap', 'o2'] } }],
  codes: [],
  trips: trips2,
  commands: [],
};

function clear(c: Command) {
  if (c.status !== 'open') return;
  const at = iso(Date.now());
  if (started !== undefined) {
    c.status = 'refused';
    c.result = { at, reason: 'running' };
    return;
  }
  const after = { at, stored: [], pending: [], checkEngine: false };
  c.status = 'done';
  c.result = { at, after };
  data.scans.unshift(after);
  for (const x of data.codes) x.goneAt ??= at;
}

export function answer(method: string, path: string, body?: unknown): unknown {
  const [name, rest = ''] = path.split('?');
  const id = new URLSearchParams(rest).get('id') ?? '';
  const of = new URLSearchParams(rest).get('vin') === VIN_2 ? data2 : data;
  // Copies, as from a server: the page must not see a later change by itself.
  if (method === 'GET' && name === 'cars') return CARS.map((c): Listed => {
    const { trips, scans, reading } = c.vin === VIN ? data : data2;
    return { ...c, first: trips.at(-1)?.id, last: reading!.at, trips: trips.length, km: trips.reduce((a, t) => a + t.km, 0), scan: scans[0] };
  });
  if (method === 'GET' && name === 'car') return structuredClone(of);
  if (method === 'GET' && name === 'path') return paths.get(id) ?? [];
  if (method === 'GET' && name === 'paths') {
    const from = new URLSearchParams(rest).get('from') ?? '';
    return Object.fromEntries(of.trips.filter((t) => t.id >= from).map((t) => [t.id, paths.get(t.id)!.map((p) => [p[1], p[2]])]));
  }
  if (method === 'DELETE' && name === 'trip') of.trips = of.trips.filter((t) => t.id !== id);
  if (method === 'POST' && name === 'commands') {
    const t = Date.now();
    const c: Command = { id: String(t), type: 'clear', vin: VIN, codes: (body as { codes: string[] }).codes, created: iso(t), expires: iso(t + 5 * MINUTE), expiresInSeconds: 300, status: 'open' };
    data.commands.unshift(c);
    setTimeout(clear, ANSWER_MS, c);
  }
  if (method === 'DELETE' && name.startsWith('commands/')) for (const c of data.commands) if (c.status === 'open') c.status = 'cancelled';
  return {};
}
