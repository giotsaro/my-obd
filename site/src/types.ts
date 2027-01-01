/** What the app sends, the server stores and the pages show. Times are ISO text in UTC. */
export type Car = { make: string; model?: string; year?: string };
export type Scan = {
  at: string;
  stored: string[];
  pending: string[];
  permanent?: string[];
  checkEngine?: boolean;
  /** How far and how long the engine has run with the warning light on. */
  milKm?: number;
  milMinutes?: number;
};
/** A car in the list of all. The rest is missing for one that has only been seen live. */
export type Listed = {
  vin: string;
  car: Car | null;
  /** When it was connected. */
  first?: string;
  last?: string;
  trips?: number;
  /** All trips together. */
  km?: number;
  /** The last check. */
  scan?: Scan;
  /** As the car itself gave it last. */
  mileage?: number;
};
/** One time that a code was there. It came on between `notSeenAt` and `firstSeen`. */
export type CodeSpan = { code: string; firstSeen: string; notSeenAt?: string; goneAt?: string };
export type Reading = {
  at: string;
  voltage?: number;
  values: Record<string, number>;
  fuel?: { litres: number; per: '100km' | 'hour'; estimated: boolean };
};
export type Live = Reading & { vin?: string; engine: 'off' | 'running' | 'unknown' };
export type Parked = { at: string; lat: number; lon: number };
export type Stop = { at: string; until: string; lat?: number; lon?: number };
export type Trip = {
  /** The start. */
  id: string;
  end: string;
  km: number;
  maxSpeed: number;
  movingSeconds?: number;
  litres?: number;
  /** Fuel was worked out from air flow. */
  estimated?: boolean;
  /** Part of the way was not recorded. */
  gaps?: boolean;
  stops: Stop[];
};
export type LatLon = [lat: number, lon: number];
/** [seconds since the start, latitude, longitude, km/h] */
export type Point = [number, number, number, number];

/** Why the app did not clear the codes. */
export const REASONS = {
  running: 'ძრავი მუშაობდა. გამორთეთ და დატოვეთ მხოლოდ ანთება.',
  unconfirmed: 'აპმა ვერ დაადასტურა, რომ ძრავი გამორთულია.',
  new_codes: 'მანქანაში ახალი კოდი გაჩნდა. ჯერ ის ნახეთ.',
  wrong_car: 'ტელეფონი სხვა მანქანასთან იყო დაკავშირებული.',
  expired: 'მოთხოვნას ვადა გაუვიდა.',
  car_refused: 'მანქანამ წაშლაზე უარი თქვა.',
  no_answer: 'მანქანის პასუხი არ მოვიდა, კოდები შეიძლება წაიშალა ან არა. შემდეგი შემოწმება აჩვენებს.',
};
export type Command = {
  id: string;
  type: 'clear';
  vin: string;
  codes: string[];
  created: string;
  expires: string;
  expiresInSeconds: number;
  status: 'open' | 'expired' | 'cancelled' | 'done' | 'refused' | 'failed';
  result?: { at: string; reason?: keyof typeof REASONS; before?: Scan; after?: Scan };
};
export type CarData = { reading: Reading | null; parked: Parked | null; scans: Scan[]; codes: CodeSpan[]; trips: Trip[]; commands: Command[] };
