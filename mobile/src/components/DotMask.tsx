// The track art mask drawn as a halftone (user, 2026-11-28: «квадрат из точек и из точек должна быть
// нарисована маска, и она должна быть динамичной под бит»). The whole square is one dot lattice: dim
// grey dots for the background, and on the mask the same dots grow with the mask's brightness, like a
// xerox halftone, so the mask is made of dots instead of being a picture pasted on a dotted card.
// Eye sockets and vent holes are dots that are missing. On each beat the bright dots swell and a ring
// of red dots flashes round the mask; the mouth is made of the same small dots and fills red in eighths
// while the track plays (user, 2026-12-05: not big white dots that stand out).
import { memo, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Defs, Pattern, Rect } from 'react-native-svg';

import { artColor } from '@/lib/artColor';
import { useBeatPulse } from '@/lib/beat';
import { buildMaskDots, eqFill, eqJump, type Dot } from '@/lib/maskDots';
import { brandRed, studio } from '@/theme';
import { tr } from '@/lib/i18n';

const PAPER = studio.textPrimary;
const RED = brandRed;

function build(width: number, height: number) {
  const H = height * 0.9;
  return buildMaskDots({
    width,
    height,
    scale: H / 420,
    cx: width / 2,
    top: (height - H) / 2,
    pitch: Math.max(3.5, Math.min(8, H / 48)),
    ring: true,
  });
}

const Dots = memo(function Dots({ dots, fill, w, h }: { dots: Dot[]; fill: string; w: number; h: number }) {
  return (
    <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
      {dots.map((d, k) => (
        <Circle key={k} cx={d.x} cy={d.y} r={d.r} fill={fill} />
      ))}
    </Svg>
  );
});

function Beat({ pulse, gain, children }: { pulse: SharedValue<number>; gain: number; children: React.ReactNode }) {
  const style = useAnimatedStyle(() => ({ opacity: Math.min(1, pulse.value * gain) }));
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>{children}</Animated.View>;
}

export const DotMask = memo(function DotMask({
  width,
  height,
  seed,
  playing,
  bpm,
  beatBpm,
  beatOffset,
}: {
  width: number;
  height: number;
  /** Track or post id: picks the dark colour behind the mask (lib/artColor.ts). */
  seed: string;
  playing: boolean;
  /** Tempo as heard (with the Темп tool), for the mouth EQ steps. */
  bpm?: number | null;
  /** The track's own BPM and first-beat offset, for the beat clock on the media position. */
  beatBpm?: number | null;
  beatOffset?: number | null;
}) {
  const reduce = useReducedMotion();
  const color = artColor(seed);
  const live = playing && !reduce;
  const art = useMemo(() => build(width, height), [width, height]);
  const pulse = useBeatPulse(beatBpm, beatOffset, live);
  return (
    <View style={{ width, height }} pointerEvents="none" accessibilityRole="image" accessibilityLabel={tr('Маска Hella Sound из точек')}>
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        <Defs>
          <Pattern id={`dots-${color.id}`} width={art.p} height={art.p} patternUnits="userSpaceOnUse">
            <Circle cx={art.p / 2} cy={art.p / 2} r={art.p * 0.17} fill={color.dot} />
          </Pattern>
        </Defs>
        <Rect width={width} height={height} fill={color.base} />
        <Rect width={width} height={height} fill={`url(#dots-${color.id})`} />
      </Svg>
      <Beat pulse={pulse} gain={1}>
        <Dots dots={art.ring} fill={RED} w={width} h={height} />
      </Beat>
      <Dots dots={art.dots} fill={PAPER} w={width} h={height} />
      <Beat pulse={pulse} gain={0.9}>
        <Dots dots={art.swell} fill={PAPER} w={width} h={height} />
      </Beat>
      <Dots dots={art.wave} fill={RED} w={width} h={height} />
      <MouthEq eq={art.eq} live={live} bpm={bpm} w={width} h={height} />
    </View>
  );
});

/** Mouth EQ: re-renders on its own so the big lattice stays still. Its dots are the face's own small
 *  dots: paper when silent (the mouth looks like the rest of the mask), filling red to the beat. */
const SILENT = [0, 0, 0, 0, 0];
function MouthEq({ eq, live, bpm, w, h }: { eq: Dot[][]; live: boolean; bpm?: number | null; w: number; h: number }) {
  const [jump, setJump] = useState(SILENT);
  const step = bpm && bpm > 40 ? Math.max(110, Math.min(400, 30000 / bpm)) : 160;
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setJump(eqJump()), step);
    return () => clearInterval(t);
  }, [live, step]);
  const lv = eqFill(eq, live ? jump : SILENT);
  return (
    <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
      {eq.map((column, c) =>
        column.map((d, k) => (
          <Circle key={`${c}${k}`} cx={d.x} cy={d.y} r={d.r} fill={k < lv[c] ? RED : PAPER} />
        )),
      )}
    </Svg>
  );
}
