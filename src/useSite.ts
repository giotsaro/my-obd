import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { BUILT_IN } from './builtInSite';
import { historyItems, load } from './history';
import { deleteKey, loadKey, saveKey } from './secret';
import { checkSite, parseAddress, unsent, upload, validKey, type Sent, type Site, type UploadError } from './upload';

const SITE_KEY = 'site';
const SENT_KEY = 'sent';
/** While the app is open. Off the adapter's Wi-Fi the internet comes back without any sign the app could wait for. */
const TRY_EVERY_MS = 60000;

export type SiteState = {
  /** The site came with the app, so there is nothing to type or remove. */
  builtIn: boolean;
  address?: string;
  waiting?: number;
  busy: boolean;
  error?: UploadError | 'ADDRESS' | 'BAD_KEY' | 'KEYCHAIN';
  /** Things the site did not accept in the last upload. */
  refused?: number;
  at?: string;
};

/** Sends the history to the site whenever there is something new and the internet works. */
export function useSite(currentTrip: () => string | undefined) {
  const [state, setState] = useState<SiteState>({ busy: false, builtIn: !!BUILT_IN });
  const address = useRef<string | undefined>(undefined);
  const running = useRef(false);
  const update = (s: Partial<SiteState>) => setState((old) => ({ ...old, ...s }));

  /** What a request to the site needs. */
  const access = useCallback(async (): Promise<Site | undefined> => {
    if (BUILT_IN) return BUILT_IN;
    const to = address.current;
    const key = to && (await loadKey().catch(() => null));
    return to && key ? { address: to, key } : undefined;
  }, []);

  const send = useCallback(async () => {
    const to = address.current;
    if (!to || running.current) return;
    running.current = true;
    try {
      const site = await access();
      if (!site) return update({ error: 'KEYCHAIN' });
      const items = await historyItems(currentTrip());
      const sent = (await load<Sent>(SENT_KEY)) ?? {};
      const waiting = unsent(items, sent).length;
      if (!waiting) return update({ waiting: 0 });
      update({ waiting, busy: true });
      const r = await upload(site, items, sent, (now) => {
        if (address.current === to) AsyncStorage.setItem(SENT_KEY, JSON.stringify(now)).catch(() => {});
      });
      if (address.current !== to) return;
      update({ waiting: unsent(items, r.sent).length, error: r.error, refused: r.refused, ...(r.error ? {} : { at: new Date().toISOString() }) });
    } finally {
      running.current = false;
      update({ busy: false });
    }
  }, [currentTrip, access]);

  useEffect(() => {
    (async () => {
      const saved = await load<{ address: string }>(SITE_KEY);
      if (BUILT_IN && saved?.address !== BUILT_IN.address) {
        // Another site may have been typed in before; this one has nothing yet.
        await AsyncStorage.removeItem(SENT_KEY);
        await AsyncStorage.setItem(SITE_KEY, JSON.stringify({ address: BUILT_IN.address }));
      }
      address.current = BUILT_IN?.address ?? saved?.address;
      if (!address.current) return;
      update({ address: address.current });
      send();
    })().catch(() => {});
    const app = AppState.addEventListener('change', (s) => s === 'active' && send());
    const timer = setInterval(() => AppState.currentState === 'active' && send(), TRY_EVERY_MS);
    return () => {
      app.remove();
      clearInterval(timer);
    };
  }, [send]);

  /** Checks the address and key with the site before keeping them. */
  const join = async (typedAddress: string, typedKey: string) => {
    const to = parseAddress(typedAddress);
    const key = typedKey.trim();
    if (!to) return update({ error: 'ADDRESS' });
    if (!validKey(key)) return update({ error: 'BAD_KEY' });
    update({ busy: true, error: undefined });
    const error = await checkSite({ address: to, key });
    if (error) return update({ busy: false, error });
    try {
      await saveKey(key);
    } catch {
      return update({ busy: false, error: 'KEYCHAIN' });
    }
    // A different site has nothing yet.
    await AsyncStorage.removeItem(SENT_KEY).catch(() => {});
    await AsyncStorage.setItem(SITE_KEY, JSON.stringify({ address: to })).catch(() => {});
    address.current = to;
    update({ address: to, busy: false });
    send();
  };

  const leave = async () => {
    address.current = undefined;
    setState({ busy: false, builtIn: false });
    await Promise.all([deleteKey().catch(() => {}), AsyncStorage.multiRemove([SITE_KEY, SENT_KEY]).catch(() => {})]);
  };

  return { ...state, send, access, join, leave };
}
