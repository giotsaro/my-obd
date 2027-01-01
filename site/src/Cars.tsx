import { dayOf, hasVin, when } from './format';
import { codesOf } from './Codes';
import type { Listed } from './types';

const km = (n: number) => `${Math.round(n).toLocaleString('ka')} კმ`;

/** Every car that has been connected, the last one first. `now`: the one the phone is connected to. */
export function Cars({ cars, now, name, open }: { cars: Listed[]; now: (vin: string) => boolean; name: (c: Listed) => string; open: (vin: string) => void }) {
  return (
    <>
      <h1>მანქანები</h1>
      {!cars.length && <p className="card">ჯერ არცერთი მანქანა არ დაკავშირებულა. ადაპტერი შეაერთეთ მანქანაში და გახსენით აპი: მანქანა აქ თავისით გამოჩნდება.</p>}
      <div className="options">
        {cars.map((c) => {
          const codes = c.scan && codesOf(c.scan).length;
          return (
            <button key={c.vin} className="card trip car" onClick={() => open(c.vin)}>
              <strong>{name(c)}</strong>
              {now(c.vin) && <span className="ok">ახლა დაკავშირებულია</span>}
              {hasVin(c.vin) && <span className="dim">VIN: {c.vin}</span>}
              {c.last && <span>ბოლოს დაკავშირებული: {when(c.last)}</span>}
              {c.first && <span>პირველად: {dayOf(new Date(c.first))}</span>}
              {!!c.trips && <span>მგზავრობა: {c.trips} · {km(c.km ?? 0)}</span>}
              {codes !== undefined && <span className={codes ? 'bad' : 'ok'}>{codes ? `შეცდომის კოდები: ${codes}` : 'კოდები არ არის'}</span>}
              {c.mileage !== undefined && <span>გარბენი: {km(c.mileage)}</span>}
            </button>
          );
        })}
      </div>
    </>
  );
}
