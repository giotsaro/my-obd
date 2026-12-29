import { Text, View } from 'react-native';
import { useObdContext } from '../ObdContext';
import { Button, s } from './ui';

/** What the app does without being asked. */
export function Automatic() {
  const { settings, setAuto, setParking } = useObdContext();
  return (
    <View style={s.card}>
      <Text style={s.heading}>ავტომატურად</Text>
      <Text style={s.text}>
        ერთხელ წარმატებული კავშირის შემდეგ აპი იმავე ადაპტერს თავისით უკავშირდება: Bluetooth-ით ფონურ რეჟიმშიც, Wi-Fi-ით კი მაშინ, როცა აპს გახსნით. აპი გადასმით ნუ დახურავთ: ამის შემდეგ iOS მას თავისით აღარ უშვებს.
      </Text>
      <Button label={`ავტომატური დაკავშირება: ${settings.auto ? 'ჩართულია' : 'გამორთულია'}`} selected={settings.auto} onPress={() => setAuto(!settings.auto)} />
      <Text style={s.text}>
        მდებარეობა საჭიროა, რომ აპმა ჩაკეტილ ტელეფონზე და სხვა აპის გახსნისასაც იმუშაოს და დაიმახსოვროს მარშრუტი და სად დგას მანქანა. აირჩიეთ „ყოველთვის“. ამ დროს ზემოთ მდებარეობის ლურჯი ნიშანი ჩანს. მდებარეობა ტელეფონში რჩება; თუ საიტს მიუთითებთ, იქაც გაიგზავნება.
      </Text>
      <Button label={`ფონური მუშაობა და მარშრუტი: ${settings.parking ? 'ჩართულია' : 'გამორთულია'}`} selected={settings.parking} onPress={() => setParking(!settings.parking)} />
    </View>
  );
}
