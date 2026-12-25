// Вразброс and Повтор toggles for the open player. Off: grey icon. On: white icon with a small dot
// under it (the usual music-app look); Повтор трека shows the «1» icon.
import { Repeat, Repeat1, Shuffle } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';

import { REPEAT_LABEL, usePlayMode } from '@/lib/playMode';
import { studio } from '@/theme';

function Toggle({ on, label, onPress, children }: { on: boolean; label: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      hitSlop={8}
      style={styles.btn}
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
    <Toggle on={on} label={on ? 'Вразброс включён' : 'Вразброс выключен'} onPress={toggle}>
      <Shuffle size={size} color={on ? studio.textStrong : studio.textSecondary} strokeWidth={2.2} />
    </Toggle>
  );
}

export function RepeatButton({ size = 20 }: { size?: number }) {
  const repeat = usePlayMode((s) => s.repeat);
  const cycle = usePlayMode((s) => s.cycleRepeat);
  const Icon = repeat === 'one' ? Repeat1 : Repeat;
  return (
    <Toggle on={repeat !== 'off'} label={REPEAT_LABEL[repeat]} onPress={cycle}>
      <Icon size={size} color={repeat !== 'off' ? studio.textStrong : studio.textSecondary} strokeWidth={2.2} />
    </Toggle>
  );
}

const styles = StyleSheet.create({
  btn: { width: 32, height: 44, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', bottom: 6, width: 4, height: 4, borderRadius: 2, backgroundColor: studio.textPrimary },
});
