import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { findCode } from '../../codeLog';
import { Clear, OldScan, Scan, UsedCar } from '../../components/codes';
import { CarPicker } from '../../components/cars';
import { Button, Page, s } from '../../components/ui';
import { useObdContext } from '../../ObdContext';

export default function Codes() {
  const obd = useObdContext();
  const router = useRouter();
  const connected = obd.status === 'connected';
  const { shownVin } = obd;
  /** Another car may be looked at meanwhile. */
  const here = connected && shownVin === obd.car?.vin;
  const history = obd.scans.filter((x) => x.vin === shownVin);
  const lastScan = here ? (obd.scan ?? history[0]) : history[0];

  return (
    <Page title="შეცდომის კოდები">
      <CarPicker />
      <View style={s.card}>
        {here ? (
          <Button primary label={obd.busy === 'scan' ? 'იკითხება…' : 'კოდების წაკითხვა'} disabled={!!obd.busy} onPress={() => obd.act('scan')} />
        ) : connected ? (
          <Text style={s.text}>ეს სხვა მანქანის შენახული კოდებია. ახლა მიერთებული მანქანის წასაკითხად ზემოთ ის აირჩიეთ.</Text>
        ) : (
          <>
            <Text style={s.text}>კოდების წასაკითხად ჯერ ადაპტერს დაუკავშირდით.</Text>
            <Button label="ადაპტერთან დაკავშირება" onPress={() => router.navigate('/connect')} />
          </>
        )}
      </View>
      {lastScan && (
        <View style={s.card}>
          <Scan scan={lastScan} eventOf={(code) => findCode(obd.codeLog, shownVin, code)} />
          {/* After the codes, so that they are read first. */}
          {here && obd.scan && obd.scan.stored.length + obd.scan.pending.length > 0 && (
            <Clear busy={!!obd.busy} onConfirm={() => obd.act('clear')} />
          )}
          {history.filter((x) => x.at !== lastScan.at).map((x) => <OldScan key={x.at} scan={x} />)}
        </View>
      )}
      {lastScan && <UsedCar scan={lastScan} />}
    </Page>
  );
}
