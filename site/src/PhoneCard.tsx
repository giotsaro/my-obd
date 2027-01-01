import { useState } from 'react';
import { oilWarning } from '../../src/service';
import { clock, duration, when } from './format';
import type { Phone } from './phone';
import { Tile } from './parts';

const STATE = {
  idle: 'ადაპტერი დაკავშირებული არ არის',
  waiting: 'აპი ადაპტერს ელოდება',
  connecting: 'აპი ადაპტერს უკავშირდება…',
  asleep: 'ადაპტერი დაკავშირებულია, მანქანა გამორთულია ან ჯერ არ უპასუხა',
  connected: 'მანქანასთან დაკავშირებულია',
};
const LINK = { wifi: 'Wi-Fi', ble: 'Bluetooth', demo: 'დემო რეჟიმი: მონაცემები გამოგონილია' };
const BUSY = { scan: 'აპი ახლა კოდებს ამოწმებს', clear: 'აპი ახლა კოდებს შლის' };

export function Copy({ text }: { text: string }) {
  const [said, setSaid] = useState('');
  const copy = async () => {
    setSaid(await navigator.clipboard.writeText(text).then(() => 'დაკოპირდა', () => 'ვერ დაკოპირდა'));
    setTimeout(() => setSaid(''), 3000);
  };
  return <button disabled={!text} onClick={copy}>{said || 'კოპირება'}</button>;
}

/** The connection as the app shows it. `sending`: an older app shows the car without telling about itself. */
export function PhoneCard({ phone, sending, here }: { phone?: Phone; sending?: boolean; /** On the terminal's own page. */ here?: boolean }) {
  if (!phone) {
    return sending ? null : <p className="card dim">აპი ახლა კავშირზე არ არის. როცა ტელეფონში ღიაა და ინტერნეტი აქვს, აქ გამოჩნდება, რასაც ის აჩვენებს.</p>;
  }
  const { state, link, adapter, error, report, busy, terminal, savedAt, remoteClear } = phone;
  return (
    <div className="card phone">
      <p className={state === 'connected' || state === 'asleep' ? 'ok' : undefined}>{STATE[state]}</p>
      {(link || adapter) && <p className="dim">{[link && LINK[link], adapter && `ადაპტერი: ${adapter}`].filter(Boolean).join(' · ')}</p>}
      {terminal !== 'closed' && !here && <p>ტერმინალი ღიაა, ამიტომ ჩვეულებრივი მონაცემები ახლა არ მოდის. <a href="#/terminal">ტერმინალი</a></p>}
      {busy && <p>{BUSY[busy]}</p>}
      {error && <p className="error">{error}</p>}
      {report && (
        <details>
          <summary>ადაპტერის ანგარიში</summary>
          <pre className="log" tabIndex={0}>{report}</pre>
          <Copy text={report} />
        </details>
      )}
      {(savedAt || remoteClear !== undefined) && <p className="dim">{[savedAt && `ბოლო ატვირთვა: ${when(savedAt)}`, remoteClear !== undefined && `კოდების დისტანციური წაშლა აპში ${remoteClear ? 'ჩართულია' : 'გამორთულია'}`].filter(Boolean).join(' · ')}</p>}
    </div>
  );
}

const km = (n: number) => `${Math.round(n).toLocaleString('ka')} კმ`;
export function OilWarning({ phone }: { phone: Phone }) {
  const text = oilWarning(phone.oil?.left);
  return text ? <p className="warning">{text}</p> : null;
}
/** Kept by the app only, so it is here while the app is open. */
export function Service({ phone: { mileage, oil } }: { phone: Phone }) {
  if (!mileage && !oil) return null;
  return (
    <div className="card">
      <h2>გარბენი და ზეთი</h2>
      {mileage && <p>გარბენი{mileage.exact ? '' : ' (დაახლ.)'}: {km(mileage.km)}</p>}
      {oil && <p>ზეთი ბოლოს შეიცვალა {km(oil.km)}-ზე, იცვლება ყოველ {km(oil.every)}-ში.{oil.left !== undefined && (oil.left < 0 ? ` გადაცილებულია ${km(-oil.left)}-ით.` : ` დარჩა ${km(oil.left)}.`)}</p>}
    </div>
  );
}

export function Underway({ trip }: { trip: NonNullable<Phone['trip']> }) {
  return (
    <>
      <div>
        <h2>მიმდინარე მგზავრობა</h2>
        <p className="dim">დაიწყო {clock(trip.start)}</p>
      </div>
      <div className="grid">
        <Tile label="მანძილი" value={trip.km.toFixed(1)} unit="კმ" />
        {trip.movingSeconds !== undefined && <Tile label="მოძრაობის დრო" value={duration(trip.movingSeconds)} />}
        <Tile label="მაქსიმალური სიჩქარე" value={trip.maxSpeed.toFixed(0)} unit="კმ/სთ" />
        {trip.litres !== undefined && <Tile label="საწვავი" value={trip.litres.toFixed(1)} unit="ლ" />}
      </div>
    </>
  );
}
