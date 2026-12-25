// The record / platter, Hella Sound style (2026-11-26): no neon glow. A plain black platter with a
// paper rim, a ring of scratch ticks, a red needle mark that turns with it and the 4-quadrant stem
// label (or the cover) in the middle. Playing: spins in time with the track and a thin paper ring
// leaves it on every beat (locked to the player via lib/beat). Reduce Motion stops all of it.
import { memo, useEffect, useId, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, ClipPath, Defs, G, Image as SvgImage, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';

import { beatAnchor } from '@/lib/beat';
import { Mask, maskHeight } from './Mask';
import { brandMotion, STEM_ORDER, type StemId, night as studio, nightStem as stem } from '@/theme';
import type { Mix } from '@/lib/presets';
import { tr } from '@/lib/i18n';

type Props = {
  size: number;
  mix: Mix;
  playing?: boolean;
  glow?: boolean;
  bpm?: number | null;
  /** First beat in seconds, so the glow pulses on the track's own beats. */
  beatOffset?: number | null;
  /** Cover image: fills the centre label, cut to a circle (the stems still show in the glow). */
  cover?: string | null;
  /** Playback speed (Темп), so the record turns faster or slower with the music. */
  rate?: number;
  /** No cover: our logo on a black label instead of the 4 stem quarters (user, 2026-11-28). */
  logo?: boolean;
};

/** Hella Sound has no neon: the old stem-colored glow blobs stay off (kept for a quick revert). */
const STEM_GLOW = false;

/** With the logo the label is bigger, so the mask stays readable on a small record. */
const LOGO_LABEL = 1.4;
const LOGO_BG = '#0E0E0E';

/** Stopped: the record coasts down to a slow crawl instead of freezing (deg per second). */
const IDLE_DPS = 360 / (brandMotion.spinIdleMs / 1000);

const QUADRANT_START: Record<StemId, number> = { vocals: -90, drums: 0, bass: 90, other: 180 };
// Each glow blob sits toward its quadrant: vocals top, drums right, bass bottom, other left.
const BLOB_OFFSET: Record<StemId, [number, number]> = { vocals: [0, -1], drums: [1, 0], bass: [0, 1], other: [-1, 0] };

function arc(cx: number, cy: number, r: number, startDeg: number) {
  const a0 = (startDeg * Math.PI) / 180;
  const a1 = ((startDeg + 90) * Math.PI) / 180;
  return `M${cx},${cy} L${cx + r * Math.cos(a0)},${cy + r * Math.sin(a0)} A${r},${r} 0 0 1 ${cx + r * Math.cos(a1)},${cy + r * Math.sin(a1)} Z`;
}


export const Vinyl = memo(function Vinyl({ size, mix, playing = false, glow = true, bpm, beatOffset, cover, rate = 1, logo = false }: Props) {
  const reduceMotion = useReducedMotion();
  const spin = useSharedValue(0);
  const velocity = useSharedValue(IDLE_DPS);
  // Playing: one turn per bar (4 beats) of the track, so the label swings round in time with the
  // music; without a BPM, 33 1/3 rpm. Stopped: the record keeps a little momentum and slows to a
  // crawl; on play it spins up quickly, like a turntable platter (user asked, 2026-11-25).
  const playDps = bpm && bpm > 40 ? (360 * (bpm / 60) * Math.max(0.25, rate)) / 4 : (360 * 1000) / brandMotion.spinPlayMs;
  const target = useSharedValue(playing ? playDps : IDLE_DPS);
  useEffect(() => {
    target.value = playing ? playDps : IDLE_DPS;
  }, [playing, playDps, target]);
  const bps = (bpm && bpm > 40 ? bpm : 92) / 60;
  const off = beatOffset ?? 0;

  // Beat phase from the player's position: 0 on each beat, rising to 1 just before the next.
  // pulse = a kick-like decay that peaks on the beat, so every glow blob and the ring hit together.
  const phase = useSharedValue(0);
  const pulse = useSharedValue(0);
  const local = useSharedValue({ seq: -1, start: 0, pos: 0, rate: 1 });
  const beatClock = useFrameCallback((f) => {
    const a = beatAnchor.value;
    const l = local.value;
    const t = f.timestamp;
    if (a.seq !== l.seq) {
      // Re-anchor on each report, but keep the running clock if it is within 80 ms (no jitter).
      const predicted = l.pos + ((t - l.start) / 1000) * l.rate;
      const keep = l.seq >= 0 && Math.abs(predicted - a.pos) < 0.08;
      local.value = { seq: a.seq, start: t, pos: keep ? predicted : a.pos, rate: a.rate };
    }
    const L = local.value;
    const pos = L.pos + ((t - L.start) / 1000) * L.rate;
    const ph = ((((pos - off) * bps) % 1) + 1) % 1;
    phase.value = ph;
    pulse.value = Math.exp(-ph * 5);
  }, false);

  const platter = useFrameCallback((f) => {
    const dt = Math.min(0.1, (f.timeSincePreviousFrame ?? 16) / 1000);
    const v = velocity.value;
    const to = target.value;
    // Spin-up is quick (~0.25 s), the coast-down slow (~1.5 s), like a real platter.
    const tau = to > v ? 0.25 : 1.5;
    const next = v + (to - v) * (1 - Math.exp(-dt / tau));
    velocity.value = next;
    spin.value = (spin.value + next * dt) % 360;
  }, false);

  useEffect(() => {
    platter.setActive(!reduceMotion);
    return () => platter.setActive(false);
  }, [platter, reduceMotion]);

  useEffect(() => {
    beatClock.setActive(glow && playing && !reduceMotion);
    return () => beatClock.setActive(false);
  }, [beatClock, glow, playing, reduceMotion]);

  const spinStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));

  const disc = useMemo(() => {
    const c = size / 2;
    const grooves: number[] = [];
    const inner = size * 0.2;
    const outer = c - Math.max(2, size * 0.03);
    const step = Math.max(1.6, size / 110);
    for (let r = inner; r < outer * 0.8; r += step * 2.2) grooves.push(r);
    // Scratch ring: short paper ticks around the edge (only where they are big enough to read).
    const ticks: string[] = [];
    const rim = Math.max(1, size * 0.012);
    if (size >= 80) {
      const r1 = outer * 0.86;
      const r2 = outer * 0.95;
      for (let a = 0; a < 360; a += 8) {
        const t = (a * Math.PI) / 180;
        ticks.push(`M${c + r1 * Math.cos(t)},${c + r1 * Math.sin(t)} L${c + r2 * Math.cos(t)},${c + r2 * Math.sin(t)}`);
      }
    }
    return { c, grooves, ticks, rim, tickW: Math.max(1, size * 0.008), labelR: size * 0.18, hole: Math.max(1.5, size * 0.0175) };
  }, [size]);

  const sheenId = `sheen${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const clipId = `${sheenId}clip`;
  const glowSize = size * 1.05;
  const offset = size * 0.14;

  return (
    <View style={{ width: size, height: size }} accessibilityRole="image" accessibilityLabel={tr('Пластинка трека')}>
      {STEM_GLOW &&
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
            pulse={pulse}
          />
        ))}
      {glow && playing && !reduceMotion && <Ripple size={size} phase={phase} />}

      <Animated.View style={[StyleSheet.absoluteFill, spinStyle]}>
        <Svg width={size} height={size}>
          <Circle
            cx={disc.c}
            cy={disc.c}
            r={disc.c - disc.rim / 2}
            fill={studio.vinylBase}
            stroke={studio.textPrimary}
            strokeOpacity={0.85}
            strokeWidth={disc.rim}
          />
          <G>
            {disc.grooves.map((r, i) => (
              <Circle key={i} cx={disc.c} cy={disc.c} r={r} fill="none" stroke={studio.vinylGroove} strokeWidth={0.6} />
            ))}
          </G>
          {disc.ticks.length > 0 && (
            <Path d={disc.ticks.join(' ')} stroke={studio.textPrimary} strokeOpacity={0.5} strokeWidth={disc.tickW} />
          )}
          <Path
            d={`M${disc.c},${disc.rim + 1} L${disc.c},${disc.c - disc.labelR * (logo && !cover ? LOGO_LABEL : 1) - size * 0.06}`}
            stroke={studio.textPrimary}
            strokeWidth={Math.max(1.5, size * 0.022)}
            strokeLinecap="round"
          />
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
          {!cover && logo && <Circle cx={disc.c} cy={disc.c} r={disc.labelR * LOGO_LABEL} fill={LOGO_BG} stroke={studio.textPrimary} strokeOpacity={0.5} strokeWidth={1} />}
          {!cover && !logo && STEM_ORDER.map((id) => (
            <Path key={`bg${id}`} d={arc(disc.c, disc.c, disc.labelR, QUADRANT_START[id])} fill={`${stem[id]}26`} />
          ))}
          {!cover && !logo && STEM_ORDER.map((id) =>
            mix[id] > 0.005 ? (
              <Path
                key={id}
                d={arc(disc.c, disc.c, disc.labelR * Math.sqrt(Math.min(1, mix[id])), QUADRANT_START[id])}
                fill={stem[id]}
              />
            ) : null,
          )}
          <Circle cx={disc.c} cy={disc.c} r={disc.labelR + Math.max(1, size * 0.012)} fill="none" stroke={studio.textPrimary} strokeOpacity={0.3} strokeWidth={1} />
          {!(logo && !cover) && (
            <Circle cx={disc.c} cy={disc.c} r={disc.hole} fill={studio.backgroundBody} stroke="#FFFFFF33" strokeWidth={0.75} />
          )}
        </Svg>
        {logo && !cover ? <LabelLogo size={size} labelR={disc.labelR * LOGO_LABEL} /> : null}
      </Animated.View>

      {/* Sheen stays still while the record turns under it: two soft diagonal light bands. */}
      <Svg width={size} height={size} style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <LinearGradient id={sheenId} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0.18" stopColor="#FFFFFF" stopOpacity={0} />
            <Stop offset="0.3" stopColor="#FFFFFF" stopOpacity={0.06} />
            <Stop offset="0.42" stopColor="#FFFFFF" stopOpacity={0} />
            <Stop offset="0.6" stopColor="#FFFFFF" stopOpacity={0} />
            <Stop offset="0.72" stopColor="#FFFFFF" stopOpacity={0.04} />
            <Stop offset="0.84" stopColor="#FFFFFF" stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Circle cx={disc.c} cy={disc.c} r={disc.c - 1} fill={`url(#${sheenId})`} />
      </Svg>
    </View>
  );
});

