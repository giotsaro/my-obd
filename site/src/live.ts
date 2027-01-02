import { RealtimeClient, type RealtimeChannel } from '@supabase/realtime-js';
import { useEffect, useRef, useState } from 'react';
import { api, DEMO } from './api';
import { addToLog, phoneOf, type FromTerminal, type Phone, type ToTerminal } from './phone';
import type { Live } from './types';

/** The app sends about every two seconds; after this long without news the car is no longer live. */
const FRESH_MS = 12000;
/** It tells about itself every ten seconds. */
const PHONE_FRESH_MS = 25000;

/**
 * What the cars show right now, straight from the phone, by VIN. Nothing here is stored or trusted with more than being
 * shown. Requests to clear codes go through the server, and the channel only tells the app to look there; the terminal's
 * questions go over the channel itself, because the app sends nothing to the adapter that does more than read.
 */
export function useLive(signedIn: boolean) {
  const [lives, setLives] = useState<Record<string, Live>>({});
  const [phone, setPhone] = useState<Phone>();
  const [log, setLog] = useState({ n: 0, text: '' });
  const hear = (m: FromTerminal) => setLog((l) => addToLog(l, m));
  const channel = useRef<RealtimeChannel>(undefined);
  const [demoOn, setDemoOn] = useState(false);

  // In the example a button takes the place of the car.
  useEffect(() => {
    if (!demoOn) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    let ended = false;
    let stop = () => {};
    import('./demo').then(({ drive, park, phoneNow }) => {
      if (ended) return;
      const next = () => {
        const l = drive();
        const p = phoneNow();
        setPhone(p);
        setLives(p.terminal === 'closed' ? { [l.vin!]: l } : {});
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
      setPhone(undefined);
    };
  }, [demoOn]);

  useEffect(() => {
    if (!signedIn || DEMO) return;
    let client: RealtimeClient | undefined;
    let ended = false;
    let phoneTimer: ReturnType<typeof setTimeout>;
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
          })
          .on('broadcast', { event: 'app' }, ({ payload }) => {
            const p = phoneOf(payload);
            if (!p) return;
            setPhone(p);
            clearTimeout(phoneTimer);
            phoneTimer = setTimeout(setPhone, PHONE_FRESH_MS, undefined);
          })
          .on('broadcast', { event: 'terminal-out' }, ({ payload }) => {
            if (typeof payload?.n === 'number' && typeof payload.text === 'string') hear(payload as FromTerminal);
          });
        // The app answers this at once with what it shows.
        channel.current.subscribe((state) => state === 'SUBSCRIBED' && poke());
      })
      // The rest of the site works without it.
      .catch(() => {});
    return () => {
      ended = true;
      Object.values(timers).forEach(clearTimeout);
      clearTimeout(phoneTimer);
      setPhone(undefined);
      channel.current = undefined;
      client?.disconnect();
      setLives({});
    };
  }, [signedIn]);

  const say = (event: string, payload: object) => void channel.current?.send({ type: 'broadcast', event, payload });
  const poke = () => say('commands', {});
  const tell = (m: ToTerminal) => {
    if (DEMO) void import('./demo').then((d) => d.toTerminal(m, hear, () => setPhone(d.phoneNow())));
    else say('terminal', m);
  };
  /** Asks the app to look for codes now. It only reads, so the channel is enough. */
  const check = () => {
    if (DEMO) void import('./demo').then((d) => d.checkNow(() => setPhone(d.phoneNow())));
    else say('check', {});
  };
  const clearLog = () => setLog((l) => ({ ...l, text: '' }));
  return { lives, phone, log: log.text, clearLog, tell, poke, check, demoOn, setDemoOn };
}
