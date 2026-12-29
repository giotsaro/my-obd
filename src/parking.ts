import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

export type Place = { latitude: number; longitude: number; at: string };

const TASK = 'car-location';
/** Under a bridge or in a garage there may be no news for a while. */
const FRESH_MS = 10 * 60000;

let last: Place | undefined;

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data }) => {
  const l = data?.locations?.at(-1);
  if (l) last = { latitude: l.coords.latitude, longitude: l.coords.longitude, at: new Date(l.timestamp).toISOString() };
});

/** Where the phone is, if it was heard from lately. */
export function currentPlace(): Place | undefined {
  return last && Date.now() - Date.parse(last.at) < FRESH_MS ? last : undefined;
}

/** Asks for permission. "Always" is what lets it work while the phone is locked. */
export async function allowParking(): Promise<boolean> {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  // Without "Always" it still works for as long as iOS sees the app was open when it began.
  if (granted) Location.requestBackgroundPermissionsAsync().catch(() => {});
  return granted;
}

/**
 * Follows the phone while the car is read. This is also what keeps iOS from pausing the app in the background,
 * and it does so only without a distance filter or with its own blue sign on (Apple, since iOS 16.4).
 */
export async function startFollowing(): Promise<void> {
  if (await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false)) return;
  last = undefined;
  await Location.startLocationUpdatesAsync(TASK, {
    accuracy: Location.Accuracy.High,
    activityType: Location.ActivityType.AutomotiveNavigation,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
  });
}

export async function stopFollowing(): Promise<void> {
  if (await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false)) await Location.stopLocationUpdatesAsync(TASK);
  last = undefined;
}
