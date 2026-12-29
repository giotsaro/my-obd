export type Vehicle = { make: string; model?: string; year?: string };

const LOOKUP_TIMEOUT_MS = 10000;

/**
 * Asks NHTSA's free vPIC database which car a VIN belongs to. Only the first 11
 * characters are sent, with the check digit masked: they describe the model,
 * while the rest is the serial number of one particular car.
 */
export async function lookUpVehicle(vin: string): Promise<Vehicle | undefined> {
  const descriptor = `${vin.slice(0, 8)}*${vin.slice(9, 11)}`;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), LOOKUP_TIMEOUT_MS);
  try {
    const r = await fetch(`https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${descriptor}?format=json`, { signal: abort.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return parseVehicle(await r.json());
  } finally {
    clearTimeout(timer);
  }
}

export function parseVehicle(reply: { Results?: { Make?: string; Model?: string; ModelYear?: string }[] }): Vehicle | undefined {
  const r = reply.Results?.[0];
  if (!r?.Make) return undefined;
  // Cars built for other markets get a make but no model, and there the year
  // character is not reliable either.
  return r.Model ? { make: r.Make, model: r.Model, year: r.ModelYear || undefined } : { make: r.Make };
}

export const vehicleName = (v: Vehicle) => [v.make, v.model, v.year].filter(Boolean).join(' ');
