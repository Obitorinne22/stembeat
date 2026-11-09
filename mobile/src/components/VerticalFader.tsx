// Console fader from the «Пульт» mockup: slot, dB ticks, LED meter and a metal cap with a stem-colored line.
import { useLayoutEffect, useRef, useState } from 'react';
import { PanResponder, View } from 'react-native';

export const FADER_H = 220;
const CAP = 34;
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
  color,
  level,
  label,
  disabled,
}: {
  value: number;
  onChange: (v: number) => void;
  color: string;
  /** 0..1 meter level to light the LEDs (0 = dark). */
  level: number;
  label: string;
  disabled?: boolean;
}) {
  const latest = useRef({ value, onChange });
  const start = useRef(value);
  useLayoutEffect(() => {
    latest.current = { value, onChange };
  }, [value, onChange]);

  // eslint-disable-next-line react-hooks/refs -- refs are read only inside gesture callbacks
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        start.current = latest.current.value;
      },
      onPanResponderMove: (_, g) => {
        const v = Math.max(0, Math.min(1, start.current - g.dy / (FADER_H - CAP)));
        latest.current.onChange(Math.round(v * 100) / 100);
      },
    }),
  );

  const capTop = (1 - value) * (FADER_H - CAP);
  const lit = Math.round(level * SEG);

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) =>
        onChange(Math.max(0, Math.min(1, value + (e.nativeEvent.actionName === 'increment' ? 0.05 : -0.05))))
      }
      {...pan.panHandlers}
      style={{ width: 58, height: FADER_H, opacity: disabled ? 0.5 : 1 }}
    >
      {MARKS.map(([m, p]) => (
        <View
          key={m}
          style={{ position: 'absolute', left: 10, width: 24, height: 1, top: CAP / 2 + p * (FADER_H - CAP), backgroundColor: '#FFFFFF1F' }}
        />
      ))}
      <View style={{ position: 'absolute', left: 19, top: 0, width: 6, height: FADER_H, borderRadius: 3, backgroundColor: '#000' }} />
      {Array.from({ length: SEG }, (_, j) => {
        const on = SEG - j <= lit;
        const c = on ? (j < 2 ? '#FFFFFF' : color) : '#18181D';
        return (
          <View
            key={j}
            style={{
              position: 'absolute',
              left: 46,
              top: j * (FADER_H / SEG),
              width: 5,
              height: FADER_H / SEG - 3,
              borderRadius: 1,
              backgroundColor: c,
              shadowColor: c,
              shadowOpacity: on ? 0.9 : 0,
              shadowRadius: 4,
            }}
          />
        );
      })}
      <View
        style={{
          position: 'absolute',
          left: 7,
          top: capTop,
          width: 30,
          height: CAP,
          borderRadius: 5,
          backgroundColor: '#C8C8CE',
          borderTopWidth: 1,
          borderTopColor: '#FFFFFF',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 4,
          shadowColor: '#000',
          shadowOpacity: 0.8,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 6 },
          elevation: 6,
        }}
      >
        <View style={{ width: 22, height: 2, backgroundColor: '#1A1A1F' }} />
        <View style={{ width: 22, height: 2, backgroundColor: color }} />
      </View>
    </View>
  );
}
