export type Place = { latitude: number; longitude: number; at: string };

/** The browser preview has no background location. */
export const allowParking = async () => true;
export const startFollowing = async () => {};
export const stopFollowing = async (): Promise<Place | undefined> => undefined;
