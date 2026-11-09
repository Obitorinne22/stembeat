// Hardware-style rotary knob from the console mockup: 270° arc ring, dark cap, white pointer.
// Drag up/down to turn; bipolar knobs light the arc from the centre (EQ, pan, filter).
import { useLayoutEffect, useRef, useState } from 'react';
import { PanResponder, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, Path, RadialGradient, Stop } from 'react-native-svg';

import { studio, type } from '@/theme';

const START = 135; // degrees, measured clockwise from 3 o'clock: arc runs 135° → 405°

function polar(c: number, r: number, deg: number) {
  const a = (deg * Math.PI) / 180;
  return { x: c + r * Math.cos(a), y: c + r * Math.sin(a) };
}

function arcPath(c: number, r: number, from: number, to: number) {
  if (to - from < 0.5) return '';
  const a = polar(c, r, from);
  const b = polar(c, r, to);
  return `M${a.x},${a.y} A${r},${r} 0 ${to - from > 180 ? 1 : 0} 1 ${b.x},${b.y}`;
}

export function Knob({
  value,
  onChange,
  size = 52,
  color = studio.textPrimary,
  bipolar = false,
  label,
  valueText,
}: {
  value: number;
  onChange: (v: number) => void;
  size?: number;
  color?: string;
  bipolar?: boolean;
  label: string;
  valueText?: string;
}) {
  const ring = size + 10;
  const c = ring / 2;
  const r = ring / 2 - 2;
  const at = START + 270 * value;
  const from = bipolar ? Math.min(START + 135, at) : START;
  const to = bipolar ? Math.max(START + 135, at) : at;
  const gid = `k${label.replace(/[^a-zA-Zа-яА-Я0-9]/g, '')}${size}`;

  const startValue = useRef(value);
  const latest = useRef({ value, onChange });
  useLayoutEffect(() => {
    latest.current = { value, onChange };
  }, [value, onChange]);

  // eslint-disable-next-line react-hooks/refs -- refs are read only inside gesture callbacks
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        startValue.current = latest.current.value;
      },
      onPanResponderMove: (_, g) => {
        const v = Math.max(0, Math.min(1, startValue.current - g.dy / 160));
        latest.current.onChange(Math.round(v * 100) / 100);
      },
    }),
  );

  return (
    <View style={{ alignItems: 'center', gap: 4 }}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: valueText ?? `${Math.round(value * 100)}%` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) =>
          onChange(Math.max(0, Math.min(1, value + (e.nativeEvent.actionName === 'increment' ? 0.05 : -0.05))))
        }
        {...pan.panHandlers}
      >
        <Svg width={ring} height={ring}>
          <Defs>
            <RadialGradient id={gid} cx="35%" cy="28%" r="75%">
              <Stop offset="0" stopColor="#44444D" />
              <Stop offset="0.58" stopColor="#1C1C22" />
              <Stop offset="1" stopColor="#111115" />
            </RadialGradient>
          </Defs>
          <Path d={arcPath(c, r, START, START + 270)} stroke="#FFFFFF1A" strokeWidth={3} fill="none" strokeLinecap="round" />
          <Path d={arcPath(c, r, from, to)} stroke={color} strokeWidth={3} fill="none" strokeLinecap="round" />
          <Circle cx={c} cy={c} r={size / 2} fill={`url(#${gid})`} stroke="#0B0B0E" strokeWidth={2} />
          <Line
            x1={polar(c, size * 0.14, at).x}
            y1={polar(c, size * 0.14, at).y}
            x2={polar(c, size / 2 - 3, at).x}
            y2={polar(c, size / 2 - 3, at).y}
            stroke={studio.textPrimary}
            strokeWidth={2}
            strokeLinecap="round"
          />
        </Svg>
      </View>
      <Text style={[type.label, { fontSize: size > 30 ? 10 : 8, letterSpacing: 1, fontFamily: 'Manrope_700Bold' }]}>{label}</Text>
      {valueText !== undefined && <Text style={[type.mono, { fontSize: 11, color: studio.textPrimary }]}>{valueText}</Text>}
    </View>
  );
}
