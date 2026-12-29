export type Place = { latitude: number; longitude: number; at: string };

/** The browser preview has no background location. */
export const allowParking = async () => true;
export const startFollowing = async () => {};
/** Drives north from Tbilisi, so that the preview has a route to show. */
export const currentPlace = (): Place => ({ latitude: 41.7 + (Date.now() % 1e7) / 1e7, longitude: 44.8, at: new Date().toISOString() });
export const stopFollowing = async (): Promise<Place | undefined> => undefined;
