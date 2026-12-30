import { useKeepAwake } from 'expo-keep-awake';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { C } from '../components/ui';
import { ObdProvider, useObdContext } from '../ObdContext';

export default function RootLayout() {
  return (
    <ObdProvider>
      <StatusBar style="light" />
      <KeepAwakeWhileConnected />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="speed" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="terminal" options={{ presentation: 'fullScreenModal' }} />
      </Stack>
    </ObdProvider>
  );
}

function KeepAwakeWhileConnected() {
  const { status, terminal } = useObdContext();
  return status === 'connected' || terminal.state !== 'closed' ? <KeepAwake /> : null;
}

function KeepAwake() {
  useKeepAwake();
  return null;
}
