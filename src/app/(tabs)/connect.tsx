import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Text, TextInput, View } from 'react-native';
import { Automatic } from '../../components/automatic';
import { AdapterReport, Bluetooth } from '../../components/bluetooth';
import { Site } from '../../components/site';
import { Internet } from '../../components/internet';
import { Button, C, Fold, Link, Page, s } from '../../components/ui';
import { useObdContext } from '../../ObdContext';
import type { Target } from '../../useObd';

export default function Connect() {
  const { settings, report } = useObdContext();
  return (
    <Page title="დაკავშირება">
      {report && <AdapterReport report={report} />}
      <Adapter />
      <Automatic />
      <Site />
      {/* Bluetooth leaves the phone's internet alone. */}
      {settings.link === 'wifi' && <Internet />}
      <Terminal />
    </Page>
  );
}

function Terminal() {
  const router = useRouter();
  return (
    <Fold title="ტერმინალი" state="კავშირის შესამოწმებლად">
      <Text style={s.dim}>წერთ ბრძანებას და ხედავთ ადაპტერის პასუხს უცვლელად. მუშაობს ზემოთ არჩეულ ადაპტერთან, Wi-Fi-ით ან Bluetooth-ით. ინტერნეტი არ სჭირდება.</Text>
      <Button label="ტერმინალის გახსნა" onPress={() => router.navigate('/terminal')} />
    </Fold>
  );
}

function Adapter() {
  const obd = useObdContext();
  const router = useRouter();
  const { settings, setSettings } = obd;
  const start = async (target: Target) => {
    if (await obd.connect(target)) router.navigate('/');
  };

  if (obd.terminal.state !== 'closed') {
    return (
      <View style={s.card}>
        <Text style={s.ok}>ადაპტერს ტერმინალი იყენებს</Text>
        <Text style={s.dim}>საიტიდან გახსნილი ტერმინალი 5 წუთში თავისით იხურება. მანამდე აპი ღია დატოვეთ.</Text>
        <Button label="ტერმინალის დახურვა" onPress={obd.terminal.end} />
      </View>
    );
  }
  if (obd.status === 'connected' || obd.status === 'asleep') {
    return (
      <View style={s.card}>
        <Text style={s.ok}>{obd.demo ? 'დემო რეჟიმი ჩართულია' : 'ადაპტერი დაკავშირებულია'}</Text>
        <Text style={s.dim}>{obd.car?.adapter}</Text>
        <Button label="გათიშვა" onPress={obd.disconnect} />
      </View>
    );
  }
  if (obd.status === 'connecting') {
    return (
      <View style={s.card}>
        <ActivityIndicator color={C.accent} />
        <Text style={s.dim}>უკავშირდება… პირველ ჯერზე შეიძლება ნახევარი წუთი დასჭირდეს.{settings.link === 'ble' && ' თუ ადაპტერი უცნობია, შემოწმებას დაახლოებით წუთი სჭირდება. თუ iPhone დაწყვილებას შემოგთავაზებთ, დაეთანხმეთ.'}</Text>
        <Button label="გაუქმება" onPress={obd.disconnect} />
      </View>
    );
  }
  return (
    <View style={s.card}>
      {obd.status === 'waiting' && (
        <>
          <Text style={s.ok}>აპი ბოლო ადაპტერს ელოდება</Text>
          <Button label="ლოდინის შეწყვეტა" onPress={obd.disconnect} />
        </>
      )}
      <View style={s.row}>
        <View style={s.half}>
          <Button label="Wi-Fi" primary={settings.link === 'wifi'} selected={settings.link === 'wifi'} onPress={() => setSettings({ ...settings, link: 'wifi' })} />
        </View>
        <View style={s.half}>
          <Button label="Bluetooth" primary={settings.link === 'ble'} selected={settings.link === 'ble'} onPress={() => setSettings({ ...settings, link: 'ble' })} />
        </View>
      </View>
      {settings.link === 'ble' ? <Bluetooth onPick={start} /> : <Wifi onConnect={() => start('wifi')} />}
      <Button label="დემო, მანქანის გარეშე" onPress={() => start('demo')} />
    </View>
  );
}

function Wifi({ onConnect }: { onConnect: () => void }) {
  const { settings, setSettings } = useObdContext();
  const [address, setAddress] = useState(false);
  return (
    <>
      <Text style={s.text}>1. შეაერთეთ ადაპტერი და ჩართეთ ანთება.</Text>
      <Text style={s.text}>2. iPhone-ის პარამეტრებში აირჩიეთ ადაპტერის Wi-Fi.</Text>
      <Text style={s.text}>3. დაბრუნდით აქ და დააჭირეთ ღილაკს.</Text>
      {!address && <Link label={`მისამართი: ${settings.host}:${settings.port}`} onPress={() => setAddress(true)} />}
      {address && <View style={s.row}>
        <View style={s.host}>
          <Text style={s.dim}>IP მისამართი</Text>
          <TextInput style={s.input} value={settings.host} onChangeText={(host) => setSettings({ ...settings, host })} accessibilityLabel="IP მისამართი" autoCapitalize="none" autoCorrect={false} keyboardType="numbers-and-punctuation" />
        </View>
        <View style={s.port}>
          <Text style={s.dim}>პორტი</Text>
          <TextInput style={s.input} value={settings.port} onChangeText={(port) => setSettings({ ...settings, port })} accessibilityLabel="პორტი" keyboardType="number-pad" />
        </View>
      </View>}
      <Button primary label="ადაპტერთან დაკავშირება" onPress={onConnect} />
    </>
  );
}
