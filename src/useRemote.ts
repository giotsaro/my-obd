import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef } from 'react';
import { doCommands, tellSite, type Tries } from './commands';
import { load, type SavedReading, type SavedScan } from './history';
import { openLive, type Live } from './live';
import type { Elm327 } from './obd/elm327';
import { clearOnRequest, type ClearAnswer } from './remoteClear';
import type { Site } from './upload';

const TRIES_KEY = 'commands';
const ASK_EVERY_MS = 60000;
const LIVE_EVERY_MS = 2000;

type Remote = {
  access: () => Promise<Site | undefined>;
  /** There is a site: it is told what the app does, with or without a car. */
  hasSite: boolean;
  /** The adapter is connected, so requests from the site can be done. */
  online: boolean;
  /** Someone may have just opened the site. */
  onNews: () => void;
  onTerminal: (message: any) => void;
  /** The site asks for a fresh look at the codes. */
  onCheck: () => void;
  /** The person lets the site clear codes. */
  allowed: () => boolean;
  asleep: () => boolean;
  wake: () => void;
  car: () => { e: Elm327; reading: SavedReading; rpm?: number; speed?: number } | undefined;
  /** Nothing else is asked of the codes meanwhile. */
  exclusive: <T>(work: () => Promise<T>) => Promise<T>;
  keep: (before: SavedScan) => Promise<void>;
  onAnswer: (answer: ClearAnswer, vin?: string) => Promise<void>;
};

/** Shows the car live on the site, and does what the site asks. */
export function useRemote(options: Remote) {
  const now = useRef(options);
  now.current = options;
  const running = useRef(false);
  const again = useRef(false);

  const check = useRef(async () => {
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    try {
      do {
        again.current = false;
        const site = await now.current.access();
        if (!site) return;
        let tries = (await load<Tries>(TRIES_KEY)) ?? {};
        const store = {
          site,
          tries: () => tries,
          save: async (t: Tries) => {
            await AsyncStorage.setItem(TRIES_KEY, JSON.stringify(t));
            tries = t;
          },
        };
        // An answer is owed even if the permission is gone since.
        if (!now.current.allowed()) await tellSite(store);
        else
          await doCommands({
            ...store,
            run: () => {
              const e = now.current.car()?.e;
              return (
                e &&
                ((c) =>
                  now.current.exclusive(async () => {
                    const answer = await clearOnRequest(e, c, (before, freezeFrame) =>
                      now.current.keep({ ...before, freezeFrame, vin: e.vin }),
                    );
                    await now.current.onAnswer(answer, e.vin);
                    return answer;
                  }))
              );
            },
            wake: () => now.current.asleep() && now.current.wake(),
          });
      } while (again.current);
    } catch {
      // The next check tries again.
    } finally {
      running.current = false;
    }
  }).current;

  const live = useRef<Live>(undefined);
  const tell = useRef((event: Parameters<Live['send']>[0], payload: object) => live.current?.send(event, payload)).current;

  useEffect(() => {
    if (!options.hasSite) return;
    let ended = false;
    let opening = false;
    const news = () => {
      if (now.current.online) check();
      now.current.onNews();
    };
    const open = async () => {
      if (live.current || opening) return;
      opening = true;
      const site = await now.current.access();
      const line = site && (await openLive(site, news, (m) => now.current.onTerminal(m), () => now.current.onCheck()).catch(() => undefined));
      opening = false;
      if (ended) line?.close();
      else live.current = line;
    };
    let asking = false;
    const show = async () => {
      const car = now.current.car();
      if (!live.current || !car || asking) return;
      const { reading, rpm, speed } = car;
      asking = true;
      // While it moves there is no need to ask the car again.
      const engine = rpm || speed ? 'running' : await car.e.engine().catch(() => 'unknown');
      asking = false;
      const { vin, values, voltage, fuel } = reading;
      tell('live', { vin, at: new Date().toISOString(), values, voltage, fuel, engine });
    };
    const ask = () => {
      if (now.current.online) check();
      open();
    };
    ask();
    const timers = [setInterval(ask, ASK_EVERY_MS), setInterval(show, LIVE_EVERY_MS)];
    return () => {
      ended = true;
      timers.forEach(clearInterval);
      live.current?.close();
      live.current = undefined;
    };
  }, [options.hasSite, check, tell]);

  useEffect(() => {
    if (options.online && options.hasSite) check();
  }, [options.online, options.hasSite, check]);

  return { check, tell };
}
