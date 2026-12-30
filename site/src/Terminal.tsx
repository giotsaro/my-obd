import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Copy, PhoneCard } from './PhoneCard';
import { question, QUICK, REFUSED, type Phone, type ToTerminal } from './phone';

/** How long the phone has to say that it is opening the terminal. */
const OPEN_MS = 15000;

/** Commands go to the app in the phone, which asks the adapter and sends back exactly what it says. */
export function Terminal({ phone, sending, log, clearLog, tell }: { phone?: Phone; sending: boolean; log: string; clearLog: () => void; tell: (m: ToTerminal) => void }) {
  const [typed, setTyped] = useState('');
  const [lineFeed, setLineFeed] = useState(false);
  const [problem, setProblem] = useState('');
  const [asked, setAsked] = useState(false);
  const history = useRef<string[]>([]);
  const box = useRef<HTMLDivElement>(null);
  // Follows the end, unless the person has scrolled up to read.
  const follow = useRef(true);
  useEffect(() => {
    if (follow.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [log]);

  const state = phone?.terminal ?? 'closed';
  useEffect(() => {
    if (state !== 'closed') setAsked(false);
  }, [state]);
  useEffect(() => {
    if (!asked) return;
    const t = setTimeout(() => {
      setAsked(false);
      setProblem('ტელეფონმა არ უპასუხა. გახსენით აპი და სცადეთ თავიდან.');
    }, OPEN_MS);
    return () => clearTimeout(t);
  }, [asked]);
  // The adapter goes back to its normal work when the page is left.
  const last = useRef({ state, tell });
  last.current = { state, tell };
  useEffect(() => () => {
    if (last.current.state !== 'closed') last.current.tell({ do: 'close' });
  }, []);

  const ready = state === 'open';
  const send = (text: string) => {
    const cmd = question(text);
    setProblem(cmd ? '' : REFUSED);
    if (!cmd || !ready) return;
    history.current = [cmd, ...history.current.filter((x) => x !== cmd)];
    follow.current = true;
    tell({ do: 'send', cmd, ...(lineFeed && { lineFeed }) });
    setTyped('');
  };
  return (
    <>
      <h1>ტერმინალი</h1>
      <div className="terminal">
        <div className="column">
          <PhoneCard phone={phone} here />
          <div className="card">
            {!phone && sending && <p>ტელეფონში აპის ძველი ვერსიაა: ის მანქანას აჩვენებს, ტერმინალი კი ახალ ვერსიას სჭირდება.</p>}
            {state === 'closed' ? (
              <button className="primary" disabled={!phone || asked} onClick={() => { setProblem(''); setAsked(true); tell({ do: 'open' }); }}>{asked ? 'იხსნება…' : 'ტერმინალის გახსნა'}</button>
            ) : (
              <button onClick={() => tell({ do: 'close' })}>{ready ? 'ტერმინალის დახურვა' : 'იხსნება… გაუქმება'}</button>
            )}
            <p className="dim">ბრძანება ტელეფონის გავლით მიდის ადაპტერამდე. აპი ტელეფონში ღია უნდა იყოს. სანამ ტერმინალი ღიაა, მანქანის ჩვეულებრივი მონაცემები არ მოდის.</p>
          </div>
          <div className="card">
            <label className="check"><input type="checkbox" checked={lineFeed} onChange={() => setLineFeed(!lineFeed)} />ბოლოში CR+LF, მხოლოდ CR-ის ნაცვლად</label>
            <p className="dim">მხოლოდ წამკითხველი ბრძანებები იგზავნება: ამას საიტიც ამოწმებს და აპიც.</p>
          </div>
          <a className="button" href="#/bluetooth">კომპიუტერიდან პირდაპირ Bluetooth-ით</a>
        </div>
        <div className="card console">
          <div className="top">
            <h2>პასუხები</h2>
            <div className="chips">
              <Copy text={log} />
              <button disabled={!log} onClick={clearLog}>გასუფთავება</button>
            </div>
          </div>
          <div className="log" ref={box} role="log" tabIndex={0} aria-label="პასუხები" onScroll={(e) => { const b = e.currentTarget; follow.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40; }}>
            {log ? log.split('\n').map((l, i) => <p key={i} className={l.startsWith('→') ? 'out' : l.startsWith('[') ? 'info' : undefined}>{l || ' '}</p>) : <p className="dim">აქ გამოჩნდება ადაპტერის პასუხები, ზუსტად ისე, როგორც მოვიდა.</p>}
          </div>
          <div className="chips">
            {QUICK.map(([q, what]) => <button key={q} disabled={!ready} onClick={() => send(q)}>{q} <small>{what}</small></button>)}
          </div>
          <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (typed.trim()) send(typed); }}>
            <input
              aria-label="ბრძანება" placeholder={ready ? 'მაგალითად 010C' : 'ჯერ გახსენით ტერმინალი'} value={typed} disabled={!ready} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false}
              onChange={(e) => { setTyped(e.target.value); setProblem(''); }}
              onKeyDown={(e) => { if (e.key === 'ArrowUp' && history.current.length) { e.preventDefault(); setTyped(history.current[(history.current.indexOf(typed) + 1) % history.current.length]); } }}
            />
            <button className="primary" disabled={!ready || !typed.trim()}>გაგზავნა</button>
          </form>
          {problem && <p className="error" role="alert">{problem}</p>}
        </div>
      </div>
    </>
  );
}
