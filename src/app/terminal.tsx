import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, type ScrollViewInstance, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, C, s } from '../components/ui';
import { useObdContext } from '../ObdContext';
import { readOnly, visible } from '../obd/terminal';
import type { Transport } from '../obd/transport';
import { explain } from '../useObd';

/** The adapter needs a moment after the app's own link has ended. */
const HANDOVER_MS = 1000;
const MAX_LINES = 400;
const EXAMPLES = [
  ['ATI', 'ადაპტერი'],
  ['ATRV', 'ძაბვა'],
  ['0100', 'მანქანა'],
  ['010C', 'ბრუნები'],
  ['0902', 'VIN'],
  ['03', 'კოდები'],
];

/** Shows exactly what the adapter answers to a typed command. Only questions are sent, see obd/terminal.ts. */
export default function Terminal() {
  const { lend, settings } = useObdContext();
  const router = useRouter();
  const [state, setState] = useState<'opening' | 'open' | 'closed'>('opening');
  const [log, setLog] = useState('');
  const [typed, setTyped] = useState('');
  const [lineFeed, setLineFeed] = useState(false);
  const [refused, setRefused] = useState(false);
  const link = useRef<Transport>(undefined);
  const scroll = useRef<ScrollViewInstance>(null);
  const bluetooth = useRef(settings.link === 'ble').current;

  const print = useCallback((text: string) => setLog((old) => (old + text).split('\n').slice(-MAX_LINES).join('\n')), []);

  useEffect(() => {
    const { transport, giveBack } = lend();
    link.current = transport;
    let left = false;
    const timer = setTimeout(async () => {
      if (!transport) {
        print('ჯერ „დაკავშირების“ გვერდზე იპოვეთ Bluetooth ადაპტერი.\n');
        return setState('closed');
      }
      transport.onData = (x) => !left && print(visible(x));
      transport.onClose = () => {
        if (left) return;
        print('\n[კავშირი გაწყდა]\n');
        setState('closed');
      };
      try {
        await transport.open();
        if (left) return;
        print('[დაკავშირებულია]\n');
        setState('open');
      } catch (e) {
        if (left) return;
        print(`[${explain(e, bluetooth)}]\n`);
        setState('closed');
      }
    }, HANDOVER_MS);
    return () => {
      left = true;
      clearTimeout(timer);
      transport?.close();
      giveBack();
    };
  }, [lend, print, bluetooth]);

  const send = (text: string) => {
    const cmd = readOnly(text);
    setRefused(!cmd);
    if (!cmd || state !== 'open') return;
    print(`\n→ ${cmd}\n`);
    link.current?.write(cmd + (lineFeed ? '\r\n' : '\r'));
    setTyped('');
  };

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView behavior="padding" style={st.page}>
        <View style={s.row}>
          <Text style={[s.title, s.half]} accessibilityRole="header">ტერმინალი</Text>
          <Button label="დახურვა" onPress={() => (router.canGoBack() ? router.back() : router.replace('/connect'))} />
        </View>
        <Text style={state === 'open' ? s.ok : s.dim}>
          {bluetooth ? 'Bluetooth' : 'Wi-Fi'} · {state === 'open' ? 'დაკავშირებულია' : state === 'opening' ? 'უკავშირდება…' : 'კავშირი არ არის'}
        </Text>
        <ScrollView ref={scroll} style={st.log} contentContainerStyle={st.logInside} keyboardShouldPersistTaps="handled" onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
          <Text style={[s.report, st.text]} selectable>{log}</Text>
        </ScrollView>
        {refused && <Text style={s.error} accessibilityRole="alert">ეს ბრძანება არ გაიგზავნა. ტერმინალი მხოლოდ წამკითხველ ბრძანებებს აგზავნის: კოდების წაშლა და მანქანაში ჩაწერა აქედან არ შეიძლება.</Text>}
        <ScrollView horizontal style={st.examples} contentContainerStyle={s.row} keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}>
          {EXAMPLES.map(([cmd, what]) => (
            <Button key={cmd} label={`${cmd} · ${what}`} disabled={state !== 'open'} onPress={() => send(cmd)} />
          ))}
        </ScrollView>
        <View style={s.row}>
          <View style={s.half}>
            <TextInput style={[s.input, st.typed]} value={typed} onChangeText={setTyped} onSubmitEditing={() => send(typed)} submitBehavior="submit" returnKeyType="send" accessibilityLabel="ბრძანება" placeholder="მაგ. 010C" placeholderTextColor={C.dim} autoCapitalize="characters" autoCorrect={false} spellCheck={false} keyboardType="ascii-capable" />
          </View>
          <Button primary label="გაგზავნა" disabled={state !== 'open' || !typed.trim()} onPress={() => send(typed)} />
        </View>
        <View style={s.row}>
          <View style={s.half}>
            <Button label={`ბოლოში: ${lineFeed ? 'CR+LF' : 'CR'}`} selected={lineFeed} onPress={() => setLineFeed(!lineFeed)} />
          </View>
          <View style={s.half}>
            <Button label="გაზიარება" disabled={!log} onPress={() => Share.share({ message: log }).catch(() => {})} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  page: { flex: 1, padding: 16, gap: 10, width: '100%', maxWidth: 640, alignSelf: 'center' },
  log: { flex: 1, backgroundColor: C.card, borderRadius: 14 },
  logInside: { padding: 12 },
  text: { color: C.text, fontSize: 14, lineHeight: 20 },
  examples: { flexGrow: 0 },
  typed: { fontFamily: 'Menlo' },
});
