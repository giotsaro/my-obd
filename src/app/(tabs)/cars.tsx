import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { listCars } from '../../carList';
import { useCarNames } from '../../components/cars';
import { Button, formatTime, Page, s } from '../../components/ui';
import { DEMO_VIN } from '../../obd/simulator';
import { useObdContext } from '../../ObdContext';

/** Every car the app has been connected to. */
export default function Cars() {
  const obd = useObdContext();
  const router = useRouter();
  const rows = listCars(obd, obd.status === 'connected' && !obd.demo ? obd.car : undefined, DEMO_VIN);
  const nameOf = useCarNames(rows.map((r) => r.vin));
  const open = (vin: string | undefined, page: '/trips' | '/codes') => {
    obd.showCar(vin);
    router.navigate(page);
  };
  return (
    <Page title="მანქანები">
      {!rows.length && (
        <View style={s.card}>
          <Text style={s.text}>აპი მანქანას ჯერ არ დაკავშირებია. დაკავშირების შემდეგ ყველა მანქანა აქ გამოჩნდება.</Text>
        </View>
      )}
      {rows.map((r) => {
        const { total } = obd.service.of(r.vin);
        const name = nameOf(r.vin);
        return (
          <View key={r.vin ?? ''} style={s.card}>
            <Text style={s.heading}>{r.vin && name === r.vin ? `მანქანა …${r.vin.slice(-6)}` : name}</Text>
            {r.now ? <Text style={s.ok}>ახლა დაკავშირებულია</Text> : <Text style={s.dim}>ბოლოს დაკავშირებული: {formatTime(r.last!)}</Text>}
            {r.vin && <Text style={s.dim} selectable>VIN: {r.vin}</Text>}
            <Text style={s.text}>მგზავრობა: {r.trips} · {r.km.toFixed(0)} კმ</Text>
            {r.codes !== undefined && <Text style={s.text}>{r.codes ? `შეცდომის კოდები: ${r.codes}` : 'კოდები არ არის'}</Text>}
            {total !== undefined && <Text style={s.text}>გარბენი: {Math.round(total)} კმ</Text>}
            <View style={s.row}>
              <View style={s.half}><Button label="მგზავრობები" onPress={() => open(r.vin, '/trips')} /></View>
              <View style={s.half}><Button label="კოდები" onPress={() => open(r.vin, '/codes')} /></View>
            </View>
          </View>
        );
      })}
    </Page>
  );
}
