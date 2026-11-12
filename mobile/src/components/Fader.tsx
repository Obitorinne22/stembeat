// Stem fader: a soft capsule track with a glowing stem-colored fill and a thin white «stick» at
// its end (user asked, 2026-11-09, for something more current than a round thumb). The capsule
// thickens while held. Slide with the finger, or tap a point to jump there. Runs on the UI thread.
import { useState } from 'react';
import { View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useDerivedValue, withTiming } from 'react-native-reanimated';

import { studio } from '@/theme';
import { useSlider } from './useSlider';

const STICK_W = 4;

export function Fader({
  value,
  color,
  disabled,
  onChange,
  onLive,
  accessibilityLabel,
}: {
  value: number;
  color: string;
  disabled?: boolean;
  onChange: (v: number) => void;
  /** Called often while dragging, for the sound; `onChange` (the store) is called less often. */
  onLive?: (v: number) => void;
  accessibilityLabel: string;
}) {
  const [width, setWidth] = useState(0);
  const { v, active, size, gesture } = useSlider({ value, onChange, onLive, axis: 'x', length: width || 1, tapToJump: true });
  const grow = useDerivedValue(() => withTiming(active.value ? 1 : 0, { duration: 140 }));
  const tint = disabled ? studio.textMuted : color;

  const trackStyle = useAnimatedStyle(() => {
    const h = 6 + 6 * grow.value;
    return { height: h, borderRadius: h / 2 };
  });
  const fillStyle = useAnimatedStyle(() => ({ width: v.value * size.value }));
  const stickStyle = useAnimatedStyle(() => {
    const h = 20 + 10 * grow.value;
    const x = Math.max(0, Math.min(size.value - STICK_W, v.value * size.value - STICK_W / 2));
    return { height: h, marginTop: -h / 2, transform: [{ translateX: x }], opacity: v.value > 0.001 ? 1 : 0.5 };
  });

  return (
    <GestureDetector gesture={gesture}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100), text: `${Math.round(value * 100)}%` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) =>
          onChange(Math.max(0, Math.min(1, value + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))))
        }
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={{ flex: 1, height: 40, justifyContent: 'center', opacity: disabled ? 0.45 : 1 }}
      >
        <Animated.View pointerEvents="none" style={[{ backgroundColor: '#FFFFFF14', overflow: 'hidden' }, trackStyle]}>
          <Animated.View style={[{ height: '100%', backgroundColor: tint, borderRadius: 6 }, fillStyle]} />
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              left: 0,
              top: '50%',
              width: STICK_W,
              borderRadius: STICK_W / 2,
              backgroundColor: studio.textStrong,
              shadowColor: tint,
              shadowOpacity: 0.9,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 0 },
            },
            stickStyle,
          ]}
        />
      </View>
    </GestureDetector>
  );
}
