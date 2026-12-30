// Says whether the live site and its database work. Runs in the "Check site" workflow. Prints counts only: no key, VIN or place.
import { call } from '../src/upload';

const site = { address: process.env.SITE_ADDRESS ?? 'https://my-obd.vercel.app', key: (process.env.SITE_KEY ?? '').trim() };

async function main() {
  let ok = true;
  const ask = async (path: string, count: (json: any) => string) => {
    const r = await call(site, path);
    ok &&= r.status === 200;
    console.log(`${path}: ${r.status} ${r.status === 200 ? count(r.json) : (r.json?.error ?? 'no message')}`);
    return r.json;
  };
  await ask('/api/ping', () => 'the site accepts the key');
  await ask('/api/realtime', () => 'live messages are set up');
  const cars = await ask('/api/cars', (c) => `${c.length} cars`);
  for (const [i, { vin }] of (Array.isArray(cars) ? cars : []).entries()) {
    const r = await call(site, `/api/car?vin=${encodeURIComponent(vin)}`);
    const c = r.json ?? {};
    console.log(`car ${i + 1}${vin.startsWith('DEM') ? ' (demo)' : ''}: ${r.status}, ${c.trips?.length} trips, ${c.scans?.length} scans, last reading ${c.reading?.at ?? 'none'}`);
  }
  if (!ok) process.exit(1);
}

main();
