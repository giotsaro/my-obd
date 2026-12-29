import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, C, s } from '../components/ui';
import { useObdContext } from '../ObdContext';
import { SPEED_PID } from '../obd/pids';

/** Three bold digits are about this many times as wide as they are high. */
const DIGITS_WIDTH = 2;

/** The speed alone, as large as the screen allows, upright or on its side. */
export default function Speed() {
  const { status, values, setSpeedOnly } = useObdContext();
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const connected = status === 'connected';
  // An old number would be worse than none, so nothing is shown without a live link.
  const speed = connected ? values[SPEED_PID] : undefined;

  useEffect(() => {
    setSpeedOnly(true);
    return () => setSpeedOnly(false);
  }, [setSpeedOnly]);

  return (
    <SafeAreaView style={s.screen}>
      <View style={st.middle}>
        <Text style={[st.digits, { fontSize: Math.min((width - 40) / DIGITS_WIDTH, height * 0.55) }]} allowFontScaling={false}>
          {speed?.toFixed(0) ?? '–'}
        </Text>
        <Text style={st.unit}>კმ/სთ</Text>
        {!connected && <Text style={s.text}>კავშირი გაწყდა.</Text>}
      </View>
      <View style={st.close}>
        <Button label="დახურვა" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </View>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  digits: { color: C.text, fontWeight: '700', fontVariant: ['tabular-nums'], includeFontPadding: false },
  unit: { color: C.dim, fontSize: 24, fontWeight: '600' },
  close: { paddingHorizontal: 16, paddingBottom: 8 },
});
