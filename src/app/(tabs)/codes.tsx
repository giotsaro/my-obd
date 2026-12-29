import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { findCode } from '../../codeLog';
import { Clear, OldScan, Scan } from '../../components/codes';
import { CarPicker } from '../../components/cars';
import { Button, Page, s } from '../../components/ui';
import { useObdContext } from '../../ObdContext';

export default function Codes() {
  const obd = useObdContext();
  const router = useRouter();
  const connected = obd.status === 'connected';
  const { shownVin } = obd;
  /** Another car may be looked at meanwhile. */
  const here = connected && (obd.demo || shownVin === obd.car?.vin);
  const history = here && obd.demo ? [] : obd.scans.filter((x) => x.vin === shownVin);
  const lastScan = here ? (obd.scan ?? history[0]) : history[0];

  return (
    <Page title="შეცდომის კოდები">
      {!(connected && obd.demo) && <CarPicker />}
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
        {here && obd.scan && obd.scan.stored.length + obd.scan.pending.length > 0 && (
          <Clear busy={!!obd.busy} onConfirm={() => obd.act('clear')} />
        )}
      </View>
      {lastScan && (
        <View style={s.card}>
          <Scan scan={lastScan} eventOf={here && obd.demo ? undefined : (code) => findCode(obd.codeLog, shownVin, code)} />
          {history.filter((x) => x.at !== lastScan.at).map((x) => <OldScan key={x.at} scan={x} />)}
        </View>
      )}
    </Page>
  );
}
