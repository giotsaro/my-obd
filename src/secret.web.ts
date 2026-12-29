/** The browser preview has no keychain. */
const NAME = 'site-key';
export const loadKey = async () => localStorage.getItem(NAME);
export const saveKey = async (key: string) => localStorage.setItem(NAME, key);
export const deleteKey = async () => localStorage.removeItem(NAME);
