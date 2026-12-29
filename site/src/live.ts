import { RealtimeClient, type RealtimeChannel } from '@supabase/realtime-js';
import { useEffect, useRef, useState } from 'react';
import { api, DEMO } from './api';
import type { Live } from './types';

/** The app sends about every two seconds; after this long without news the car is no longer live. */
const FRESH_MS = 12000;

/**
 * What the cars show right now, straight from the phone, by VIN. Nothing here is stored or trusted with more than being
 * shown: requests to the car go through the server, and the channel only tells the app to look there.
 */
export function useLive(signedIn: boolean) {
  const [lives, setLives] = useState<Record<string, Live>>({});
  const channel = useRef<RealtimeChannel>(undefined);
  const [demoOn, setDemoOn] = useState(false);

  // In the example a button takes the place of the car.
  useEffect(() => {
    if (!demoOn) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    let ended = false;
    let stop = () => {};
    import('./demo').then(({ drive, park }) => {
      if (ended) return;
      const next = () => {
        const l = drive();
        setLives({ [l.vin!]: l });
      };
      next();
      timer = setInterval(next, 2000);
      stop = park;
    });
    return () => {
      ended = true;
      clearInterval(timer);
      stop();
      setLives({});
    };
  }, [demoOn]);

  useEffect(() => {
    if (!signedIn || DEMO) return;
    let client: RealtimeClient | undefined;
    let ended = false;
    const timers: Record<string, ReturnType<typeof setTimeout>> = {};
    api<{ url: string; key: string; channel: string }>('GET', 'realtime')
      .then((c) => {
        if (ended) return;
        client = new RealtimeClient(`${c.url}/realtime/v1`, { params: { apikey: c.key } });
        channel.current = client
          .channel(c.channel, { config: { broadcast: { self: false }, private: false } })
          .on('broadcast', { event: 'live' }, ({ payload }) => {
            const p = payload as Live | undefined;
            const vin = p?.vin ?? '';
            if (typeof p?.values !== 'object' || !/^([A-Z0-9]{11,17})?$/.test(vin)) return;
            setLives((all) => ({ ...all, [vin]: p }));
            clearTimeout(timers[vin]);
            timers[vin] = setTimeout(() => setLives(({ [vin]: _, ...rest }) => rest), FRESH_MS);
          });
        channel.current.subscribe();
      })
      // The rest of the site works without it.
      .catch(() => {});
    return () => {
      ended = true;
      Object.values(timers).forEach(clearTimeout);
      channel.current = undefined;
      client?.disconnect();
      setLives({});
    };
  }, [signedIn]);

  const poke = () => void channel.current?.send({ type: 'broadcast', event: 'commands', payload: {} });
  return { lives, poke, demoOn, setDemoOn };
}
