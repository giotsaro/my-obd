import { NativeTabs } from 'expo-router/native-tabs';
import { C } from '../../components/ui';

export default function TabsLayout() {
  return (
    <NativeTabs tintColor={C.accent} backgroundColor={C.card}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>მთავარი</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="car.fill" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="codes">
        <NativeTabs.Trigger.Label>კოდები</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="exclamationmark.triangle.fill" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="trips">
        <NativeTabs.Trigger.Label>მგზავრობა</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="road.lanes" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="cars">
        <NativeTabs.Trigger.Label>მანქანები</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="car.2.fill" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="connect">
        <NativeTabs.Trigger.Label>დაკავშირება</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="wifi" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
