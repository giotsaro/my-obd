import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import type { FuelUse } from '../obd/fuel';
import { PIDS, type Pid } from '../obd/pids';
import type { SavedCar } from '../useObd';
import { useVehicle } from '../useVehicle';
import { vehicleName } from '../vehicle';
import { Button, C, formatTime, s } from './ui';

export function Car({ vin, demo }: { vin?: string; demo: boolean }) {
  const { state, vehicle, retry, save } = useVehicle(vin, demo);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState(false);
  if (state === 'searching') return <Text style={s.dim}>მანქანის მოდელი იძებნება…</Text>;
  if (state === 'found' && vehicle && !editing) {
    return (
      <>
        <Text style={s.heading}>{vehicleName(vehicle)}</Text>
        {!demo && <Button label="სახელის შესწორება" onPress={() => { setName(vehicleName(vehicle)); setEditing(true); }} />}
      </>
    );
  }
  return (
    <View style={s.group}>
      {vehicle && <Text style={s.heading}>{vehicleName(vehicle)}</Text>}
      {!editing && (
        <Text style={s.text}>
          {state === 'offline'
            ? 'VIN შენახულია. მოდელს აპი თავისით იპოვის, როცა ინტერნეტი იქნება. შეგიძლიათ ხელითაც ჩაწეროთ.'
            : state === 'none'
              ? 'მანქანა VIN-ს არ გასცემს. მარკა და მოდელი ჩაწერეთ ხელით.'
              : 'ზუსტი მოდელი ბაზაში ვერ მოიძებნა. ჩაწერეთ ხელით.'}
        </Text>
      )}
      <TextInput style={s.input} value={name} onChangeText={setName} accessibilityLabel="მარკა და მოდელი" placeholder="მარკა და მოდელი" placeholderTextColor={C.dim} />
      <Button label="შენახვა" disabled={!name.trim()} onPress={() => { save(name); setEditing(false); }} />
      {state === 'offline' && <Button label="თავიდან ცდა" onPress={retry} />}
    </View>
  );
}

export function Readings({ pids, values, fuel, showFuel }: { pids: Pid[]; values: Record<number, number | undefined>; fuel?: FuelUse; showFuel: boolean }) {
  return (
    <View style={s.grid}>
      {pids.map((p) => (
        <View key={p.pid} style={s.tile}>
          <Text style={s.dim}>{p.label}</Text>
          <Text style={s.value}>
            {values[p.pid]?.toFixed(p.digits) ?? '–'} <Text style={s.unit}>{p.unit}</Text>
          </Text>
        </View>
      ))}
      {showFuel && (
        <View style={s.tile}>
          <Text style={s.dim}>საწვავის ხარჯი{fuel?.estimated ? ' (დაახლ.)' : ''}</Text>
          <Text style={s.value}>
            {fuel?.litres.toFixed(1) ?? '–'} <Text style={s.unit}>{fuel?.per === 'hour' ? 'ლ/სთ' : 'ლ/100 კმ'}</Text>
          </Text>
        </View>
      )}
    </View>
  );
}

/** The saved car, shown while no adapter is connected. */
export function LastCar({ car }: { car: SavedCar }) {
  return (
    <>
      <View style={s.card}>
        <Text style={s.dim}>ბოლო მანქანა · {formatTime(car.at)}</Text>
        <Car vin={car.vin} demo={false} />
        <Text style={s.dim} selectable>VIN: {car.vin ?? 'მანქანა არ გასცემს'}</Text>
        {car.voltage !== undefined && <Text style={s.dim}>აკუმულატორი {car.voltage.toFixed(1)} V</Text>}
        <Text style={s.dim}>ქვემოთ შენახული მონაცემებია, არა მიმდინარე.</Text>
      </View>
      <Readings pids={PIDS.filter((p) => p.pid in car.values)} values={car.values} fuel={car.fuel} showFuel={!!car.fuel} />
    </>
  );
}
