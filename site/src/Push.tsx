import { useEffect, useState } from 'react';
import { api } from './api';

const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const iPhone = /iPhone|iPad/.test(navigator.userAgent) || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1);
const bytes = (base64: string) => Uint8Array.from(atob(base64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const same = (a: ArrayBuffer | null, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);

/** Notices about a new code, a weak battery and the oil, switched on for each device by itself. */
export function Push() {
  const [ready, setReady] = useState<{ worker: ServiceWorkerRegistration; key: Uint8Array<ArrayBuffer> }>();
  const [on, setOn] = useState<PushSubscription | null>();
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!supported) return;
    (async () => {
      const { key } = await api<{ key: string }>('GET', 'push');
      await navigator.serviceWorker.register('/sw.js');
      const worker = await navigator.serviceWorker.ready;
      const now = await worker.pushManager.getSubscription();
      // One made before the site's key was changed gets nothing any more.
      const good = now && same(now.options.applicationServerKey, bytes(key)) ? now : null;
      if (now && !good) await now.unsubscribe();
      if (good) await api('POST', 'push', good.toJSON());
      setReady({ worker, key: bytes(key) });
      setOn(good);
    })().catch((e: Error) => setSaid(e.message));
  }, []);

  const act = (work: () => Promise<string>) => async () => {
    setBusy(true);
    setSaid('');
    setSaid(await work().catch((e: Error) => e.message || 'ვერ მოხერხდა.'));
    setBusy(false);
  };
  const start = act(async () => {
    // First of all: an iPhone only asks in direct answer to a tap.
    if ((await Notification.requestPermission()) !== 'granted') return 'შეტყობინებები დაბლოკილია. ჩართეთ ტელეფონის ან ბრაუზერის პარამეტრებში.';
    const s = await ready!.worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: ready!.key });
    await api('POST', 'push', s.toJSON());
    setOn(s);
    return '';
  });
  const test = act(async () => ((await api<{ sent: number }>('POST', 'push/test', { endpoint: on!.endpoint })).sent ? 'გაიგზავნა. რამდენიმე წამში უნდა გამოჩნდეს.' : 'ვერ გაიგზავნა. გამორთეთ და თავიდან ჩართეთ.'));
  const stop = act(async () => {
    await api('DELETE', 'push', { endpoint: on!.endpoint });
    await on!.unsubscribe();
    setOn(null);
    return '';
  });

  return (
    <div className="card">
      <h2>შეტყობინებები</h2>
      <p>ახალი შეცდომის კოდი, სუსტი აკუმულატორი და ზეთის შეცვლის ვადა. შეტყობინება მოდის, როცა აპი მონაცემებს ატვირთავს.</p>
      {!supported ? (
        iPhone ? (
          <ol>
            <li>Safari-ში გახსენით ეს საიტი და დააჭირეთ გაზიარების ღილაკს.</li>
            <li>აირჩიეთ „Add to Home Screen“ („მთავარ ეკრანზე დამატება“).</li>
            <li>საიტი ახალი ხატულით გახსენით, შედით გასაღებით და შეტყობინებები აქ ჩართეთ.</li>
          </ol>
        ) : <p className="dim">ამ ბრაუზერს შეტყობინებები არ შეუძლია.</p>
      ) : on ? (
        <>
          <p className="ok">ამ მოწყობილობაზე ჩართულია</p>
          <button disabled={busy} onClick={test}>სატესტო შეტყობინება</button>
          <button disabled={busy} onClick={stop}>გამორთვა</button>
        </>
      ) : <button className="primary" disabled={busy || !ready} onClick={start}>ამ მოწყობილობაზე ჩართვა</button>}
      {said && <p role="status">{said}</p>}
    </div>
  );
}