// How far each stem's glow swells on the beat: drums hit hardest, the rest follow on the same beat.
const PEAK: Record<StemId, number> = {
  drums: brandMotion.kickScale,
  bass: brandMotion.bassScale,
  other: brandMotion.otherScale,
  vocals: brandMotion.vocalSwellScale,
};

function GlowBlob({
  id,
  level,
  size,
  left,
  top,
  playing,
  idle,
  pulse,
}: {
  id: StemId;
  level: number;
  size: number;
  left: number;
  top: number;
  playing: boolean;
  idle: boolean;
  pulse: SharedValue<number>;
}) {
  const breathe = useSharedValue(1);

  useEffect(() => {
    cancelAnimation(breathe);
    breathe.value = 1;
    if (level <= 0 || !idle) return;
    breathe.value = withRepeat(
      withSequence(
        withTiming(1.1, { duration: brandMotion.glowBreatheMs / 2, easing: Easing.inOut(Easing.sin) }),
        withTiming(0.9, { duration: brandMotion.glowBreatheMs / 2, easing: Easing.inOut(Easing.sin) }),
      ),
      -1,
    );
  }, [level, idle, breathe]);

  const peak = PEAK[id];
  const style = useAnimatedStyle(() => ({
    transform: [{ scale: playing ? 0.94 + (peak - 0.94) * pulse.value : breathe.value }],
  }));
  if (level <= 0) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: 'absolute', left, top, width: size, height: size, opacity: 0.2 + 0.7 * level }, style]}
    >
      <Blob id={id} size={size} />
    </Animated.View>
  );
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

/** Thin ring that leaves the record on every beat and fades out before the next one. */
function Ripple({ size, phase }: { size: number; phase: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({
    opacity: 0.55 * (1 - phase.value),
    transform: [{ scale: 1 + (brandMotion.rippleScale - 1) * Math.sqrt(phase.value) }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { borderRadius: size / 2, borderWidth: 1, borderColor: `${studio.textPrimary}66` }, style]}
    />
  );
}

/** The logo mask centred on the label, turning with the record. */
function LabelLogo({ size, labelR }: { size: number; labelR: number }) {
  const w = labelR * 1.22;
  const h = maskHeight(w, false);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: size / 2 - w / 2, top: size / 2 - h / 2 }}>
      <Mask width={w} cable={false} color={studio.textPrimary} />
    </View>
  );
}
