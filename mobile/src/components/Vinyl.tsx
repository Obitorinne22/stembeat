// The hero record: grooves, a still sheen, a 4-quadrant stem label and a stem-colored glow.
// Playing: spins at 1.8 s/turn and the glow pulses to the beat (drums every beat, bass every 2,
// other on 8ths, vocals swell). Idle: slow spin and breathing glow. Reduce Motion turns it all off.
// TODO: drive the blobs from live per-stem levels once the native player exposes metering.
import { memo, useEffect, useId, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, ClipPath, Defs, G, Image as SvgImage, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';

import { brandMotion, stem, STEM_ORDER, studio, type StemId } from '@/theme';
import type { Mix } from '@/lib/presets';

type Props = {
  size: number;
  mix: Mix;
  playing?: boolean;
  glow?: boolean;
  bpm?: number | null;
  /** Cover image: fills the centre label, cut to a circle (the stems still show in the glow). */
  cover?: string | null;
};

const QUADRANT_START: Record<StemId, number> = { vocals: -90, drums: 0, bass: 90, other: 180 };
// Each glow blob sits toward its quadrant: vocals top, drums right, bass bottom, other left.
const BLOB_OFFSET: Record<StemId, [number, number]> = { vocals: [0, -1], drums: [1, 0], bass: [0, 1], other: [-1, 0] };

function arc(cx: number, cy: number, r: number, startDeg: number) {
  const a0 = (startDeg * Math.PI) / 180;
  const a1 = ((startDeg + 90) * Math.PI) / 180;
  return `M${cx},${cy} L${cx + r * Math.cos(a0)},${cy + r * Math.sin(a0)} A${r},${r} 0 0 1 ${cx + r * Math.cos(a1)},${cy + r * Math.sin(a1)} Z`;
}


export const Vinyl = memo(function Vinyl({ size, mix, playing = false, glow = true, bpm, cover }: Props) {
  const reduceMotion = useReducedMotion();
  const spin = useSharedValue(0);
  const beat = 60000 / (bpm && bpm > 40 ? bpm : 92);

  useEffect(() => {
    cancelAnimation(spin);
    if (reduceMotion) return;
    const period = playing ? brandMotion.spinPlayMs : brandMotion.spinIdleMs;
    spin.value = spin.value % 360;
    spin.value = withRepeat(withTiming(spin.value + 360, { duration: period, easing: Easing.linear }), -1, false);
  }, [playing, reduceMotion, spin]);

  const spinStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));

  const disc = useMemo(() => {
    const c = size / 2;
    const grooves: number[] = [];
    const inner = size * 0.2;
    const outer = c - Math.max(2, size * 0.03);
    const step = Math.max(1.6, size / 110);
    for (let r = inner; r < outer; r += step) grooves.push(r);
    return { c, grooves, labelR: size * 0.18, hole: Math.max(1.5, size * 0.0175) };
  }, [size]);

  const sheenId = `sheen${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const clipId = `${sheenId}clip`;
  const glowSize = size * 1.05;
  const offset = size * 0.14;

  return (
    <View style={{ width: size, height: size }} accessibilityRole="image" accessibilityLabel="Пластинка трека">
      {glow &&
        STEM_ORDER.map((id) => (
          <GlowBlob
            key={id}
            id={id}
            level={mix[id]}
            size={glowSize}
            left={size / 2 - glowSize / 2 + BLOB_OFFSET[id][0] * offset}
            top={size / 2 - glowSize / 2 + BLOB_OFFSET[id][1] * offset}
            playing={playing && !reduceMotion}
            idle={!playing && !reduceMotion}
            beatMs={beat}
          />
        ))}
      {glow && playing && !reduceMotion && mix.drums > 0 && <Ripple size={size} beatMs={beat} />}

      <Animated.View style={[StyleSheet.absoluteFill, spinStyle]}>
        <Svg width={size} height={size}>
          <Circle cx={disc.c} cy={disc.c} r={disc.c - 0.5} fill={studio.vinylBase} stroke="#FFFFFF1F" strokeWidth={1} />
          <G>
            {disc.grooves.map((r, i) => (
              <Circle key={i} cx={disc.c} cy={disc.c} r={r} fill="none" stroke={studio.vinylGroove} strokeWidth={0.6} />
            ))}
          </G>
          {cover ? (
            <>
              <Defs>
                <ClipPath id={clipId}>
                  <Circle cx={disc.c} cy={disc.c} r={disc.labelR} />
                </ClipPath>
              </Defs>
              <SvgImage
                href={{ uri: cover }}
                x={disc.c - disc.labelR}
                y={disc.c - disc.labelR}
                width={disc.labelR * 2}
                height={disc.labelR * 2}
                preserveAspectRatio="xMidYMid slice"
                clipPath={`url(#${clipId})`}
              />
            </>
          ) : null}
          {/* Each quarter fills from the centre with its stem's volume (area follows the fader). */}
          {!cover && STEM_ORDER.map((id) => (
            <Path key={`bg${id}`} d={arc(disc.c, disc.c, disc.labelR, QUADRANT_START[id])} fill={`${stem[id]}26`} />
          ))}
          {!cover && STEM_ORDER.map((id) =>
            mix[id] > 0.005 ? (
              <Path
                key={id}
                d={arc(disc.c, disc.c, disc.labelR * Math.sqrt(Math.min(1, mix[id])), QUADRANT_START[id])}
                fill={stem[id]}
              />
            ) : null,
          )}
          <Circle cx={disc.c} cy={disc.c} r={disc.labelR + Math.max(1, size * 0.012)} fill="none" stroke="#FFFFFF14" strokeWidth={1} />
          <Circle cx={disc.c} cy={disc.c} r={disc.hole} fill={studio.backgroundBody} stroke="#FFFFFF33" strokeWidth={0.75} />
        </Svg>
      </Animated.View>

      {/* Sheen stays still while the record turns under it: two soft diagonal light bands. */}
      <Svg width={size} height={size} style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <LinearGradient id={sheenId} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0.18" stopColor="#FFFFFF" stopOpacity={0} />
            <Stop offset="0.3" stopColor="#FFFFFF" stopOpacity={0.12} />
            <Stop offset="0.42" stopColor="#FFFFFF" stopOpacity={0} />
            <Stop offset="0.6" stopColor="#FFFFFF" stopOpacity={0} />
            <Stop offset="0.72" stopColor="#FFFFFF" stopOpacity={0.07} />
            <Stop offset="0.84" stopColor="#FFFFFF" stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Circle cx={disc.c} cy={disc.c} r={disc.c - 1} fill={`url(#${sheenId})`} />
      </Svg>
    </View>
  );
});

