import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { useObdContext } from '../ObdContext';
import type { ClearAnswer } from '../remoteClear';
import type { SiteState } from '../useSite';
import { Button, C, formatTime, s } from './ui';

const PROBLEMS: Record<NonNullable<SiteState['error']>, string> = {
  ADDRESS: 'მისამართი არასწორია. ჩაწერეთ ისე, როგორც ბრაუზერში წერია: https://…',
  BAD_KEY: 'გასაღები არასწორია: უნდა იყოს მინიმუმ 16 ლათინური სიმბოლო, გამოტოვების გარეშე.',
  KEYCHAIN: 'გასაღები ტელეფონში ვერ შეინახა ან ვერ მოიძებნა. ჩაწერეთ თავიდან.',
  KEY: 'საიტმა გასაღები არ მიიღო. შეამოწმეთ და ჩაწერეთ თავიდან.',
  OFFLINE: 'საიტი მიუწვდომელია. აპი თავისით სცდის, როცა ინტერნეტი იქნება.',
  SERVER: 'საიტმა ვერ უპასუხა ისე, როგორც უნდა. აპი მოგვიანებით თავისით სცდის.',
  REFUSED: 'საიტმა მონაცემები არ მიიღო. აპსა და საიტს, სავარაუდოდ, სხვადასხვა ვერსია აქვს.',
};

const REASONS: Record<NonNullable<ClearAnswer['reason']>, string> = {
  running: 'მანქანა დაქოქილი იყო',
  unconfirmed: 'ვერ დადასტურდა, რომ მანქანა დაუქოქავია',
  new_codes: 'მანქანაში ისეთი კოდი იყო, რომელიც საიტზე ჯერ არ ჩანდა',
  wrong_car: 'ადაპტერი სხვა მანქანაში იყო',
  expired: 'მოთხოვნას ვადა გაუვიდა',
  car_refused: 'მანქანამ უარი თქვა',
  no_answer: 'კავშირი გაწყდა, ამიტომ შედეგი უცნობია',
};
const describe = (a: ClearAnswer) => {
  const left = a.after?.stored.length;
  if (a.status === 'done') return left ? `წაშლის შემდეგ კოდები დაბრუნდა: ${left}` : 'კოდები წაიშალა';
  return `${a.status === 'refused' ? 'კოდები არ წაიშალა' : 'წაშლა ვერ მოხერხდა'}: ${a.reason ? REASONS[a.reason] : ''}`;
};

/** Connects the app to the person's own site and shows what has reached it. */
export function Site() {
  const { site, settings, setRemoteClear, remoteAnswer } = useObdContext();
  const [address, setAddress] = useState('');
  const [key, setKey] = useState('');
  const problem = site.error && (
    <Text style={s.error} accessibilityRole="alert">
      {site.builtIn && site.error === 'KEY' ? 'საიტმა აპში ჩაშენებული გასაღები არ მიიღო. თუ საიტის გასაღები შეცვალეთ, აპი თავიდან უნდა აიწყოს.' : PROBLEMS[site.error]}
    </Text>
  );

  if (!site.address) {
    return (
      <View style={s.card}>
        <Text style={s.heading}>ჩემი საიტი</Text>
        <Text style={s.text}>ჩაწერეთ თქვენი საიტის მისამართი და გასაღები. აპი იქ გაგზავნის მგზავრობებს მარშრუტითა და გაჩერებებით, კოდებს, მაჩვენებლებსა და VIN-ს.</Text>
        <TextInput style={s.input} value={address} onChangeText={setAddress} accessibilityLabel="საიტის მისამართი" placeholder="https://…" placeholderTextColor={C.dim} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
        <TextInput style={s.input} value={key} onChangeText={setKey} accessibilityLabel="საიტის გასაღები" placeholder="გასაღები" placeholderTextColor={C.dim} autoCapitalize="none" autoCorrect={false} secureTextEntry />
        {problem}
        <Button primary label={site.busy ? 'მოწმდება…' : 'საიტთან დაკავშირება'} disabled={site.busy} onPress={() => site.join(address, key)} />
      </View>
    );
  }
  return (
    <View style={s.card}>
      <Text style={s.heading}>ჩემი საიტი</Text>
      <Text style={s.dim}>{site.address}</Text>
      {!problem && !site.busy && site.waiting === 0 && <Text style={s.ok}>ყველაფერი ატვირთულია{site.at ? ` · ${formatTime(site.at)}` : ''}</Text>}
      {site.busy && <Text style={s.text}>იტვირთება…</Text>}
      {!site.busy && !!site.waiting && <Text style={s.text}>ასატვირთია: {site.waiting}</Text>}
      {!!site.refused && <Text style={s.text}>საიტმა არ მიიღო ჩანაწერი: {site.refused}</Text>}
      {problem}
      <Text style={s.text}>
        ჩართვის შემდეგ კოდების წაშლა საიტიდანაც შეგეძლებათ. ტელეფონი მანქანასთან უნდა იყოს, ადაპტერსა და ინტერნეტთან დაკავშირებული, აპი კი გახსნილი, ან ფონური მუშაობა ჩართული. აპი კოდებს მხოლოდ ანთებაზე და დაუქოქავ მანქანაში წაშლის; თუ ამას ვერ დაადასტურებს, უარს იტყვის.
      </Text>
      <Button label={`კოდების წაშლა საიტიდან: ${settings.remoteClear ? 'ჩართულია' : 'გამორთულია'}`} selected={settings.remoteClear} onPress={() => setRemoteClear(!settings.remoteClear)} />
      {remoteAnswer && <Text style={s.dim}>საიტის ბოლო მოთხოვნა, {formatTime(remoteAnswer.at)}: {describe(remoteAnswer)}</Text>}
      <Button label="ახლავე ატვირთვა" disabled={site.busy} onPress={site.send} />
      {!site.builtIn && <Button label="საიტის მოხსნა აპიდან" onPress={site.leave} />}
    </View>
  );
}
