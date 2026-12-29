import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { VEHICLE_PREFIX } from '../history';
import { useObdContext } from '../ObdContext';
import { vehicleName, type Vehicle } from '../vehicle';
import { Button, s } from './ui';

/** What to call a car; its VIN until the model is known. */
export function useCarNames(vins: (string | undefined)[]): (vin?: string) => string {
  const [names, setNames] = useState<Record<string, string>>({});
  const { vehiclesChanged } = useObdContext();
  const wanted = vins.filter((v) => v).join(' ');
  useEffect(() => {
    if (!wanted) return;
    AsyncStorage.multiGet(wanted.split(' ').map((v) => VEHICLE_PREFIX + v))
      .then((all) => setNames(Object.fromEntries(all.flatMap(([k, v]) => (v ? [[k.slice(VEHICLE_PREFIX.length), vehicleName(JSON.parse(v) as Vehicle)]] : [])))))
      .catch(() => {});
  }, [wanted, vehiclesChanged]);
  return (vin) => (vin ? (names[vin] ?? vin) : 'მანქანა VIN-ის გარეშე');
}

/** Whose trips and codes to show. Not there while the app knows only one car. */
export function CarPicker() {
  const { cars, shownVin, showCar } = useObdContext();
  const nameOf = useCarNames(cars);
  if (cars.length < 2) return null;
  const names = cars.map(nameOf);
  return (
    <View style={s.card}>
      <Text style={s.dim}>მანქანა</Text>
      {cars.map((vin, i) => (
        // Two of the same model differ only in the VIN.
        <Button key={vin ?? ''} selected={vin === shownVin} primary={vin === shownVin} label={names.indexOf(names[i]) !== names.lastIndexOf(names[i]) ? `${names[i]} · ${vin?.slice(-6)}` : names[i]} onPress={() => showCar(vin)} />
      ))}
    </View>
  );
}
