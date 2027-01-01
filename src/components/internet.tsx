import { useState } from 'react';
import { Text } from 'react-native';
import { Button, Fold, s } from './ui';

const INTERNET_TEST_URL = 'https://www.apple.com/library/test/success.html';
const INTERNET_TIMEOUT_MS = 6000;

/** Shows whether cellular data still works while the phone is on the adapter's Wi-Fi. */
export function Internet() {
  const [state, setState] = useState<'unknown' | 'checking' | 'yes' | 'no'>('unknown');
  const check = async () => {
    setState('checking');
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), INTERNET_TIMEOUT_MS);
    try {
      const r = await fetch(`${INTERNET_TEST_URL}?t=${Date.now()}`, { signal: abort.signal });
      setState((await r.text()).includes('Success') ? 'yes' : 'no');
    } catch {
      setState('no');
    } finally {
      clearTimeout(timer);
    }
  };
  return (
    <Fold title="ინტერნეტი" state="მუშაობს თუ არა ადაპტერის Wi-Fi-სთან ერთად">
      {state === 'yes' && <Text style={s.ok}>ინტერნეტი მუშაობს</Text>}
      {state === 'no' && (
        <Text style={s.text}>
          ინტერნეტი არ არის. თუ მობილური ინტერნეტი ჩართულია: პარამეტრები → Wi-Fi → ადაპტერის ქსელთან (i) → IP-ის კონფიგურაცია → ხელით. IP: 192.168.0.2, ნიღაბი: 255.255.255.0, როუტერი ცარიელი დატოვეთ.
        </Text>
      )}
      <Button label={state === 'checking' ? 'მოწმდება…' : 'შემოწმება'} disabled={state === 'checking'} onPress={check} />
    </Fold>
  );
}
