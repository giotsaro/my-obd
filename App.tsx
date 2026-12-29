import { useKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { explainDtc } from './src/obd/dtc';
import { PIDS, type Pid } from './src/obd/pids';
import { useObd, type SavedCar, type SavedScan } from './src/useObd';
import { useVehicle } from './src/useVehicle';
import { vehicleName } from './src/vehicle';

const C = { bg: '#0E1116', card: '#181D25', line: '#2A313C', text: '#F2F4F7', dim: '#9BA5B4', accent: '#4DA3FF', red: '#FF6B61', green: '#4CC38A' };
const formatTime = (iso: string) => new Date(iso).toLocaleString('ka-GE');
const INTERNET_TEST_URL = 'https://www.apple.com/library/test/success.html';
const INTERNET_TIMEOUT_MS = 6000;

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <SafeAreaView style={s.screen}>
        <Main />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function Main() {
  const obd = useObd();
  const connected = obd.status === 'connected';
  // Off line, everything shown belongs to the last real car, never to demo mode.
  const shownVin = connected ? obd.car?.vin : obd.lastCar?.vin;
  const history = connected && obd.demo ? [] : obd.scans.filter((x) => x.vin === shownVin);
  const lastScan = connected ? (obd.scan ?? history[0]) : history[0];

  return (
    <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <Text style={s.title}>ჩემი OBD</Text>
      {obd.error && <Text style={s.error} accessibilityRole="alert">{obd.error}</Text>}

      {connected ? (
        <>
          <KeepAwake />
          <View style={s.card}>
            <Text style={s.ok}>{obd.demo ? 'დემო რეჟიმი: მონაცემები გამოგონილია' : 'დაკავშირებულია'}</Text>
            <Car vin={obd.car?.vin} demo={obd.demo} />
            <Text style={s.dim} selectable>VIN: {obd.car?.vin ?? 'მანქანა არ გასცემს'}</Text>
            <Text style={s.dim}>{obd.car?.adapter} · აკუმულატორი {obd.voltage?.toFixed(1) ?? '–'} V</Text>
            <Button label="გათიშვა" onPress={obd.disconnect} />
          </View>
          <Readings pids={obd.car?.pids ?? []} values={obd.values} />
        </>
      ) : (
        <>
          <Connect obd={obd} />
          {obd.lastCar && obd.status === 'idle' && <LastCar car={obd.lastCar} />}
        </>
      )}

      {(connected || lastScan) && (
        <View style={s.card}>
          <Text style={s.heading}>შეცდომის კოდები</Text>
          {connected && (
            <Button primary label={obd.busy === 'scan' ? 'იკითხება…' : 'კოდების წაკითხვა'} disabled={!!obd.busy} onPress={() => obd.act('scan')} />
          )}
          {lastScan && <Scan scan={lastScan} />}
          {history.filter((x) => x.at !== lastScan?.at).map((x) => <OldScan key={x.at} scan={x} />)}
          {connected && obd.scan && obd.scan.stored.length + obd.scan.pending.length > 0 && (
            <Clear busy={!!obd.busy} onConfirm={() => obd.act('clear')} />
          )}
        </View>
      )}
      <Internet />
    </ScrollView>
  );
}

function Readings({ pids, values }: { pids: Pid[]; values: Record<number, number | undefined> }) {
  return (
    <View style={s.grid}>
      {pids.map((p) => (
        <View key={p.pid} style={s.tile}>
          <Text style={s.dim}>{p.label}</Text>
          <Text style={s.value}>
            {values[p.pid]?.toFixed(p.digits) ?? '–'} <Text style={s.unit}>{p.unit}</Text>
          </Text>
        </View>
      ))}
    </View>
  );
}

/** The saved car, shown while no adapter is connected. */
function LastCar({ car }: { car: SavedCar }) {
  return (
    <>
      <View style={s.card}>
        <Text style={s.dim}>ბოლო მანქანა · {formatTime(car.at)}</Text>
        <Car vin={car.vin} demo={false} />
        <Text style={s.dim} selectable>VIN: {car.vin ?? 'მანქანა არ გასცემს'}</Text>
        {car.voltage !== undefined && <Text style={s.dim}>აკუმულატორი {car.voltage.toFixed(1)} V</Text>}
        <Text style={s.dim}>ქვემოთ შენახული მონაცემებია, არა მიმდინარე.</Text>
      </View>
      <Readings pids={PIDS.filter((p) => p.pid in car.values)} values={car.values} />
    </>
  );
}

function reportLines(code: string): string[] {
  const { title, causes, exact } = explainDtc(code);
  return [`${code} – ${title}`, ...(causes.length ? [exact ? '  სავარაუდო მიზეზები:' : '  ამ ჯგუფის ხშირი მიზეზები:', ...causes.map((x) => `  • ${x}`)] : [])];
}

function Code({ code }: { code: string }) {
  const { title, causes, exact } = explainDtc(code);
  return (
    <View style={s.codeBox}>
      <Text style={s.code} selectable>{code}</Text>
      <Text style={s.text}>{title}</Text>
      {!exact && <Text style={s.dim}>ამ კოდის ზუსტი განმარტება აპში არ არის.{causes.length ? '' : ' მნიშვნელობა მარკაზეა დამოკიდებული: მოძებნეთ კოდი მანქანის მოდელთან ერთად.'}</Text>}
      {causes.length > 0 && <Text style={s.dim}>{exact ? 'სავარაუდო მიზეზები:' : 'ამ ჯგუფის ხშირი მიზეზები:'}</Text>}
      {causes.map((x) => <Text key={x} style={s.text}>• {x}</Text>)}
    </View>
  );
}

function OldScan({ scan }: { scan: SavedScan }) {
  const [open, setOpen] = useState(false);
  if (open) return <Scan scan={scan} />;
  const codes = scan.stored.length + scan.pending.length + (scan.permanent?.length ?? 0);
  return <Button label={`${formatTime(scan.at)} · კოდები: ${codes}`} onPress={() => setOpen(true)} />;
}

function Car({ vin, demo }: { vin?: string; demo: boolean }) {
  const { state, vehicle, retry, save } = useVehicle(vin, demo);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState(false);
  if (state === 'searching') return <Text style={s.dim}>მანქანის მოდელი იძებნება…</Text>;
  if (state === 'found' && vehicle && !editing) {
    return (
      <>
        <Text style={s.heading}>{vehicleName(vehicle)}</Text>
        {!demo && <Button label="სახელის შესწორება" onPress={() => { setName(vehicleName(vehicle)); setEditing(true); }} />}
      </>
    );
  }
  return (
    <View style={s.group}>
      {vehicle && <Text style={s.heading}>{vehicleName(vehicle)}</Text>}
      {!editing && (
        <Text style={s.text}>
          {state === 'offline'
            ? 'VIN შენახულია. მოდელს აპი თავისით იპოვის, როცა ინტერნეტი იქნება. შეგიძლიათ ხელითაც ჩაწეროთ.'
            : state === 'none'
              ? 'მანქანა VIN-ს არ გასცემს. მარკა და მოდელი ჩაწერეთ ხელით.'
              : 'ზუსტი მოდელი ბაზაში ვერ მოიძებნა. ჩაწერეთ ხელით.'}
        </Text>
      )}
      <TextInput style={s.input} value={name} onChangeText={setName} accessibilityLabel="მარკა და მოდელი" placeholder="მარკა და მოდელი" placeholderTextColor={C.dim} />
      <Button label="შენახვა" disabled={!name.trim()} onPress={() => { save(name); setEditing(false); }} />
      {state === 'offline' && <Button label="თავიდან ცდა" onPress={retry} />}
    </View>
  );
}

function KeepAwake() {
  useKeepAwake();
  return null;
}

function Connect({ obd }: { obd: ReturnType<typeof useObd> }) {
  const { settings, setSettings } = obd;
  if (obd.status === 'connecting') {
    return (
      <View style={s.card}>
        <ActivityIndicator color={C.accent} />
        <Text style={s.dim}>უკავშირდება… პირველ ჯერზე შეიძლება ნახევარი წუთი დასჭირდეს.</Text>
        <Button label="გაუქმება" onPress={obd.disconnect} />
      </View>
    );
  }
  return (
    <View style={s.card}>
      <Text style={s.text}>1. შეაერთეთ ადაპტერი და ჩართეთ ანთება.</Text>
      <Text style={s.text}>2. iPhone-ის პარამეტრებში აირჩიეთ ადაპტერის Wi-Fi.</Text>
      <Text style={s.text}>3. დაბრუნდით აქ და დააჭირეთ „დაკავშირებას“.</Text>
      <View style={s.row}>
        <View style={s.host}>
          <Text style={s.dim}>IP მისამართი</Text>
          <TextInput style={s.input} value={settings.host} onChangeText={(host) => setSettings({ ...settings, host })} accessibilityLabel="IP მისამართი" autoCapitalize="none" autoCorrect={false} keyboardType="numbers-and-punctuation" />
        </View>
        <View style={s.port}>
          <Text style={s.dim}>პორტი</Text>
          <TextInput style={s.input} value={settings.port} onChangeText={(port) => setSettings({ ...settings, port })} accessibilityLabel="პორტი" keyboardType="number-pad" />
        </View>
      </View>
      <Button primary label="დაკავშირება" onPress={() => obd.connect(false)} />
      <Button label="დემო, მანქანის გარეშე" onPress={() => obd.connect(true)} />
    </View>
  );
}

function Scan({ scan }: { scan: SavedScan }) {
  const groups: [string, string[]][] = [
    ['დადასტურებული', scan.stored],
    ['მოლოდინში', scan.pending],
    ['მუდმივი', scan.permanent ?? []],
  ];
  const found = groups.filter(([, codes]) => codes.length);
  const when = formatTime(scan.at);
  const report = [
    `OBD შემოწმება, ${when}`,
    `VIN: ${scan.vin ?? '–'}`,
    ...(found.length ? found.flatMap(([name, codes]) => [`${name}:`, ...codes.flatMap(reportLines)]) : ['კოდები არ მოიძებნა']),
  ].join('\n');
  return (
    <>
      <Text style={s.dim}>
        {when}
        {scan.checkEngine !== undefined && ` · Check Engine ${scan.checkEngine ? 'ანთია' : 'არ ანთია'}`}
      </Text>
      {!found.length && <Text style={s.ok}>კოდები არ მოიძებნა</Text>}
      {found.map(([name, codes]) => (
        <View key={name} style={s.group}>
          <Text style={s.dim}>{name}</Text>
          {codes.map((c) => (
            <Code key={c} code={c} />
          ))}
        </View>
      ))}
      {found.length > 0 && <Text style={s.dim}>მიზეზები სავარაუდოა. ნაწილის შეცვლამდე შემოწმებაა საჭირო.</Text>}
      <Button label="გაზიარება" onPress={() => Share.share({ message: report }).catch(() => {})} />
    </>
  );
}

function Clear({ busy, onConfirm }: { busy: boolean; onConfirm: () => void }) {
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

/** Shows whether cellular data still works while the phone is on the adapter's Wi-Fi. */
function Internet() {
  const [state, setState] = useState<'unknown' | 'checking' | 'yes' | 'no'>('unknown');
  const check = async () => {
    setState('checking');
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), INTERNET_TIMEOUT_MS);
    try {
      const r = await fetch(`${INTERNET_TEST_URL}?t=${Date.now()}`, { signal: abort.signal });
      setState((await r.text()).includes('Success') ? 'yes' : 'no');
    } catch {
      setState('no');
    } finally {
      clearTimeout(timer);
    }
  };
  return (
    <View style={s.card}>
      <Text style={s.heading}>ინტერნეტი</Text>
      {state === 'yes' && <Text style={s.ok}>ინტერნეტი მუშაობს</Text>}
      {state === 'no' && (
        <Text style={s.text}>
          ინტერნეტი არ არის. თუ მობილური ინტერნეტი ჩართულია: პარამეტრები → Wi-Fi → ადაპტერის ქსელთან (i) → IP-ის კონფიგურაცია → ხელით. IP: 192.168.0.2, ნიღაბი: 255.255.255.0, როუტერი ცარიელი დატოვეთ.
        </Text>
      )}
      <Button label={state === 'checking' ? 'მოწმდება…' : 'შემოწმება'} disabled={state === 'checking'} onPress={check} />
    </View>
  );
}

