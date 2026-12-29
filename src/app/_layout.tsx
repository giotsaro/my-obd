import { useKeepAwake } from 'expo-keep-awake';
import { NativeTabs } from 'expo-router/native-tabs';
import { StatusBar } from 'expo-status-bar';
import { C } from '../components/ui';
import { ObdProvider, useObdContext } from '../ObdContext';

export default function Layout() {
  return (
    <ObdProvider>
      <StatusBar style="light" />
      <KeepAwakeWhileConnected />
      <NativeTabs tintColor={C.accent} backgroundColor={C.card}>
        <NativeTabs.Trigger name="index">
          <NativeTabs.Trigger.Label>მთავარი</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="car.fill" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="codes">
          <NativeTabs.Trigger.Label>კოდები</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="exclamationmark.triangle.fill" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="connect">
          <NativeTabs.Trigger.Label>დაკავშირება</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="wifi" />
        </NativeTabs.Trigger>
      </NativeTabs>
    </ObdProvider>
  );
}

function KeepAwakeWhileConnected() {
  return useObdContext().status === 'connected' ? <KeepAwake /> : null;
}

function KeepAwake() {
  useKeepAwake();
  return null;
}