function GlowBlob({
  id,
  level,
  size,
  left,
  top,
  playing,
  idle,
  beatMs,
}: {
  id: StemId;
  level: number;
  size: number;
  left: number;
  top: number;
  playing: boolean;
  idle: boolean;
  beatMs: number;
}) {
  const scale = useSharedValue(1);

  useEffect(() => {
    cancelAnimation(scale);
    scale.value = 1;
    if (level <= 0) return;
    if (playing) scale.value = beatLoop(id, beatMs);
    else if (idle) {
      scale.value = withRepeat(
        withSequence(
          withTiming(1.1, { duration: brandMotion.glowBreatheMs / 2, easing: Easing.inOut(Easing.sin) }),
          withTiming(0.9, { duration: brandMotion.glowBreatheMs / 2, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
      );
    }
  }, [id, level, playing, idle, beatMs, scale]);

  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  if (level <= 0) return null;
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left, top, width: size, height: size, opacity: 0.2 + 0.7 * level }, style]}>
      <Blob id={id} size={size} />
    </Animated.View>
  );
}

function beatLoop(id: StemId, beatMs: number) {
  const hit = (peak: number, attack: number, period: number) =>
    withRepeat(
      withSequence(
        withTiming(peak, { duration: attack, easing: Easing.out(Easing.quad) }),
        withTiming(0.92, { duration: period - attack, easing: Easing.out(Easing.cubic) }),
      ),
      -1,
    );
  switch (id) {
    case 'drums':
      return hit(brandMotion.kickScale, 40, beatMs);
    case 'bass':
      return hit(brandMotion.bassScale, 60, beatMs * 2);
    case 'other':
      return hit(brandMotion.otherScale, 30, beatMs / 2);
    default:
      return withRepeat(
        withSequence(
          withTiming(brandMotion.vocalSwellScale, { duration: beatMs * 2, easing: Easing.inOut(Easing.sin) }),
          withTiming(0.9, { duration: beatMs * 2, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
      );
  }
}

function Blob({ id, size }: { id: StemId; size: number }) {
  const gid = `g${id}${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <Svg width={size} height={size}>
      <Defs>
        <RadialGradient id={gid} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={stem[id]} stopOpacity={0.85} />
          <Stop offset="0.5" stopColor={stem[id]} stopOpacity={0.3} />
          <Stop offset="1" stopColor={stem[id]} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Circle cx={size / 2} cy={size / 2} r={size / 2} fill={`url(#${gid})`} />
    </Svg>
  );
}

function Ripple({ size, beatMs }: { size: number; beatMs: number }) {
  const t: SharedValue<number> = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: beatMs, easing: Easing.out(Easing.quad) }), -1, false);
    return () => cancelAnimation(t);
  }, [beatMs, t]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.55 * (1 - t.value),
    transform: [{ scale: 1 + (brandMotion.rippleScale - 1) * t.value }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { borderRadius: size / 2, borderWidth: 1, borderColor: `${stem.drums}80` }, style]}
    />
  );
}
