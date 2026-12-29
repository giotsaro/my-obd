import type { Site } from './upload';

/**
 * The site this build belongs to. Never put a key here: scripts/build-in-site.ts
 * replaces this file inside the "iOS" workflow. Without it the app asks for both.
 */
export const BUILT_IN: Site | undefined = undefined;