function Button(p: { label: string; onPress: () => void; primary?: boolean; danger?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={p.disabled}
      onPress={p.onPress}
      style={({ pressed }) => [s.button, p.primary && s.primary, p.danger && s.danger, (pressed || p.disabled) && s.faded]}
    >
      <Text style={[s.buttonText, (p.primary || p.danger) && s.buttonTextDark]}>{p.label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 640, alignSelf: 'center' },
  title: { color: C.text, fontSize: 28, fontWeight: '700' },
  heading: { color: C.text, fontSize: 18, fontWeight: '600' },
  text: { color: C.text, fontSize: 15, lineHeight: 21 },
  dim: { color: C.dim, fontSize: 13, lineHeight: 18 },
  ok: { color: C.green, fontSize: 15, fontWeight: '600' },
  error: { color: C.text, backgroundColor: '#4A1F1D', borderRadius: 12, padding: 14, fontSize: 15, lineHeight: 21 },
  card: { backgroundColor: C.card, borderRadius: 14, padding: 16, gap: 10 },
  group: { gap: 8 },
  row: { flexDirection: 'row', gap: 10 },
  host: { flex: 2, gap: 4 },
  port: { flex: 1, gap: 4 },
  input: { color: C.text, borderColor: C.line, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, height: 46, fontSize: 16, width: '100%' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { backgroundColor: C.card, borderRadius: 14, padding: 14, flexGrow: 1, flexBasis: '45%', gap: 4 },
  value: { color: C.text, fontSize: 30, fontWeight: '600', fontVariant: ['tabular-nums'] },
  unit: { color: C.dim, fontSize: 14, fontWeight: '400' },
  codeBox: { gap: 3, paddingBottom: 8 },
  code: { color: C.red, fontSize: 18, fontWeight: '700' },
  button: { minHeight: 46, borderRadius: 10, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  primary: { backgroundColor: C.accent, borderColor: C.accent },
  danger: { backgroundColor: C.red, borderColor: C.red },
  faded: { opacity: 0.55 },
  buttonText: { color: C.text, fontSize: 16, fontWeight: '600' },
  buttonTextDark: { color: C.bg },
});
