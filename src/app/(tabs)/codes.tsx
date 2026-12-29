import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { findCode } from '../../codeLog';
import { Clear, OldScan, Scan } from '../../components/codes';
import { Button, Page, s } from '../../components/ui';
import { useObdContext } from '../../ObdContext';

export default function Codes() {
  const obd = useObdContext();
  const router = useRouter();
  const connected = obd.status === 'connected';
  // Off line, everything shown belongs to the last real car, never to demo mode.
  const shownVin = connected ? obd.car?.vin : obd.lastCar?.vin;
  const history = connected && obd.demo ? [] : obd.scans.filter((x) => x.vin === shownVin);
  const lastScan = connected ? (obd.scan ?? history[0]) : history[0];

  return (
    <Page title="შეცდომის კოდები">
      <View style={s.card}>
        {connected ? (
          <Button primary label={obd.busy === 'scan' ? 'იკითხება…' : 'კოდების წაკითხვა'} disabled={!!obd.busy} onPress={() => obd.act('scan')} />
        ) : (
          <>
            <Text style={s.text}>კოდების წასაკითხად ჯერ ადაპტერს დაუკავშირდით.</Text>
            <Button label="ადაპტერთან დაკავშირება" onPress={() => router.navigate('/connect')} />
          </>
        )}
        {connected && obd.scan && obd.scan.stored.length + obd.scan.pending.length > 0 && (
          <Clear busy={!!obd.busy} onConfirm={() => obd.act('clear')} />
        )}
      </View>
      {lastScan && (
        <View style={s.card}>
          <Scan scan={lastScan} eventOf={connected && obd.demo ? undefined : (code) => findCode(obd.codeLog, shownVin, code)} />
          {history.filter((x) => x.at !== lastScan.at).map((x) => <OldScan key={x.at} scan={x} />)}
        </View>
      )}
    </Page>
  );
}
