import { useState } from 'react';
import { api } from './api';
import { clock, dayOf, kmh, tripSeconds } from './format';
import type { Car, Trip } from './types';

type Rec = { vin: string; kind: string; id: string; until: string; data: unknown };
type Part = { records: Rec[]; commands: unknown[]; next: string[] | null };

async function everything() {
  const records: Rec[] = [];
  let commands: unknown[] = [];
  let next: string[] | null = null;
  do {
    const p: Part = await api<Part>('POST', 'backup', { after: next });
    records.push(...p.records);
    if (!next) commands = p.commands;
    next = p.next;
  } while (next);
  return { records, commands };
}

/** Text that a spreadsheet must not take for a formula. */
const cell = (v: string | number) => (typeof v === 'number' ? String(v) : `"${v.replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`);
/** The trips of all cars, for a spreadsheet. */
export function tripsTable(records: Rec[]): string {
  const names = new Map(records.filter((r) => r.kind === 'car').map((r) => [r.vin, Object.values(r.data as Car).join(' ')]));
  const rows = records.filter((r) => r.kind === 'trip').sort((a, b) => (a.id < b.id ? 1 : -1)).map((r) => {
    const t = r.data as Trip;
    const s = tripSeconds(t);
    return [names.get(r.vin) ?? '', r.vin, dayOf(new Date(t.id)), clock(t.id), clock(t.end), Number(t.km.toFixed(1)), Math.round(s / 60), Math.round(kmh(t.km, s)), Math.round(t.maxSpeed), t.litres === undefined ? '' : Number(t.litres.toFixed(2)), t.stops.length];
  });
  const head = ['მანქანა', 'VIN', 'თარიღი', 'დასაწყისი', 'დასასრული', 'კმ', 'წუთი', 'საშუალო კმ/სთ', 'მაქს. კმ/სთ', 'საწვავი, ლ', 'გაჩერება'];
  // The mark at the start makes Excel read it as UTF-8.
  return `\ufeff${[head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

function save(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function Backup() {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const get = (table: boolean) => async () => {
    setBusy(true);
    setSaid('');
    try {
      const all = await everything();
      const day = new Date().toLocaleDateString('sv');
      if (table) save(`my-obd-trips-${day}.csv`, 'text/csv;charset=utf-8', tripsTable(all.records));
      else save(`my-obd-${day}.json`, 'application/json', JSON.stringify({ version: 1, made: new Date().toISOString(), ...all }));
      setSaid('ფაილი მზადაა.');
    } catch (e) {
      setSaid((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <div className="card">
      <h2>სარეზერვო ასლი</h2>
      <p>ყველა მანქანის ყველა შენახული მონაცემი ერთ ფაილად. ბაზას ავტომატური ასლი არ აქვს, ამიტომ დროდადრო ჩამოტვირთეთ.</p>
      <button disabled={busy} onClick={get(false)}>{busy ? 'მზადდება…' : 'ყველაფრის ჩამოტვირთვა'}</button>
      <button disabled={busy} onClick={get(true)}>მგზავრობების ცხრილი (CSV)</button>
      {said && <p role="status">{said}</p>}
    </div>
  );
}
