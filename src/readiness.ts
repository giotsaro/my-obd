import type { ScanResult } from './obd/elm327';
import type { Monitor } from './obd/monitors';

/** Used by the app and by the site, so it imports nothing but types. */
export const MONITOR_NAMES: Record<Monitor, string> = {
  misfire: 'აალების გაცდენა',
  fuel: 'საწვავის სისტემა',
  components: 'სენსორები და კომპონენტები',
  catalyst: 'კატალიზატორი',
  heatedCatalyst: 'კატალიზატორის გათბობა',
  evap: 'საწვავის ორთქლის სისტემა (EVAP)',
  secondaryAir: 'მეორადი ჰაერი',
  gpf: 'ბენზინის ნაწილაკების ფილტრი',
  o2: 'ჟანგბადის სენსორი',
  o2Heater: 'ჟანგბადის სენსორის გათბობა',
  egr: 'EGR / ფაზების სისტემა',
  nox: 'NOx-ის გაწმენდა',
  boost: 'ტურბოს წნევა',
  exhaustSensor: 'გამონაბოლქვის სენსორი',
  dpf: 'ნაწილაკების ფილტრი (DPF)',
};

export type ReadinessFields = Pick<ScanResult, 'stored' | 'permanent' | 'monitors' | 'clearedKm' | 'clearedMinutes' | 'warmUps'>;

/** A car usually completes its checks within this distance. */
const RECENT_KM = 150;
/** The counter stops here. */
const MAX_KM = 65535;
/** US inspections accept one unfinished check on these years too: the fuel vapour one often takes long. */
const MAX_WAITING = 1;

/** Whether a missing code can be believed. undefined when the car tells nothing about it. */
export function readiness(s: ReadinessFields): { doubt: boolean; title: string; why: string[] } | undefined {
  const { monitors, clearedKm } = s;
  if (!monitors && clearedKm === undefined) return undefined;
  const why: string[] = [];
  let doubt = false;
  if (clearedKm !== undefined) {
    if (clearedKm < RECENT_KM) doubt = true;
    const time = s.clearedMinutes ? ` ძრავმა მას შემდეგ ${hours(s.clearedMinutes)} იმუშავა.` : '';
    why.push(`კოდები ბოლოს წაიშალა ${clearedKm >= MAX_KM ? `${MAX_KM} კმ-ზე მეტის` : `${clearedKm} კმ-ის`} წინ.${time}`);
  }
  if (monitors) {
    const { ready, waiting } = monitors;
    if (waiting.length > MAX_WAITING) doubt = true;
    why.push(
      waiting.length
        ? `თვითშემოწმება: დასრულებულია ${ready.length}, დაუსრულებელია ${waiting.length} (${waiting.map((m) => MONITOR_NAMES[m] ?? m).join(', ')}).`
        : `თვითშემოწმება: ${ready.length}-ვე დასრულებულია.`,
    );
  }
  if (s.permanent?.length && !s.stored.length) {
    doubt = true;
    why.push(`მუდმივი კოდი დარჩა (${s.permanent.join(', ')}): კოდები წაშალეს, მანქანას კი გამოსწორება ჯერ არ დაუდასტურებია.`);
  }
  return { doubt, title: doubt ? 'კოდები ცოტა ხნის წინ წაიშალა, შეცდომა შეიძლება ჯერ არ ჩანდეს' : 'ცოტა ხნის წინ წაშლის კვალი არ ჩანს', why };
}

const hours = (minutes: number) => (minutes < 120 ? `${minutes} წუთი` : `${Math.round(minutes / 60)} საათი`);
