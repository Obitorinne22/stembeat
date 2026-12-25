// Hardware-style rotary knob from the console mockup: 270° arc ring, dark cap, white pointer.
// Drag up/down to turn; bipolar knobs light the arc from the centre (EQ, pan, filter).
import { Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedProps } from 'react-native-reanimated';
import Svg, { Circle, Defs, Line, Path, RadialGradient, Stop } from 'react-native-svg';

import { studio, type, font, isLight, night } from '@/theme';
import { useSlider } from './useSlider';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedLine = Animated.createAnimatedComponent(Line);

const START = 135; // degrees, measured clockwise from 3 o'clock: arc runs 135° → 405°

function polar(c: number, r: number, deg: number) {
  'worklet';
  const a = (deg * Math.PI) / 180;
  return { x: c + r * Math.cos(a), y: c + r * Math.sin(a) };
}

function arcPath(c: number, r: number, from: number, to: number) {
  'worklet';
  if (to - from < 0.5) return '';
  const a = polar(c, r, from);
  const b = polar(c, r, to);
  return `M${a.x},${a.y} A${r},${r} 0 ${to - from > 180 ? 1 : 0} 1 ${b.x},${b.y}`;
}

export function Knob({
  value,
  onChange,
  size = 52,
  night: dark,
  bipolar = false,
  label,
  valueText,
  color,
}: {
  value: number;
  onChange: (v: number) => void;
  size?: number;
  color?: string;
  /** On a screen that is dark in both themes (the DJ console). */
  night?: boolean;
  bipolar?: boolean;
  label: string;
  valueText?: string;
}) {
  const day = isLight() && !dark;
  const ink = dark ? night.textPrimary : studio.textPrimary;
  const ring = size + 10;
  const c = ring / 2;
  const r = ring / 2 - 2;
  const gid = `k${label.replace(/[^a-zA-Zа-яА-Я0-9]/g, '')}${size}`;

  const { v, gesture } = useSlider({ value, onChange, axis: 'xy', length: 160, invert: true });
  const arcProps = useAnimatedProps(() => {
    const at = START + 270 * v.value;
    const from = bipolar ? Math.min(START + 135, at) : START;
    const to = bipolar ? Math.max(START + 135, at) : at;
    return { d: arcPath(c, r, from, to) };
  });
  const pointerProps = useAnimatedProps(() => {
    const at = START + 270 * v.value;
    const a = polar(c, size * 0.14, at);
    const b = polar(c, size / 2 - 3, at);
    return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  });

  return (
    <View style={{ alignItems: 'center', gap: 4 }}>
      <GestureDetector gesture={gesture}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: valueText ?? `${Math.round(value * 100)}%` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) =>
          onChange(Math.max(0, Math.min(1, value + (e.nativeEvent.actionName === 'increment' ? 0.05 : -0.05))))
        }
      >
        <Svg width={ring} height={ring}>
          <Defs>
            <RadialGradient id={gid} cx="35%" cy="28%" r="75%">
              <Stop offset="0" stopColor={day ? '#FFFFFF' : '#444340'} />
              <Stop offset="0.58" stopColor={day ? '#F0EDE7' : '#161616'} />
              <Stop offset="1" stopColor={day ? '#DAD6CD' : '#111111'} />
            </RadialGradient>
          </Defs>
          <Path d={arcPath(c, r, START, START + 270)} stroke={day ? '#0A0A0A1F' : '#FFFFFF1A'} strokeWidth={3} fill="none" strokeLinecap="round" />
          <AnimatedPath animatedProps={arcProps} stroke={color ?? ink} strokeWidth={3} fill="none" strokeLinecap="round" />
          <Circle cx={c} cy={c} r={size / 2} fill={`url(#${gid})`} stroke={day ? '#CFCBC1' : '#121212'} strokeWidth={2} />
          <AnimatedLine
            animatedProps={pointerProps}
            stroke={ink}
            strokeWidth={2}
            strokeLinecap="round"
          />
        </Svg>
      </View>
      </GestureDetector>
      <Text style={[type.label, { fontSize: size > 30 ? 12 : 10, letterSpacing: 0, ...font.semibold }, dark && { color: night.textSecondary }]}>{label}</Text>
      {valueText !== undefined && <Text style={[type.mono, { fontSize: 11, color: ink }]}>{valueText}</Text>}
    </View>
  );
}
