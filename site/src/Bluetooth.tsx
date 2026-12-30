import { useEffect, useRef, useState, type FormEvent } from 'react';
import { QUESTIONS, SERIAL_PORTS } from '../../src/obd/gatt';
import { question as allowed, QUICK, REFUSED } from './phone';

/** Straight from this browser to a Bluetooth LE adapter, to see what it says. The server has no part in it, and nothing is stored. */
type Line = { at: Date; kind: 'out' | 'in' | 'info' | 'error'; text: string };
const MARK = { out: '→', in: '←', info: '·', error: '!' };

const ENDINGS = { CR: '\r', 'CR LF': '\r\n', LF: '\n', არა: '' };
type Ending = keyof typeof ENDINGS;

const CONNECT_MS = 25000;
const READ_MS = 4000;
const WRITE_MS = 8000;
const PAUSE_MS = 1500;
const MAX_LINES = 2000;
const LONGEST = 20;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const within = <T,>(work: Promise<T>, ms: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error(`${ms / 1000} წამში პასუხი არ მოვიდა`)), ms)));
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};
const reason = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));
const two = (n: number, size = 2) => String(n).padStart(size, '0');
const stamp = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${two(d.getMilliseconds(), 3)}`;
/** The same bytes twice: as text, with line ends shown, and in hex. */
function show(bytes: Uint8Array): string {
  if (!bytes.length) return '(ცარიელი)';
  const text = [...bytes].map((b) => (b === 13 ? '\\r' : b === 10 ? '\\n' : b >= 32 && b < 127 ? String.fromCharCode(b) : '·')).join('');
  return `"${text}"   [${[...bytes].map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ')}]`;
}
const bytesOf = (v: DataView) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
const lineOf = (l: Line) => `${stamp(l.at)} ${MARK[l.kind]} ${l.text}`;

const BASE = '-0000-1000-8000-00805f9b34fb';
const long = (uuid: string) => (uuid.length === 4 ? `0000${uuid}${BASE}` : uuid);
const short = (uuid: string) => (uuid.endsWith(BASE) && uuid.startsWith('0000') ? uuid.slice(4, 8) : uuid);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** The page may only touch services named before the choice: device information, battery, and the known serial ports. */
const SERVICES = [...new Set(['180a', '180f', ...SERIAL_PORTS.map((p) => p.service)])].map(long);

type Char = BluetoothRemoteGATTCharacteristic;
const abilities = (c: Char) => (['read', 'write', 'writeWithoutResponse', 'notify', 'indicate'] as const).filter((p) => c.properties[p]).join(', ');

/** An empty line is a question too: it only makes the adapter speak. */
const check = (command: string) => (command.trim() ? allowed(command) : '');

// Kept while the site is open, so that looking at another page does not lose it.
let kept: Line[] = [];

export function Bluetooth() {
  const [lines, setLines] = useState(kept);
  const [state, setState] = useState<'off' | 'connecting' | 'on'>('off');
  const [ports, setPorts] = useState<Char[]>([]);
  const [port, setPort] = useState(0);
  const [ending, setEnding] = useState<Ending>('CR');
  const [confirmed, setConfirmed] = useState(true);
  const [typed, setTyped] = useState('');
  const [refused, setRefused] = useState('');
  const [extra, setExtra] = useState('');
  const [asking, setAsking] = useState(false);
  const [copied, setCopied] = useState('');
  const device = useRef<BluetoothDevice>(undefined);
  /** Goes up when a link ends or a new one begins, so that what belongs to an old one stops. */
  const link = useRef(0);
  /** A browser does one thing at a time on a link. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const box = useRef<HTMLDivElement>(null);
  const history = useRef<string[]>([]);

  const say = (kind: Line['kind'], text: string) => {
    kept = [...kept, { at: new Date(), kind, text }].slice(-MAX_LINES);
    setLines(kept);
  };
  // Follows the end, unless the person has scrolled up to read.
  const follow = useRef(true);
  useEffect(() => {
    if (follow.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines]);

  const end = () => {
    link.current++;
    const d = device.current;
    d?.gatt?.disconnect();
    setPorts([]);
    setAsking(false);
    setState('off');
  };
  useEffect(() => () => end(), []);

  async function open(d: BluetoothDevice) {
    end();
    const mine = link.current;
    const old = () => mine !== link.current;
    device.current = d;
    setState('connecting');
    say('info', `უკავშირდება: ${d.name || 'უსახელო მოწყობილობა'}`);
    d.ongattserverdisconnected = () => {
      if (old()) return;
      say('error', 'კავშირი გაწყდა.');
      end();
    };
    try {
      const server = await within(d.gatt!.connect(), CONNECT_MS);
      if (old()) return;
      say('info', 'დაკავშირებულია. სერვისები:');
      const services = await within(server.getPrimaryServices(), CONNECT_MS);
      const all: Char[] = [];
      for (const s of services) {
        const found = await within(s.getCharacteristics(), CONNECT_MS).catch((e) => {
          say('error', `${short(s.uuid)}: ${reason(e)}`);
          return [];
        });
        if (old()) return;
        say('info', short(s.uuid));
        for (const c of found) say('info', `    ${short(c.uuid)}  (${abilities(c)})`);
        all.push(...found);
      }
      for (const c of all) {
        if (!c.properties.notify && !c.properties.indicate) continue;
        c.oncharacteristicvaluechanged = () => !old() && c.value && say('in', `${show(bytesOf(c.value))}${all.filter((x) => x.properties.notify || x.properties.indicate).length > 1 ? `   ${short(c.uuid)}` : ''}`);
        // An adapter that wants pairing asks for it here, and the person needs time to answer.
        await within(c.startNotifications(), CONNECT_MS).then(
          () => say('info', `ვუსმენ: ${short(c.uuid)}`),
          (e) => say('error', `ვერ ვუსმენ: ${short(c.uuid)}. ${reason(e)}`),
        );
        if (old()) return;
      }
      for (const c of all) {
        // Reading one that also notifies would show up twice.
        if (!c.properties.read || c.properties.notify || c.properties.indicate) continue;
        await within(c.readValue(), READ_MS).then(
          (v) => say('info', `${short(c.uuid)} = ${show(bytesOf(v))}`),
          (e) => say('info', `${short(c.uuid)} არ იკითხება. ${reason(e)}`),
        );
        if (old()) return;
      }
      // Only the known serial ports are written to: elsewhere text could change a setting.
      const writable = all.filter((c) => (c.properties.write || c.properties.writeWithoutResponse) && SERIAL_PORTS.some((p) => long(p.service) === c.service.uuid && long(p.write) === c.uuid));
      setPorts(writable);
      setPort(0);
      setState('on');
      say(writable.length ? 'info' : 'error', writable.length ? 'მზადაა. შეგიძლიათ ბრძანების გაგზავნა.' : 'ნაცნობი პორტი ვერ მოიძებნა, ამიტომ ვერაფერს გავაგზავნი. რასაც ადაპტერი თვითონ იტყვის, აქ გამოჩნდება.');
    } catch (e) {
      if (old()) return;
      say('error', `ვერ დაუკავშირდა. ${reason(e)}`);
      end();
    }
  }

  async function choose() {
    const more = extra.trim().toLowerCase();
    if (more && !UUID.test(more)) return say('error', 'დამატებითი სერვისის UUID არასწორია.');
    try {
      if ((await navigator.bluetooth.getAvailability?.()) === false) return say('error', 'ამ მოწყობილობაზე Bluetooth გამორთულია ან არ არის.');
      // All of them: this adapter may tell neither its name nor its services.
      const d = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: more ? [...SERVICES, more] : SERVICES });
      await open(d);
    } catch (e) {
      if ((e as Error).name === 'NotFoundError') say('info', 'მოწყობილობა არ აგირჩევიათ.');
      else say('error', reason(e));
    }
  }

  /** Resolves to false when nothing more should be sent. */
  function send(command: string, tail: string): Promise<boolean> {
    const mine = link.current;
    const c = ports[port];
    const question = check(command);
    if (!c || question === undefined || question.length + tail.length > LONGEST) return Promise.resolve(false);
    const work = async () => {
      if (mine !== link.current) return false;
      const bytes = new TextEncoder().encode(question + tail);
      if (!bytes.length) return true;
      const acknowledged = c.properties.write && (confirmed || !c.properties.writeWithoutResponse);
      say('out', show(bytes));
      try {
        await within(acknowledged ? c.writeValueWithResponse(bytes) : c.writeValueWithoutResponse(bytes), WRITE_MS);
        if (acknowledged && mine === link.current) say('info', 'ადაპტერმა მიიღო.');
      } catch (e) {
        if (mine === link.current) say('error', `არ გაიგზავნა. ${reason(e)}`);
      }
      return mine === link.current;
    };
    const next = queue.current.then(work, work);
    queue.current = next;
    return next;
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const c = check(typed);
    if (c === undefined || c.length + ENDINGS[ending].length > LONGEST) return setRefused(REFUSED);
    setRefused('');
    if (typed.trim()) history.current = [typed.trim(), ...history.current.filter((x) => x !== typed.trim())];
    setTyped('');
    void send(c, ENDINGS[ending]);
  };

  async function askAll() {
    setAsking(true);
    const mine = link.current;
    say('info', `${QUESTIONS.length} საცდელი კითხვა სხვადასხვა დაბოლოებით:`);
    for (const q of QUESTIONS) {
      const tail = /[\r\n]*$/.exec(q)![0];
      if (!(await send(q, tail))) break;
      await wait(PAUSE_MS);
    }
    if (mine !== link.current) return;
    say('info', 'საცდელი კითხვები დასრულდა. კიდევ ვუსმენ.');
    setAsking(false);
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText([`${new Date().toLocaleDateString('sv')}  ${navigator.userAgent}`, ...kept.map(lineOf)].join('\n'));
      setCopied('დაკოპირდა');
    } catch {
      getSelection()?.selectAllChildren(box.current!);
      setCopied('მონიშნულია, დააკოპირეთ');
    }
    setTimeout(() => setCopied(''), 3000);
  };

  if (!('bluetooth' in navigator)) {
    return (
      <>
        <h1>პირდაპირ Bluetooth-ით</h1>
      <a href="#/terminal">ტერმინალი ტელეფონის გავლით</a>
        <div className="card">
          <p>ამ ბრაუზერს Bluetooth-ადაპტერთან დაკავშირება არ შეუძლია. iPhone-ზე ეს არც Safari-ში მუშაობს და არც Chrome-ში.</p>
          <p>გახსენით ეს გვერდი Chrome-ში ან Edge-ში, Bluetooth-იან კომპიუტერზე ან Android-ის ტელეფონზე.</p>
        </div>
      </>
    );
  }
  const ready = state === 'on' && ports.length > 0;
  const c = ports[port];
  return (
    <>
      <h1>პირდაპირ Bluetooth-ით</h1>
      <a href="#/terminal">ტერმინალი ტელეფონის გავლით</a>
      <div className="terminal">
        <div className="column">
          <div className="card">
            <h2>Bluetooth-ადაპტერი</h2>
            {state === 'off' ? (
              <>
                <button className="primary" onClick={choose}>ადაპტერის არჩევა</button>
                {device.current && <button onClick={() => open(device.current!)}>ხელახლა: {device.current.name || 'უსახელო'}</button>}
                <p className="dim">სიაში ყველა ახლომდებარე მოწყობილობა ჩანს. SAVY შეიძლება უსახელოდ ან გრძელი კოდით გამოჩნდეს. თუ აპი უკვე უკავშირდება ადაპტერს, ჯერ იქ გათიშეთ.</p>
                <details>
                  <summary>დამატებითი სერვისი</summary>
                  <input aria-label="სერვისის UUID" placeholder="UUID" value={extra} onChange={(e) => setExtra(e.target.value)} autoCapitalize="off" spellCheck={false} />
                </details>
              </>
            ) : (
              <>
                <p className={state === 'on' ? 'ok' : 'dim'}>{state === 'on' ? 'დაკავშირებულია' : 'უკავშირდება…'}{device.current?.name && `: ${device.current.name}`}</p>
                <button onClick={() => { say('info', 'კავშირი დასრულდა.'); end(); }}>გათიშვა</button>
              </>
            )}
          </div>
          <div className="card">
            <h2>კითხვები</h2>
            <button disabled={!ready || asking} onClick={askAll}>{asking ? 'იგზავნება…' : 'ყველა საცდელი კითხვა'}</button>
            <div className="chips">
              {QUICK.map(([q, what]) => <button key={q} disabled={!ready || asking} title={what} onClick={() => void send(q, ENDINGS[ending])}>{q} <small>{what}</small></button>)}
            </div>
            <p className="dim">მხოლოდ კითხვადი ბრძანებები იგზავნება. კოდების წაშლა, მანქანაში ჩაწერა და ადაპტერის პარამეტრების შეცვლა აქედან შეუძლებელია.</p>
          </div>
          <div className="card">
            <h2>გაგზავნის წესი</h2>
            <label>ხაზის დაბოლოება
              <select value={ending} onChange={(e) => setEnding(e.target.value as Ending)}>{Object.keys(ENDINGS).map((k) => <option key={k}>{k}</option>)}</select>
            </label>
            {ports.length > 1 && (
              <label>პორტი
                <select value={port} onChange={(e) => setPort(Number(e.target.value))}>{ports.map((p, i) => <option key={p.uuid} value={i}>{short(p.uuid)}</option>)}</select>
              </label>
            )}
            <label className="check">
              <input type="checkbox" checked={c && !c.properties.write ? false : c && !c.properties.writeWithoutResponse ? true : confirmed} disabled={!!c && !(c.properties.write && c.properties.writeWithoutResponse)} onChange={() => setConfirmed(!confirmed)} />
              მიღების დადასტურებით
            </label>
          </div>
        </div>
        <div className="card console">
          <div className="top">
            <h2>ჟურნალი</h2>
            <div className="chips">
              <button disabled={!lines.length} onClick={copy}>{copied || 'კოპირება'}</button>
              <button disabled={!lines.length} onClick={() => { kept = []; setLines(kept); }}>გასუფთავება</button>
            </div>
          </div>
          <div className="log" ref={box} role="log" tabIndex={0} aria-label="ჟურნალი" onScroll={(e) => { const b = e.currentTarget; follow.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40; }}>
            {!lines.length && <p className="dim">აქ გამოჩნდება, რა გაიგზავნა (→) და რა მოვიდა (←).</p>}
            {lines.map((l, i) => <p key={i} className={l.kind}>{lineOf(l)}</p>)}
          </div>
          <form onSubmit={submit}>
            <input
              aria-label="ბრძანება" placeholder={ready ? 'მაგალითად ATI' : 'ჯერ დაუკავშირდით ადაპტერს'} value={typed} disabled={!ready || asking} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false}
              onChange={(e) => { setTyped(e.target.value); setRefused(''); }}
              onKeyDown={(e) => { if (e.key === 'ArrowUp' && history.current.length) { e.preventDefault(); setTyped(history.current[(history.current.indexOf(typed) + 1) % history.current.length]); } }}
            />
            <button className="primary" disabled={!ready || asking}>გაგზავნა</button>
          </form>
          {refused && <p className="error" role="alert">{refused}</p>}
        </div>
      </div>
    </>
  );
}
