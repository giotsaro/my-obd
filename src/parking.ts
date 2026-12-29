import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

export type Place = { latitude: number; longitude: number; at: string };

const TASK = 'car-location';

let last: Place | undefined;

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data }) => {
  const l = data?.locations?.at(-1);
  if (l) last = { latitude: l.coords.latitude, longitude: l.coords.longitude, at: new Date(l.timestamp).toISOString() };
});

/** Asks for permission. "Always" is what lets it work while the phone is locked. */
export async function allowParking(): Promise<boolean> {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (granted) await Location.requestBackgroundPermissionsAsync().catch(() => {});
  return granted;
}

/** Follows the phone while the car is read. This also keeps iOS from pausing the app when the screen is locked. */
export async function startFollowing(): Promise<void> {
  last = undefined;
  await Location.startLocationUpdatesAsync(TASK, {
    accuracy: Location.Accuracy.High,
    activityType: Location.ActivityType.AutomotiveNavigation,
    distanceInterval: 10,
    pausesUpdatesAutomatically: false,
  });
}

/** Stops following and gives the place where the car was left. */
export async function stopFollowing(): Promise<Place | undefined> {
  if (await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false)) await Location.stopLocationUpdatesAsync(TASK);
  const place = last;
  last = undefined;
  return place;
}
