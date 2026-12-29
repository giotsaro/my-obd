import type { Car } from '../src/types.js';

const TIMEOUT_MS = 4000;

/**
 * Which car a VIN belongs to, from NHTSA's free vPIC database. The app does the same (src/vehicle.ts there) and its
 * answer replaces this one; this is for a car whose name has not come yet. The serial number is not sent.
 */
export async function lookUpCar(vin: string): Promise<Car | undefined> {
  const r = await fetch(`https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${vin.slice(0, 8)}*${vin.slice(9, 11)}?format=json`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!r.ok) throw new Error(`vPIC ${r.status}`);
  const c = ((await r.json()) as { Results?: { Make?: string; Model?: string; ModelYear?: string }[] }).Results?.[0];
  if (!c?.Make) return undefined;
  // For cars built for other markets there is no model, and the year is not reliable either.
  return c.Model ? { make: c.Make, model: c.Model, year: c.ModelYear || undefined } : { make: c.Make };
}
