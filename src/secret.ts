import * as SecureStore from 'expo-secure-store';

const NAME = 'site-key';
/** Readable while the phone is locked, so that a drive can be sent when it ends. */
const OPTIONS = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export const loadKey = () => SecureStore.getItemAsync(NAME, OPTIONS);
export const saveKey = (key: string) => SecureStore.setItemAsync(NAME, key, OPTIONS);
export const deleteKey = () => SecureStore.deleteItemAsync(NAME, OPTIONS);
