import { Text } from 'react-native';
import { useObdContext } from '../ObdContext';
import { Fold, s, Toggle } from './ui';

/** What the app does without being asked. */
export function Automatic() {
  const { settings, setAuto, setParking } = useObdContext();
  return (
    <Fold title="ავტომატურად" state={`დაკავშირება ${settings.auto ? 'ჩართულია' : 'გამორთულია'}, ფონური მუშაობა ${settings.parking ? 'ჩართულია' : 'გამორთულია'}`}>
      <Toggle label="ავტომატური დაკავშირება" on={settings.auto} onChange={setAuto} />
      <Text style={s.dim}>
        ერთხელ წარმატებული კავშირის შემდეგ აპი იმავე ადაპტერს თავისით უკავშირდება: Bluetooth-ით ფონურ რეჟიმშიც, Wi-Fi-ით კი მაშინ, როცა აპს გახსნით. აპი გადასმით ნუ დახურავთ: ამის შემდეგ iOS მას თავისით აღარ უშვებს.
      </Text>
      <Toggle label="ფონური მუშაობა და მარშრუტი" on={settings.parking} onChange={setParking} />
      <Text style={s.dim}>
        მდებარეობა საჭიროა, რომ აპმა ჩაკეტილ ტელეფონზე და სხვა აპის გახსნისასაც იმუშაოს და დაიმახსოვროს მარშრუტი და სად დგას მანქანა. აირჩიეთ „ყოველთვის“. ამ დროს ზემოთ მდებარეობის ლურჯი ნიშანი ჩანს. მდებარეობა ტელეფონში რჩება; თუ საიტს მიუთითებთ, იქაც გაიგზავნება.
      </Text>
    </Fold>
  );
}
