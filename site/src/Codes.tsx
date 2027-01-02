import { useEffect, useState } from 'react';
import { explainDtc } from '../../src/obd/dtc';
import { readiness, type ReadinessFields } from '../../src/readiness';
import { api } from './api';
import { clock, hasVin, when } from './format';
import { Confirm } from './parts';
import type { Phone } from './phone';
import { REASONS, type CarData, type CodeSpan, type Command, type Live, type Scan } from './types';

const POLL_MS = 3000;

/** Clearing removes these. A permanent code stays until the car itself finds the fault repaired. */
const clearable = (s: Scan) => [...new Set([...s.stored, ...s.pending])];
export const codesOf = (s: Scan) => [...new Set([...s.stored, ...s.pending, ...(s.permanent ?? [])])];
const cameOn = (c: CodeSpan) => (c.notSeenAt ? `აინთო ${when(c.notSeenAt)}-სა და ${when(c.firstSeen)}-ს შორის` : `პირველად ნანახია ${when(c.firstSeen)}, შეიძლება უფრო ადრე აინთო`);

function Code({ code, kinds, span }: { code: string; kinds: string[]; span?: CodeSpan }) {
  const { title, causes, exact } = explainDtc(code);
  return (
    <div className="code">
      <p><b>{code}</b> <span className="dim">{kinds.join(', ')}</span></p>
      <p>{title}</p>
      {span && <p className="since">{cameOn(span)}</p>}
      {!exact && <p className="dim">ამ კოდის ზუსტი განმარტება არ არის.{causes.length ? '' : ' მოძებნეთ კოდი მანქანის მოდელთან ერთად.'}</p>}
      {causes.length > 0 && (
        <details>
          <summary>{exact ? 'სავარაუდო მიზეზები' : 'ამ ჯგუფის ხშირი მიზეზები'}</summary>
          <ul>{causes.map((x) => <li key={x}>{x}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

/** Whether a missing code can be believed, in the app's words. */
function Ready({ scan }: { scan: Scan }) {
  const r = readiness(scan as ReadinessFields);
  return r ? (
    <div className="code">
      <p className={r.doubt ? 'since' : 'ok'}>{r.title}</p>
      {r.why.map((w) => <p key={w} className="dim">{w}</p>)}
    </div>
  ) : null;
}

function ScanView({ scan, spans }: { scan: Scan; spans: CodeSpan[] }) {
  const groups: [string, string[]][] = [['დადასტურებული', scan.stored], ['მოლოდინში', scan.pending], ['მუდმივი', scan.permanent ?? []]];
  return (
    <>
      <p className="dim">
        {when(scan.at)}
        {scan.checkEngine !== undefined && ` · Check Engine ${scan.checkEngine ? 'ანთია' : 'არ ანთია'}`}
      </p>
      {!!scan.milKm && <p>ნათურა ანთია ბოლო {scan.milKm} კმ-ის განმავლობაში.</p>}
      {codesOf(scan).length === 0 && <p className="ok">კოდები არ მოიძებნა</p>}
      {codesOf(scan).map((c) => (
        <Code
          key={c}
          code={c}
          kinds={groups.filter(([, codes]) => codes.includes(c)).map(([name]) => name)}
          span={spans.find((x) => x.code === c && x.firstSeen <= scan.at && (!x.goneAt || x.goneAt > scan.at))}
        />
      ))}
      <Ready scan={scan} />
    </>
  );
}

const STATUS: Record<Command['status'], string> = {
  open: 'ელოდება ტელეფონს',
  expired: 'ვადა გაუვიდა, აპს პასუხი არ დაუბრუნებია',
  cancelled: 'გაუქმდა',
  done: 'წაიშალა',
  refused: 'არ წაიშალა',
  failed: 'წაშლა ვერ დადასტურდა',
};

function outcome(c: Command): string {
  const reason = c.result?.reason && REASONS[c.result.reason];
  const back = c.status === 'done' && c.result?.after ? clearable(c.result.after) : [];
  return [STATUS[c.status], reason, back.length > 0 && `წაშლის შემდეგ ისევ ჩანს: ${back.join(', ')}`].filter(Boolean).join('. ');
}

/** What stands in the way right now, as far as the site can see. */
function obstacle(vin: string, phone?: Phone, live?: Live): string | undefined {
  if (!phone) return live ? undefined : 'ტელეფონი ახლა კავშირზე არ არის. გახსენით აპი, თორემ მოთხოვნას 5 წუთში ვადა გაუვა.';
  if (phone.remoteClear === false) return 'აპში დისტანციური წაშლა გამორთულია. ჩართეთ „დაკავშირების“ გვერდზე.';
  if (phone.terminal !== 'closed') return 'ტერმინალი ღიაა. ჯერ დახურეთ.';
  if (phone.state !== 'connected') return 'ტელეფონი ახლა მანქანასთან დაკავშირებული არ არის. ჩართეთ ანთება და აპში დაელოდეთ კავშირს.';
  return (phone.vin ?? '') === vin ? undefined : 'ტელეფონი ახლა სხვა მანქანასთანაა დაკავშირებული.';
}

/** How long the app has to say that it has begun, and then to finish. */
const BEGIN_MS = 15000;
const FINISH_MS = 60000;

function CheckNow({ phone, scan, check }: { phone: Phone; scan?: Scan; check: () => void }) {
  /** The check that was the last one when this was asked. */
  const [asked, setAsked] = useState<{ before?: string; error?: string }>();
  const [said, setSaid] = useState<{ text: string; good: boolean }>();
  const working = phone.busy === 'scan';
  const found = asked && phone.scan && phone.scan.at > (asked.before ?? '') ? phone.scan : undefined;
  const failed = asked && !working && phone.error !== asked.error ? phone.error : undefined;
  // The app forgets the last failure when it begins, so the same one may come again.
  useEffect(() => {
    if (working) setAsked((a) => a && { ...a, error: undefined });
  }, [working]);
  useEffect(() => {
    if (found) {
      const n = codesOf(found).length;
      setSaid({ text: n ? `შემოწმდა. კოდები: ${n}.` : 'შემოწმდა. კოდები არ მოიძებნა.', good: !n });
    } else if (failed) setSaid({ text: failed, good: false });
    if (found || failed) setAsked(undefined);
  }, [found, failed]);
  useEffect(() => {
    if (!asked) return;
    const t = setTimeout(() => {
      setAsked(undefined);
      setSaid({ text: working ? 'შემოწმება გაჭიანურდა. შედეგი აქ გამოჩნდება, როცა დასრულდება.' : 'აპმა არ უპასუხა. ახალი ვერსია დააყენეთ ან გახსენით აპი და სცადეთ თავიდან.', good: false });
    }, working ? FINISH_MS : BEGIN_MS);
    return () => clearTimeout(t);
  }, [asked, working]);

  const reason = phone.terminal !== 'closed' ? 'ტერმინალი ღიაა. შესამოწმებლად ჯერ დახურეთ.'
    : phone.state !== 'connected' && phone.state !== 'asleep' ? 'ტელეფონი ადაპტერთან დაკავშირებული არ არის.' : undefined;
  return (
    <div className="card">
      <button disabled={!!reason || working || !!asked} onClick={() => { setSaid(undefined); setAsked({ before: phone.scan?.at ?? scan?.at, error: phone.error }); check(); }}>
        {working || asked ? 'მოწმდება…' : 'კოდების შემოწმება ახლა'}
      </button>
      {reason && <p className="dim">{reason}</p>}
      {said && <p className={said.good ? 'ok' : undefined} role="status">{said.text}</p>}
    </div>
  );
}

function Clear({ vin, scan, command, live, phone, poke, reload }: { vin: string; scan: Scan; command?: Command; live?: Live; phone?: Phone; poke: () => void; reload: () => Promise<void> }) {
  const waiting = command?.status === 'open';
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => reload().catch(() => {}), POLL_MS);
    return () => clearInterval(t);
  }, [waiting, reload]);

  const problem = obstacle(vin, phone, live);
  if (waiting) {
    return (
      <div className="card" role="status">
        <h2>წაშლის მოთხოვნა ელოდება ტელეფონს</h2>
        <p>ძალაშია {clock(command.expires)}-მდე. შესრულდება, თუ ტელეფონი მანქანასთანაა, აპი გახსნილია, ადაპტერს უკავშირდება და ინტერნეტი აქვს.</p>
        {problem && <p className="warning">{problem}</p>}
        <button onClick={() => api('DELETE', `commands/${command.id}`).then(reload, reload)}>მოთხოვნის გაუქმება</button>
      </div>
    );
  }
  const codes = clearable(scan);
  // The app would refuse: it could not tell this car from another.
  if (!hasVin(vin)) return codes.length > 0 && <p className="card dim">დისტანციურად ვერ წაიშლება, რადგან ეს მანქანა VIN-ს არ გასცემს. წაშლა აპიდან შეიძლება.</p>;
  return (
    <>
      {command && Date.now() - Date.parse(command.created) < 3600000 && <p className={command.status === 'done' ? 'card ok' : 'card'} role="status">{outcome(command)}</p>}
      {codes.length > 0 && (
        <div className="card">
          {problem && <p className="warning">{problem}</p>}
          {live?.engine === 'running' && <p className="warning">ძრავი ახლა მუშაობს. წასაშლელად გამორთეთ და დატოვეთ მხოლოდ ანთება.</p>}
          {live?.engine === 'unknown' && <p className="dim">აპი ახლა ვერ ადასტურებს, რომ ძრავი გამორთულია. თუ ეს წაშლის დროსაც ასე იქნება, კოდებს არ წაშლის.</p>}
          <Confirm
            label="კოდების დისტანციური წაშლა…"
            yes="წაშლის მოთხოვნა"
            act={async () => {
              await api('POST', 'commands', { vin, codes });
              poke();
              await reload();
            }}
          >
            <p>აპში დისტანციური წაშლა ჩართული უნდა იყოს და აპი გახსნილი.</p>
            <p>წაიშლება: {codes.join(', ')}. ანთება ჩართული უნდა იყოს, ძრავი კი გამორთული: ამას აპი წაშლის წინ თვითონ შეამოწმებს.</p>
            <p>მანქანიდან წაიშლება კოდებთან შენახული მონაცემებიც, რომლებიც ხელოსანს შეიძლება დასჭირდეს. კოდების ისტორია საიტზე დარჩება. თუ მიზეზი არ აღმოიფხვრა, კოდი დაბრუნდება.</p>
            {!!scan.permanent?.length && <p>მუდმივი კოდი ამით არ წაიშლება: მას მანქანა თვითონ მოხსნის, როცა დარწმუნდება, რომ შეკეთდა.</p>}
          </Confirm>
        </div>
      )}
    </>
  );
}

export function Codes({ vin, data, live, phone, poke, check, reload }: { vin: string; data: CarData; live?: Live; phone?: Phone; poke: () => void; check: () => void; reload: () => Promise<void> }) {
  const [last, ...older] = data.scans;
  const gone = data.codes.filter((c) => c.goneAt);
  const closed = data.commands.filter((c) => c.status !== 'open');
  return (
    <>
      <h1>შეცდომის კოდები</h1>
      {phone && (phone.state !== 'connected' || (phone.vin ?? '') === vin) && <CheckNow phone={phone} scan={last} check={check} />}
      {!last && <p className="card">შემოწმება ჯერ არ არის.</p>}
      <div className="pair">
        {last && (
          <div className="column">
            <div className="card">
              <ScanView scan={last} spans={data.codes} />
              {codesOf(last).length > 0 && <p className="dim">მიზეზები სავარაუდოა. ნაწილის შეცვლამდე შემოწმებაა საჭირო.</p>}
            </div>
            <Clear vin={vin} scan={last} command={data.commands[0]} live={live} phone={phone} poke={poke} reload={reload} />
          </div>
        )}
        {(gone.length > 0 || closed.length > 0 || older.length > 0) && (
          <div className="column">
            {gone.length > 0 && (
              <div className="card">
                <h2>ადრინდელი კოდები</h2>
                {gone.map((c) => (
                  <div key={c.firstSeen + c.code} className="code old">
                    <b>{c.code}</b>
                    <p>{explainDtc(c.code).title}</p>
                    <p className="dim">{cameOn(c)}. აღარ ჩანს: {when(c.goneAt!)}.</p>
                  </div>
                ))}
              </div>
            )}
            {closed.length > 0 && (
              <details className="card">
                <summary>წაშლის მოთხოვნები: {closed.length}</summary>
                {closed.map((c) => <p key={c.id}><span className="dim">{when(c.created)} · {c.codes.join(', ')}</span><br />{outcome(c)}</p>)}
              </details>
            )}
            {older.length > 0 && (
              <div className="card">
                <h2>წინა შემოწმებები</h2>
                {older.map((s) => (
                  <details key={s.at}>
                    <summary>{when(s.at)} · კოდები: {codesOf(s).length}</summary>
                    <ScanView scan={s} spans={data.codes} />
                  </details>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
