import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { useObdContext } from '../ObdContext';
import { oilWarning, typedKm } from '../service';
import { Button, C, Link, s } from './ui';

export function OilWarning({ vin }: { vin?: string }) {
  const text = oilWarning(useObdContext().service.of(vin).left);
  return text ? <Text style={s.warning} accessibilityRole="alert">{text}</Text> : null;
}

const show = (km: number) => `${Math.round(km)} კმ`;

/** Mileage of one car and its next oil change. */
export function ServiceCard({ vin }: { vin?: string }) {
  const { service } = useObdContext();
  const { km, oil, total, left } = service.of(vin);
  const [editing, setEditing] = useState<'km' | 'oil'>();
  const done = () => setEditing(undefined);
  return (
    <View style={s.card}>
      <Text style={s.heading}>გარბენი და ზეთი</Text>
      {total === undefined ? (
        <Text style={s.text}>მანქანამ გარბენი არ გასცა. ჩაწერეთ ერთხელ, აპი კი ჩაწერილ მგზავრობებს თავისით დაუმატებს.</Text>
      ) : (
        <>
          <Text style={s.value}>{show(total)}</Text>
          <Text style={s.dim}>{km!.car ? 'მანქანიდან წაკითხული' : 'დაახლოებით: ითვლება მხოლოდ აპით ჩაწერილი მგზავრობები. დროდადრო შეასწორეთ.'}</Text>
        </>
      )}
      {editing === 'km' ? (
        <Distances
          fields={['ახლანდელი გარბენი']}
          onSave={([value]) => {
            service.change(vin, (x) => ({ ...x, km: { value, at: new Date().toISOString() } }));
            done();
          }}
          onCancel={done}
        />
      ) : (
        !km?.car && (total === undefined ? <Button label="გარბენის ჩაწერა" onPress={() => setEditing('km')} /> : <Link label="გარბენის შესწორება" onPress={() => setEditing('km')} />)
      )}
      {oil && (
        <Text style={s.text}>
          ზეთი ბოლოს: {show(oil.km)}, ყოველ {show(oil.every)}-ში.
          {left !== undefined && (left > 0 ? ` შემდეგამდე დარჩა ${show(left)}.` : ` ვადას გადასცდა ${show(-left)}.`)}
        </Text>
      )}
      {editing === 'oil' ? (
        <Distances
          fields={['გარბენი ბოლო შეცვლისას', 'რამდენ კილომეტრში ან მილში იცვლება']}
          onSave={([at, every]) => {
            service.change(vin, (x) => ({ ...x, oil: { km: at, every } }));
            done();
          }}
          onCancel={done}
        />
      ) : oil ? (
        <Link label="ზეთის მონაცემების შესწორება" onPress={() => setEditing('oil')} />
      ) : (
        <Button label="ზეთის შეხსენების ჩართვა" onPress={() => setEditing('oil')} />
      )}
      {oil && !editing && total !== undefined && (
        <Button label="ზეთი ახლა შევცვალე" onPress={() => service.change(vin, (x) => ({ ...x, oil: { ...x.oil!, km: Math.round(total) } }))} />
      )}
    </View>
  );
}

/** Typed distances. American dashboards show miles, the app keeps km. */
function Distances({ fields, onSave, onCancel }: { fields: string[]; onSave: (km: number[]) => void; onCancel: () => void }) {
  const [typed, setTyped] = useState(fields.map(() => ''));
  const [miles, setMiles] = useState(false);
  const km = typed.map((t) => typedKm(t, miles));
  return (
    <View style={s.group}>
      <View style={s.row}>
        {[false, true].map((m) => (
          <View key={String(m)} style={s.half}>
            <Button label={m ? 'მილი' : 'კმ'} primary={m === miles} selected={m === miles} onPress={() => setMiles(m)} />
          </View>
        ))}
      </View>
      {fields.map((label, i) => (
        <View key={label} style={s.group}>
          <Text style={s.dim}>{label}</Text>
          <TextInput style={s.input} value={typed[i]} onChangeText={(t) => setTyped(typed.map((old, j) => (j === i ? t : old)))} accessibilityLabel={label} placeholderTextColor={C.dim} keyboardType="number-pad" />
          {miles && km[i] !== undefined && <Text style={s.dim}>= {show(km[i]!)}</Text>}
        </View>
      ))}
      <Button primary label="შენახვა" disabled={km.includes(undefined)} onPress={() => onSave(km as number[])} />
      <Button label="გაუქმება" onPress={onCancel} />
    </View>
  );
}
