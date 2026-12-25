// Our own on/off switch: no system green on Android or the web. Ink-and-paper pill, the knob
// slides with a transform only. On dark screens on = paper track + ink knob; on white panels
// (onLight) on = ink track + white knob.
import { useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet } from 'react-native';

import { dock, studio, themed, shine } from '@/theme';

const W = 50;
const H = 30;
const K = 24;

export function Toggle({ value, onValueChange, onLight, accessibilityLabel }: {
  value: boolean;
  onValueChange: (v: boolean) => void;
  onLight?: boolean;
  accessibilityLabel?: string;
}) {
  const [x] = useState(() => new Animated.Value(value ? 1 : 0));
  useEffect(() => {
    Animated.spring(x, { toValue: value ? 1 : 0, useNativeDriver: true, speed: 24, bounciness: 4 }).start();
  }, [value, x]);

  const onBg = onLight ? dock.ink : studio.textStrong;
  const offBg = onLight ? dock.highlight : shine(0.15);
  const knobOn = onLight ? dock.onInk : studio.backgroundBody;
  const knobOff = onLight ? dock.textSecondary : studio.textSecondary;

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value }}
      onPress={() => onValueChange(!value)}
      hitSlop={8}
      style={[styles.track, { backgroundColor: value ? onBg : offBg }]}
    >
      <Animated.View
        style={[
          styles.knob,
          { backgroundColor: value ? knobOn : knobOff },
          { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, W - K - 6] }) }] },
        ]}
      />
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  track: { width: W, height: H, borderRadius: H / 2, padding: 3, justifyContent: 'center' },
  knob: {
    width: K,
    height: K,
    borderRadius: K / 2,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
}));
