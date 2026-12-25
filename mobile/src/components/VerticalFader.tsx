// Console fader from the «Пульт» mockup: slot, dB ticks, LED meter and a metal cap with a stem-colored line.
import { View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { studio, shine, isLight } from '@/theme';
import { useSlider } from './useSlider';

export const FADER_H = 220;
export const CAP = 34;
const SEG = 15;
/** Fader travel: top = +0 dB (1.0), bottom = -∞ (0). Ticks match the mockup scale. */
export const MARKS: [string, number][] = [
  ['0', 0],
  ['-6', 0.25],
  ['-12', 0.45],
  ['-24', 0.7],
  ['-∞', 1],
];

export function VerticalFader({
  value,
  onChange,
  onLive,
  color,
  level,
  label,
  disabled,
  height = FADER_H,
}: {
  value: number;
  onChange: (v: number) => void;
  /** Called often while dragging, for the sound. */
  onLive?: (v: number) => void;
  color: string;
  /** 0..1 meter level to light the LEDs (0 = dark). */
  level: number;
  label: string;
  disabled?: boolean;
  /** Fader length; the console fits it to the screen. */
  height?: number;
}) {
  const travel = Math.max(1, height - CAP);
  const { v, gesture } = useSlider({ value, onChange, onLive, axis: 'y', length: travel, invert: true });
  const capStyle = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - v.value) * travel }] }));
  const lit = Math.round(level * SEG);

  return (
    <GestureDetector gesture={gesture}>
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) =>
        onChange(Math.max(0, Math.min(1, value + (e.nativeEvent.actionName === 'increment' ? 0.05 : -0.05))))
      }
      style={{ width: 58, height, opacity: disabled ? 0.5 : 1 }}
    >
      {MARKS.map(([m, p]) => (
        <View
          key={m}
          style={{ position: 'absolute', left: 10, width: 24, height: 1, top: CAP / 2 + p * travel, backgroundColor: shine(0.12) }}
        />
      ))}
      <View style={{ position: 'absolute', left: 19, top: 0, width: 6, height, borderRadius: 3, backgroundColor: isLight() ? shine(0.22) : '#000' }} />
      {Array.from({ length: SEG }, (_, j) => {
        const on = SEG - j <= lit;
        const c = on ? (j < 2 ? (isLight() ? studio.textStrong : '#FFFFFF') : color) : isLight() ? shine(0.14) : '#161616';
        return (
          <View
            key={j}
            style={{
              position: 'absolute',
              left: 46,
              top: j * (height / SEG),
              width: 5,
              height: height / SEG - 3,
              borderRadius: 1,
              backgroundColor: c,
            }}
          />
        );
      })}
      <Animated.View
        style={[{
          position: 'absolute',
          left: 7,
          top: 0,
          width: 30,
          height: CAP,
          borderRadius: 5,
          backgroundColor: studio.textPrimary,
          borderTopWidth: 1,
          borderTopColor: isLight() ? '#55524C' : '#FFFFFF',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 4,
          shadowColor: '#000',
          shadowOpacity: isLight() ? 0.3 : 0.8,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 6 },
          elevation: 6,
        }, capStyle]}
      >
        <View style={{ width: 22, height: 2, backgroundColor: isLight() ? '#F7F5F0' : '#161616' }} />
        <View style={{ width: 22, height: 2, backgroundColor: isLight() ? '#A8A59D' : color }} />
      </Animated.View>
    </View>
    </GestureDetector>
  );
}
