import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Share, Text, View } from 'react-native';
import { useObdContext } from '../ObdContext';
import { scanBle, stopBleScan } from '../obd/ble';
import type { BleDevice } from '../obd/gatt';
import { explain } from '../useObd';
import { Button, C, s } from './ui';

/** Likely adapters first, then the strongest signal. */
const order = (a: BleDevice, b: BleDevice) => Number(b.likely) - Number(a.likely) || b.rssi - a.rssi;

export function Bluetooth({ onPick }: { onPick: (d: { id: string; name?: string }) => void }) {
  const last = useObdContext().settings.ble;
  const [devices, setDevices] = useState<BleDevice[]>([]);
  const [state, setState] = useState<'idle' | 'searching' | 'done'>('idle');
  const [problem, setProblem] = useState<string>();
  const [showNameless, setShowNameless] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopBleScan();
    };
  }, []);

  const search = async () => {
    setDevices([]);
    setProblem(undefined);
    setState('searching');
    try {
      await scanBle((d) => {
        if (mounted.current) setDevices((old) => [...old.filter((o) => o.id !== d.id), d]);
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
      <Text style={s.text}>3. მოძებნეთ და აირჩიეთ ადაპტერი აქ. iPhone-ის Bluetooth-ის პარამეტრებში დაწყვილება საჭირო არ არის.</Text>
      {last && <Button primary label={`ბოლო ადაპტერი: ${last.name ?? 'უსახელო'}`} onPress={() => onPick(last)} />}
      <Button primary={!last} label={state === 'searching' ? 'ეძებს…' : 'ადაპტერის ძებნა'} disabled={state === 'searching'} onPress={search} />
      {state === 'searching' && <ActivityIndicator color={C.accent} />}
      {problem && <Text style={s.error} accessibilityRole="alert">{problem}</Text>}
      {shown.map((d) => (
        <Button key={d.id} label={`${d.name ?? `უსახელო ${d.id.slice(0, 4)}`}${d.likely ? ' · OBD' : ''}`} onPress={() => onPick(d)} />
      ))}
      {nameless.length > 0 && !showNameless && <Button label={`უსახელო მოწყობილობები (${nameless.length})`} onPress={() => setShowNameless(true)} />}
      {state === 'done' && !problem && devices.length === 0 && <Text style={s.text}>ვერაფერი მოიძებნა. შეამოწმეთ, რომ ადაპტერი ჩართულია და სხვა ტელეფონს არ უკავშირდება.</Text>}
    </>
  );
}

/** Shown when an adapter connected but does not speak ELM327. */
export function AdapterReport({ report }: { report: string }) {
  return (
    <View style={s.card}>
      <Text style={s.heading}>ადაპტერის ანგარიში</Text>
      <Text style={s.dim}>გააზიარეთ ეს ტექსტი, რომ გავიგოთ, რა ენაზე ლაპარაკობს ადაპტერი.</Text>
      <Button primary label="გაზიარება" onPress={() => Share.share({ message: report }).catch(() => {})} />
      <Text style={s.report} selectable>{report}</Text>
    </View>
  );
}
