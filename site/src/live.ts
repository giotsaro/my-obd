import { RealtimeClient, type RealtimeChannel } from '@supabase/realtime-js';
import { useEffect, useRef, useState } from 'react';
import { api, DEMO } from './api';
import type { Live } from './types';

/** The app sends about every two seconds; after this long without news the car is no longer live. */
const FRESH_MS = 12000;

/**
 * What the car shows right now, straight from the phone. Nothing here is stored or trusted with more than being
 * shown: requests to the car go through the server, and the channel only tells the app to look there.
 */
export function useLive(vin: string | undefined) {
  const [live, setLive] = useState<Live>();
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
      setLive(drive());
      timer = setInterval(() => setLive(drive()), 2000);
      stop = park;
    });
    return () => {
      ended = true;
      clearInterval(timer);
      stop();
      setLive(undefined);
    };
  }, [demoOn]);

  useEffect(() => {
    if (vin === undefined || DEMO) return;
    let client: RealtimeClient | undefined;
    let ended = false;
    let timer: ReturnType<typeof setTimeout>;
    api<{ url: string; key: string; channel: string }>('GET', 'realtime')
      .then((c) => {
        if (ended) return;
        client = new RealtimeClient(`${c.url}/realtime/v1`, { params: { apikey: c.key } });
        channel.current = client
          .channel(c.channel, { config: { broadcast: { self: false }, private: false } })
          .on('broadcast', { event: 'live' }, ({ payload }) => {
            const p = payload as Live | undefined;
            if ((p?.vin ?? '') !== vin || typeof p?.values !== 'object') return;
            setLive(p);
            clearTimeout(timer);
            timer = setTimeout(() => setLive(undefined), FRESH_MS);
          });
        channel.current.subscribe();
      })
      // The rest of the site works without it.
      .catch(() => {});
    return () => {
      ended = true;
      clearTimeout(timer);
      channel.current = undefined;
      client?.disconnect();
      setLive(undefined);
    };
  }, [vin]);

  const poke = () => void channel.current?.send({ type: 'broadcast', event: 'commands', payload: {} });
  return { live, poke, demoOn, setDemoOn };
}
