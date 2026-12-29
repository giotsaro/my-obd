import { requireOptionalNativeModule } from 'expo';

/** The live card on the lock screen and, from iOS 26, in CarPlay. */
export type Card = { car: string; coolant?: number; fuel?: number; volts?: number; codes?: number; warning: boolean };

const native = requireOptionalNativeModule<{ show: (c: Card) => Promise<boolean>; hide: () => Promise<void> }>('CarCard');

const EVERY_MS = 10000;
/** Also without a change, or the card would say that the link is gone. */
const REPEAT_MS = 45000;
let shown = { at: 0, text: '' };

export async function showCard(c: Card): Promise<void> {
  const text = JSON.stringify(c);
  const age = Date.now() - shown.at;
  if (!native || age < (text === shown.text ? REPEAT_MS : EVERY_MS)) return;
  shown = { at: Date.now(), text };
  // iOS puts a card up only while the app is open, so a failed try is repeated.
  if (!(await native.show(c).catch(() => false))) shown.text = '';
}

export async function hideCard(): Promise<void> {
  shown = { at: 0, text: '' };
  await native?.hide().catch(() => {});
}
