import { useRouter } from 'expo-router';
import { ActivityIndicator, Text, TextInput, View } from 'react-native';
import { Internet } from '../../components/internet';
import { Button, C, Page, s } from '../../components/ui';
import { useObdContext } from '../../ObdContext';

export default function Connect() {
  return (
    <Page title="დაკავშირება">
      <Adapter />
      <Internet />
    </Page>
  );
}

function Adapter() {
  const obd = useObdContext();
  const router = useRouter();
  const { settings, setSettings } = obd;
  const start = async (demo: boolean) => {
    if (await obd.connect(demo)) router.navigate('/');
  };

  if (obd.status === 'connected') {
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
        <Text style={s.dim}>უკავშირდება… პირველ ჯერზე შეიძლება ნახევარი წუთი დასჭირდეს.</Text>
        <Button label="გაუქმება" onPress={obd.disconnect} />
      </View>
    );
  }
  return (
    <View style={s.card}>
      <Text style={s.text}>1. შეაერთეთ ადაპტერი და ჩართეთ ანთება.</Text>
      <Text style={s.text}>2. iPhone-ის პარამეტრებში აირჩიეთ ადაპტერის Wi-Fi.</Text>
      <Text style={s.text}>3. დაბრუნდით აქ და დააჭირეთ ღილაკს.</Text>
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
      <Button primary label="ადაპტერთან დაკავშირება" onPress={() => start(false)} />
      <Button label="დემო, მანქანის გარეშე" onPress={() => start(true)} />
    </View>
  );
}
