import { Text, View } from 'react-native';
import { CarPicker } from '../../components/cars';
import { formatClock, formatTime, Page, s } from '../../components/ui';
import { useObdContext } from '../../ObdContext';
import { averageSpeed, litresPer100, tripHours, type Trip } from '../../trip';

const DAY_MS = 24 * 3600000;

export default function Trips() {
  const { trips: all, shownVin } = useObdContext();
  const trips = all.filter((t) => t.vin === shownVin);
  const month = trips.filter((t) => Date.now() - Date.parse(t.start) < 30 * DAY_MS);
  return (
    <Page title="მგზავრობა">
      <CarPicker />
      {trips.length === 0 ? (
        <View style={s.card}>
          <Text style={s.text}>ჩანაწერი ჯერ არ არის. მგზავრობა თავისით ჩაიწერება, როცა აპი მანქანასთან დაკავშირებულია და მანქანა მოძრაობს.</Text>
        </View>
      ) : (
        <View style={s.card}>
          <Text style={s.heading}>ბოლო 30 დღე</Text>
          <Text style={s.value}>
            {month.reduce((km, t) => km + t.km, 0).toFixed(0)} <Text style={s.unit}>კმ, მგზავრობა: {month.length}</Text>
          </Text>
        </View>
      )}
      {trips.map((t) => <TripCard key={t.start} trip={t} />)}
    </Page>
  );
}

function duration(t: Trip): string {
  const minutes = Math.round(tripHours(t) * 60);
  return minutes < 60 ? `${minutes} წთ` : `${Math.floor(minutes / 60)} სთ ${minutes % 60} წთ`;
}

function TripCard({ trip }: { trip: Trip }) {
  const per100 = litresPer100(trip);
  return (
    <View style={s.card}>
      <Text style={s.dim}>{formatTime(trip.start)}</Text>
      <Text style={s.heading}>{trip.km.toFixed(1)} კმ · {duration(trip)}</Text>
      <Text style={s.text}>საშუალო {averageSpeed(trip).toFixed(0)} კმ/სთ, მაქსიმალური {trip.maxSpeed.toFixed(0)} კმ/სთ</Text>
      {!!trip.stops?.length && (
        <Text style={s.text}>
          გაჩერება: {trip.stops.map((x) => `${formatClock(x.at)} (${Math.round((Date.parse(x.until) - Date.parse(x.at)) / 60000)} წთ)`).join(', ')}
        </Text>
      )}
      {per100 !== undefined && (
        <Text style={s.text}>
          საწვავი{trip.estimated ? ' (დაახლ.)' : ''}: {trip.litres!.toFixed(1)} ლ, {per100.toFixed(1)} ლ/100 კმ
        </Text>
      )}
      {trip.gaps && <Text style={s.dim}>გზის ნაწილი არ ჩაიწერა, ამიტომ ნამდვილი მანძილი მეტია.</Text>}
    </View>
  );
}
