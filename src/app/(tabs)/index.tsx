import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { Car, LastCar, Parked, Readings, Warnings } from '../../components/car';
import { useCarNames } from '../../components/cars';
import { OilWarning, ServiceCard } from '../../components/service';
import { Button, Page, s } from '../../components/ui';
import { FUEL_LEVEL_PID, SPEED_PID } from '../../obd/pids';
import { useObdContext } from '../../ObdContext';

export default function Home() {
  const obd = useObdContext();
  const router = useRouter();
  const nameOf = useCarNames(obd.cars);
  const goConnect = () => router.navigate('/connect');

  if (obd.status === 'connected') {
    const codes = obd.scan && new Set([...obd.scan.stored, ...obd.scan.pending, ...(obd.scan.permanent ?? [])]).size;
    return (
      <Page title="ჩემი OBD">
        <Warnings voltage={obd.voltage} fuelPercent={obd.values[FUEL_LEVEL_PID]} />
        <OilWarning vin={obd.car?.vin} />
        <View style={s.card}>
          <Text style={s.ok}>{obd.demo ? `დემო რეჟიმი: მონაცემები გამოგონილია${obd.site.address ? ', საიტზე ცალკე მანქანად იგზავნება' : ''}` : 'დაკავშირებულია'}</Text>
          <Car vin={obd.car?.vin} demo={obd.demo} />
          <Text style={s.dim} selectable>VIN: {obd.car?.vin ?? 'მანქანა არ გასცემს'}</Text>
          <Text style={s.dim}>აკუმულატორი {obd.voltage?.toFixed(1) ?? '–'} V</Text>
          {codes === 0 && <Text style={s.ok}>შეცდომის კოდები არ არის</Text>}
          {!!codes && <Button danger label={`შეცდომის კოდები: ${codes}`} onPress={() => router.navigate('/codes')} />}
          {obd.car?.pids.some((p) => p.pid === SPEED_PID) && <Button primary label="სიჩქარე დიდ ეკრანზე" onPress={() => router.navigate('/speed')} />}
        </View>
        <Readings pids={obd.car?.pids ?? []} values={obd.values} fuel={obd.fuel} showFuel={!!obd.car?.hasFuel} />
        <ServiceCard key={obd.car?.vin} vin={obd.car?.vin} />
      </Page>
    );
  }
  return (
    <Page title="ჩემი OBD">
      <View style={s.card}>
        {obd.status === 'asleep' ? (
          <>
            <Text style={s.text}>ადაპტერი დაკავშირებულია, მანქანა კი გამორთულია ან ჯერ არ უპასუხა. დაქოქვის შემდეგ აპი თავისით გააგრძელებს.</Text>
            <Button primary label="ახლავე ცდა" onPress={obd.tryCar} />
          </>
        ) : (
          <>
            <Text style={s.text}>
              {obd.status === 'waiting' ? 'აპი ადაპტერს ელოდება და თავისით დაუკავშირდება.' : 'ადაპტერი დაკავშირებული არ არის.'}
            </Text>
            <Button primary label="ადაპტერთან დაკავშირება" onPress={goConnect} />
          </>
        )}
      </View>
      {obd.parked.map((p) => <Parked key={p.vin ?? ''} place={p} name={obd.cars.length > 1 ? nameOf(p.vin) : undefined} />)}
      {obd.lastCar && <OilWarning vin={obd.lastCar.vin} />}
      {obd.lastCar && <LastCar car={obd.lastCar} />}
      {obd.lastCar && <ServiceCard key={obd.lastCar.vin} vin={obd.lastCar.vin} />}
    </Page>
  );
}
