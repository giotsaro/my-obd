/** Fuel use, from the car's own figure when it has one, otherwise estimated from air flow. */

export const FUEL_RATE = 0x5e;
export const MAF = 0x10;
export const LAMBDA = 0x44;
export const FUEL_TYPE = 0x51;

export type FuelSource = 'rate' | 'maf';
/** `estimated` marks a figure worked out from air flow. */
export type FuelUse = { litresPerHour: number; litres: number; per: '100km' | 'hour'; estimated: boolean };

const GASOLINE = 1;
const AIR_FUEL_RATIO = 14.7;
const GRAMS_PER_LITRE = 745;
/** Below this, litres per 100 km grows without meaning anything. */
const MIN_SPEED_KMH = 5;

/**
 * The air flow estimate assumes a petrol engine: diesels run with spare air, so
 * it would be far too high. A car that does not state its fuel is taken as petrol.
 */
export function chooseFuelSource(supported: Set<number>, fuelType: number | undefined): FuelSource | undefined {
  if (supported.has(FUEL_RATE)) return 'rate';
  if (supported.has(MAF) && (fuelType ?? GASOLINE) === GASOLINE) return 'maf';
  return undefined;
}

export const word = (b: number[]) => b[0] * 256 + b[1];
export const rateLitresPerHour = (b: number[]) => word(b) / 20;
export const mafGramsPerSecond = (b: number[]) => word(b) / 100;
export const lambdaOf = (b: number[]) => (word(b) * 2) / 65536;

export function litresPerHourFromAir(gramsPerSecond: number, lambda = 1): number {
  // Some cars report 0 or an extreme value when they are not controlling the mixture.
  const l = lambda >= 0.5 && lambda <= 1.5 ? lambda : 1;
  return (gramsPerSecond * 3600) / (AIR_FUEL_RATIO * l * GRAMS_PER_LITRE);
}

export function fuelUse(litresPerHour: number, speedKmh: number | undefined, source: FuelSource): FuelUse {
  const estimated = source === 'maf';
  return speedKmh !== undefined && speedKmh >= MIN_SPEED_KMH
    ? { litresPerHour, litres: (litresPerHour / speedKmh) * 100, per: '100km', estimated }
    : { litresPerHour, litres: litresPerHour, per: 'hour', estimated };
}
