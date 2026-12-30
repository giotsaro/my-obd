import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Share, Text, View } from 'react-native';
import { useObdContext } from '../ObdContext';
import { scanBle, stopBleScan } from '../obd/ble';
import { pickAdapter, type BleDevice } from '../obd/gatt';
import { explain } from '../useObd';
import { Button, C, s } from './ui';

/** After one is found, others get this long to show up. */
const OTHERS_MS = 1500;

/** Likely adapters first, then the strongest signal. */
const order = (a: BleDevice, b: BleDevice) => Number(b.likely) - Number(a.likely) || b.rssi - a.rssi;

export function Bluetooth({ onPick }: { onPick: (d: { id: string; name?: string }) => void }) {
  const last = useObdContext().settings.ble;
  const [devices, setDevices] = useState<BleDevice[]>([]);
  const [state, setState] = useState<'idle' | 'searching' | 'done'>('idle');
  const [problem, setProblem] = useState<string>();
  const [showNameless, setShowNameless] = useState(false);
  const [automatic, setAutomatic] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopBleScan();
    };
  }, []);

  const search = async (choose: boolean) => {
    const found = new Map<string, BleDevice>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let picked = false;
    const pick = () => {
      timer = undefined;
      const d = mounted.current && !picked ? pickAdapter([...found.values()], last?.id) : undefined;
      if (!d) return;
      picked = true;
      stopBleScan();
      onPick(d);
    };
    setAutomatic(choose);
    setDevices([]);
    setProblem(undefined);
    setState('searching');
    try {
      await scanBle((d) => {
        if (!mounted.current) return;
        setDevices((old) => [...old.filter((o) => o.id !== d.id), d]);
        found.set(d.id, d);
        if (choose && !timer && pickAdapter([...found.values()], last?.id)) timer = setTimeout(pick, OTHERS_MS);
      });
    } catch (e) {
      if (mounted.current) setProblem(explain(e, true));
    }
    if (mounted.current) setState('done');
  };

  const nameless = devices.filter((d) => !d.name && !d.likely);
  const shown = devices.filter((d) => showNameless || !nameless.includes(d)).sort(order);

  return (
    <>
      <Text style={s.text}>1. შეაერთეთ ადაპტერი და ჩართეთ ანთება.</Text>
      <Text style={s.text}>2. დახურეთ სხვა აპი, რომელიც ამ ადაპტერს იყენებს.</Text>
      <Text style={s.text}>3. დააჭირეთ ღილაკს: აპი ადაპტერს თავისით იპოვის და დაუკავშირდება. iPhone-ის Bluetooth-ის პარამეტრებში დაწყვილება საჭირო არ არის.</Text>
      <Button primary label={state === 'searching' && automatic ? 'ეძებს…' : 'ადაპტერის ავტომატური პოვნა'} disabled={state === 'searching'} onPress={() => search(true)} />
      {last && <Button label={`ბოლო ადაპტერი: ${last.name ?? 'უსახელო'}`} onPress={() => onPick(last)} />}
      <Button label={state === 'searching' && !automatic ? 'ეძებს…' : 'სიიდან არჩევა'} disabled={state === 'searching'} onPress={() => search(false)} />
      {state === 'searching' && <ActivityIndicator color={C.accent} />}
      {problem && <Text style={s.error} accessibilityRole="alert">{problem}</Text>}
      {shown.map((d) => (
        <Button key={d.id} label={`${d.name ?? `უსახელო ${d.id.slice(0, 4)}`}${d.likely ? ' · OBD' : ''}`} onPress={() => onPick(d)} />
      ))}
      {nameless.length > 0 && !showNameless && <Button label={`უსახელო მოწყობილობები (${nameless.length})`} onPress={() => setShowNameless(true)} />}
      {state === 'done' && automatic && devices.length > 0 && <Text style={s.text}>აპმა ადაპტერი თავისით ვერ შეარჩია. აირჩიეთ სიიდან. SAVY შეიძლება უსახელო მოწყობილობებში იყოს; ერთხელ არჩევის შემდეგ აპი მას დაიმახსოვრებს.</Text>}
      {state === 'done' && !problem && devices.length === 0 && <Text style={s.text}>ვერაფერი მოიძებნა. შეამოწმეთ, რომ ადაპტერი ჩართულია და სხვა ტელეფონს არ უკავშირდება. ზოგი ადაპტერი, მაგალითად SAVY, დაახლოებით წუთში ითიშება: გამოაძრეთ, თავიდან შეაერთეთ და მაშინვე სცადეთ ხელახლა.</Text>}
    </>
  );
}

/** Shown when an adapter connected but does not speak ELM327. */
export function AdapterReport({ report }: { report: string }) {
  return (
    <View style={s.card}>
      <Text style={s.heading}>ადაპტერის ანგარიში</Text>
      <Text style={s.dim}>გააზიარეთ ეს ტექსტი, რომ გავიგოთ, რა ენაზე ლაპარაკობს ადაპტერი. მასში ადაპტერის სერიული ნომერიც წერია.</Text>
      <Button primary label="გაზიარება" onPress={() => Share.share({ message: report }).catch(() => {})} />
      <Text style={s.report} selectable>{report}</Text>
    </View>
  );
}
