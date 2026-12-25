// Вразброс and Повтор toggles for the open player. Always a bright icon (user 2026-12-25: не тусклые);
// on: a light disc behind it and a small dot
// under it (the usual music-app look); Повтор трека shows the «1» icon.
import { Repeat, Repeat1, Shuffle } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';

import { REPEAT_LABEL, usePlayMode } from '@/lib/playMode';
import { studio, themed, tint } from '@/theme';
import { tr } from '@/lib/i18n';

function Toggle({ on, label, onPress, children }: { on: boolean; label: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      hitSlop={8}
      style={[styles.btn, on && styles.btnOn]}
    >
      {children}
      <View style={[styles.dot, { opacity: on ? 1 : 0 }]} />
    </Pressable>
  );
}

export function ShuffleButton({ size = 20 }: { size?: number }) {
  const on = usePlayMode((s) => s.shuffle);
  const toggle = usePlayMode((s) => s.toggleShuffle);
  return (
    <Toggle on={on} label={on ? tr('Вразброс включён') : tr('Вразброс выключен')} onPress={toggle}>
      <Shuffle size={size} color={studio.textStrong} strokeWidth={2.2} />
    </Toggle>
  );
}

export function RepeatButton({ size = 20 }: { size?: number }) {
  const repeat = usePlayMode((s) => s.repeat);
  const cycle = usePlayMode((s) => s.cycleRepeat);
  const Icon = repeat === 'one' ? Repeat1 : Repeat;
  return (
    <Toggle on={repeat !== 'off'} label={REPEAT_LABEL[repeat]} onPress={cycle}>
      <Icon size={size} color={studio.textStrong} strokeWidth={2.2} />
    </Toggle>
  );
}

const styles = themed(() => StyleSheet.create({
  btn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  // On: the icon sits on a light disc and gets the dot; off: the same bright icon alone.
  btnOn: { backgroundColor: tint(0.22) },
  dot: { position: 'absolute', bottom: 3, width: 4, height: 4, borderRadius: 2, backgroundColor: studio.textPrimary },
}));
