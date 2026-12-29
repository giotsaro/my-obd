import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { Car, LastCar, Readings } from '../../components/car';
import { Button, Page, s } from '../../components/ui';
import { SPEED_PID } from '../../obd/pids';
import { useObdContext } from '../../ObdContext';

export default function Home() {
  const obd = useObdContext();
  const router = useRouter();
  const goConnect = () => router.navigate('/connect');

  if (obd.status === 'connected') {
    return (
      <Page title="ჩემი OBD">
        <View style={s.card}>
          <Text style={s.ok}>{obd.demo ? 'დემო რეჟიმი: მონაცემები გამოგონილია' : 'დაკავშირებულია'}</Text>
          <Car vin={obd.car?.vin} demo={obd.demo} />
          <Text style={s.dim} selectable>VIN: {obd.car?.vin ?? 'მანქანა არ გასცემს'}</Text>
          <Text style={s.dim}>აკუმულატორი {obd.voltage?.toFixed(1) ?? '–'} V</Text>
          {obd.car?.pids.some((p) => p.pid === SPEED_PID) && <Button primary label="სიჩქარე დიდ ეკრანზე" onPress={() => router.navigate('/speed')} />}
        </View>
        <Readings pids={obd.car?.pids ?? []} values={obd.values} fuel={obd.fuel} showFuel={!!obd.car?.hasFuel} />
      </Page>
    );
  }
  return (
    <Page title="ჩემი OBD">
      <View style={s.card}>
        <Text style={s.text}>ადაპტერი დაკავშირებული არ არის.</Text>
        <Button primary label="ადაპტერთან დაკავშირება" onPress={goConnect} />
      </View>
      {obd.lastCar && <LastCar car={obd.lastCar} />}
    </Page>
  );
}
