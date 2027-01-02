import { useState } from 'react';
import { Share, Text, View } from 'react-native';
import { explainDtc } from '../obd/dtc';
import type { CodeEvent } from '../codeLog';
import type { SavedScan } from '../history';
import { PIDS } from '../obd/pids';
import { readiness } from '../readiness';
import { Button, Fold, formatTime, Link, s } from './ui';

/** The app can only know when it looked, not the moment itself. */
function since({ firstSeen, notSeenAt }: CodeEvent) {
  if (!notSeenAt) return `აპმა პირველად ნახა: ${formatTime(firstSeen)}. როდის გაჩნდა, უცნობია.`;
  const close = Date.parse(firstSeen) - Date.parse(notSeenAt) < 10 * 60000;
  return close ? `გაჩნდა: ${formatTime(firstSeen)}` : `გაჩნდა ამ დროს შორის: ${formatTime(notSeenAt)} და ${formatTime(firstSeen)}`;
}

export function Scan({ scan, eventOf }: { scan: SavedScan; /** When a code came on, for the latest scan. */ eventOf?: (code: string) => CodeEvent | undefined }) {
  const groups: [string, string[]][] = [
    ['დადასტურებული', scan.stored],
    ['მოლოდინში', scan.pending],
    ['მუდმივი', scan.permanent ?? []],
  ];
  const found = groups.filter(([, codes]) => codes.length);
  const when = formatTime(scan.at);
  const ready = readiness(scan);
  const report = [
    `OBD შემოწმება, ${when}`,
    `VIN: ${scan.vin ?? '–'}`,
    ...(found.length ? found.flatMap(([name, codes]) => [`${name}:`, ...codes.flatMap(reportLines)]) : ['კოდები არ მოიძებნა']),
    ...(ready ? ['', `შემოწმება ყიდვისას: ${ready.title}`, ...ready.why] : []),
  ].join('\n');
  return (
    <>
      <Text style={s.dim}>
        {when}
        {scan.checkEngine !== undefined && ` · Check Engine ${scan.checkEngine ? 'ანთია' : 'არ ანთია'}`}
      </Text>
      {scan.checkEngine && (!!scan.milKm || !!scan.milMinutes) && (
        <Text style={s.dim}>
          მანქანის მონაცემით, ნათურა ანთია ბოლო {[scan.milKm !== undefined && `${scan.milKm} კმ`, scan.milMinutes !== undefined && `მუშაობის ${scan.milMinutes} წუთი`].filter(Boolean).join(', ')}.
        </Text>
      )}
      {!found.length && <Text style={s.ok}>კოდები არ მოიძებნა</Text>}
      {found.map(([name, codes]) => (
        <View key={name} style={s.group}>
          <Text style={s.dim}>{name}</Text>
          {codes.map((c) => (
            <Code key={c} code={c} alone={found.flatMap(([, x]) => x).length === 1} event={codes === scan.stored ? eventOf?.(c) : undefined} />
          ))}
        </View>
      ))}
      {scan.freezeFrame && (
        <Text style={s.dim}>
          {scan.freezeFrame.code} შენახვისას: {PIDS.filter((p) => scan.freezeFrame!.values[p.pid] !== undefined).map((p) => `${p.label} ${Math.round(scan.freezeFrame!.values[p.pid])} ${p.unit}`).join(', ')}
        </Text>
      )}
      {found.length > 0 && <Text style={s.dim}>მიზეზები სავარაუდოა. ნაწილის შეცვლამდე შემოწმებაა საჭირო.</Text>}
      <Button label="გაზიარება" onPress={() => Share.share({ message: report }).catch(() => {})} />
    </>
  );
}

/** For someone about to buy the car: no codes means little if they were cleared yesterday. */
export function UsedCar({ scan }: { scan: SavedScan }) {
  const r = readiness(scan);
  if (!r) return null;
  return (
    <Fold title="შემოწმება ყიდვისას" state={r.title} good={!r.doubt} open={r.doubt}>
      {r.why.map((x) => <Text key={x} style={s.text}>{x}</Text>)}
      <Text style={s.dim}>
        {r.doubt
          ? 'ასე ჩანს მაშინაც, თუ აკუმულატორი მოხსნეს ან კოდები თქვენ წაშალეთ. ყიდვამდე მანქანა სხვადასხვა სიჩქარით ატარეთ და კოდები თავიდან წაიკითხეთ.'
          : 'ეს ძრავისა და გამონაბოლქვის სისტემას ეხება. აირბაგს, ABS-ს და ძარას ეს შემოწმება არ ხედავს.'}
      </Text>
    </Fold>
  );
}

export function OldScan({ scan }: { scan: SavedScan }) {
  const [open, setOpen] = useState(false);
  if (open) return <Scan scan={scan} />;
  const codes = scan.stored.length + scan.pending.length + (scan.permanent?.length ?? 0);
  return <Button label={`${formatTime(scan.at)} · კოდები: ${codes}`} onPress={() => setOpen(true)} />;
}

export function Clear({ busy, onConfirm }: { busy: boolean; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <Button label="კოდების წაშლა…" disabled={busy} onPress={() => setAsking(true)} />;
  return (
    <View style={s.group}>
      <Text style={s.text}>
        წაიშლება კოდებიც და მათთან შენახული მონაცემებიც, რომლებიც ხელოსანს შეიძლება დასჭირდეს. მიზეზი თუ არ აღმოიფხვრა, კოდი დაბრუნდება. ძრავი გამორთული უნდა იყოს, ანთება კი ჩართული.
      </Text>
      <Button danger label="წაშლა" disabled={busy} onPress={() => { setAsking(false); onConfirm(); }} />
      <Button label="გაუქმება" onPress={() => setAsking(false)} />
    </View>
  );
}

function reportLines(code: string): string[] {
  const { title, causes, exact } = explainDtc(code);
  return [`${code} – ${title}`, ...(causes.length ? [exact ? '  სავარაუდო მიზეზები:' : '  ამ ჯგუფის ხშირი მიზეზები:', ...causes.map((x) => `  • ${x}`)] : [])];
}

function Code({ code, event, alone }: { code: string; event?: CodeEvent; alone: boolean }) {
  const [open, setOpen] = useState(alone);
  const { title, causes, exact } = explainDtc(code);
  return (
    <View style={s.codeBox}>
      <Text style={s.code} selectable>{code}</Text>
      <Text style={s.text}>{title}</Text>
      {event && <Text style={s.dim}>{since(event)}</Text>}
      {!open && causes.length > 0 && <Link label="სავარაუდო მიზეზები" onPress={() => setOpen(true)} />}
      {!exact && <Text style={s.dim}>ამ კოდის ზუსტი განმარტება აპში არ არის.{causes.length ? '' : ' მნიშვნელობა მარკაზეა დამოკიდებული: მოძებნეთ კოდი მანქანის მოდელთან ერთად.'}</Text>}
      {open && causes.length > 0 && <Text style={s.dim}>{exact ? 'სავარაუდო მიზეზები:' : 'ამ ჯგუფის ხშირი მიზეზები:'}</Text>}
      {open && causes.map((x) => <Text key={x} style={s.text}>• {x}</Text>)}
    </View>
  );
}
