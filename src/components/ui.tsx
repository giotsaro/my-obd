import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { useObdContext } from '../ObdContext';

export const C = { bg: '#0E1116', card: '#181D25', line: '#2A313C', text: '#F2F4F7', dim: '#9BA5B4', accent: '#4DA3FF', red: '#FF6B61', green: '#4CC38A' };

export const formatTime = (iso: string) => new Date(iso).toLocaleString('ka-GE');
export const formatClock = (iso: string) => new Date(iso).toLocaleTimeString('ka-GE', { hour: '2-digit', minute: '2-digit' });

/** One tab: a title, the current error if any, and the content. */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  const { error } = useObdContext();
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled">
      <Text style={s.title} accessibilityRole="header">{title}</Text>
      {error && <Text style={s.error} accessibilityRole="alert">{error}</Text>}
      {children}
    </ScrollView>
  );
}

export function Button(p: { label: string; onPress: () => void; primary?: boolean; danger?: boolean; disabled?: boolean; selected?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: p.disabled, selected: p.selected }}
      disabled={p.disabled}
      onPress={p.onPress}
      style={({ pressed }) => [s.button, p.primary && s.primary, p.danger && s.danger, (pressed || p.disabled) && s.faded]}
    >
      <Text style={[s.buttonText, (p.primary || p.danger) && s.buttonTextDark]}>{p.label}</Text>
    </Pressable>
  );
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 640, alignSelf: 'center' },
  title: { color: C.text, fontSize: 28, fontWeight: '700' },
  heading: { color: C.text, fontSize: 18, fontWeight: '600' },
  text: { color: C.text, fontSize: 15, lineHeight: 21 },
  dim: { color: C.dim, fontSize: 13, lineHeight: 18 },
  ok: { color: C.green, fontSize: 15, fontWeight: '600' },
  error: { color: C.text, backgroundColor: '#4A1F1D', borderRadius: 12, padding: 14, fontSize: 15, lineHeight: 21 },
  warning: { color: C.bg, backgroundColor: '#FFC24B', borderRadius: 12, padding: 14, fontSize: 15, lineHeight: 21 },
  card: { backgroundColor: C.card, borderRadius: 14, padding: 16, gap: 10 },
  report: { color: C.dim, fontSize: 12, lineHeight: 17, fontFamily: 'Menlo' },
  half: { flex: 1 },
  group: { gap: 8 },
  row: { flexDirection: 'row', gap: 10 },
  host: { flex: 2, gap: 4 },
  port: { flex: 1, gap: 4 },
  input: { color: C.text, borderColor: C.line, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, height: 46, fontSize: 16, width: '100%' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { backgroundColor: C.card, borderRadius: 14, padding: 14, flexGrow: 1, flexBasis: '45%', gap: 4 },
  value: { color: C.text, fontSize: 30, fontWeight: '600', fontVariant: ['tabular-nums'] },
  unit: { color: C.dim, fontSize: 14, fontWeight: '400' },
  codeBox: { gap: 3, paddingBottom: 8 },
  code: { color: C.red, fontSize: 18, fontWeight: '700' },
  button: { minHeight: 46, borderRadius: 10, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  primary: { backgroundColor: C.accent, borderColor: C.accent },
  danger: { backgroundColor: C.red, borderColor: C.red },
  faded: { opacity: 0.55 },
  buttonText: { color: C.text, fontSize: 16, fontWeight: '600' },
  buttonTextDark: { color: C.bg },
});
