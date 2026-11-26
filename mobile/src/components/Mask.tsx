// The Hella Sound mask: a classic hockey-mask silhouette (round chin, no sharp corner), strap tabs on
// the sides, a 3.5 mm jack on top instead of the strap, a red sound wave on the forehead and a mouth
// made of 5 columns of holes that work as an equalizer: they light up red and jump while music plays.
// Ported from the approved concept (https://claude.ai/artifact/6NZJwbNPP2eepsXFHByVXN, v3).
// Grain lives only on the mask itself (user, 2026-11-26), drawn as fixed speckles inside the outline.
import { memo, useEffect, useId, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { stem, studio } from '@/theme';

const P = studio.textPrimary;
const INK = studio.backgroundBody;
const RED = studio.red;

const OUTLINE =
  'M200,60 C292,60 346,116 350,206 C354,292 334,372 294,426 C266,462 236,480 200,480 C164,480 134,462 106,426 C66,372 46,292 50,206 C54,116 108,60 200,60Z';
const EQX = [158, 179, 200, 221, 242];
const EQB = 444;
const EQS = 20;
export const EQ_IDLE = [2, 4, 3, 4, 2];

const sym = (a: [number, number][]) => a.flatMap(([x, y]) => [[x, y], [400 - x, y]] as [number, number][]);
const HOLES: [number, number][] = [
  ...sym([[172, 112], [158, 142], [150, 174], [172, 204], [124, 128], [104, 166], [96, 206]]),
  ...sym([[82, 262], [86, 298], [96, 332], [110, 364], [128, 392]]),
  [200, 214],
];

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

// Fixed speckles for the toner grain (same on every mask, so it never flickers).
const GRAIN = (() => {
  const r = rng(4242);
  const out: { x: number; y: number; r: number; o: number; light: boolean }[] = [];
  for (let i = 0; i < 340; i++) {
    out.push({ x: 50 + r() * 300, y: 60 + r() * 420, r: 0.8 + r() * 1.6, o: 0.12 + r() * 0.22, light: r() > 0.7 });
  }
  return out;
})();

type Props = {
  /** Width in points; height follows the mask's 4:5 box (or the icon crop without the cable). */
  width: number;
  /** Show the jack on top (and the cable going up off the mask). */
  cable?: boolean;
  /** Heights of the 5 forehead wave bars (the default avatar varies them). */
  wave?: number[];
  /** Mouth EQ jumps (to the beat when bpm is known). Off with Reduce Motion. */
  live?: boolean;
  bpm?: number | null;
  /** Fixed EQ levels 0..4 per column when not live. */
  levels?: number[];
  /** Leave out the grain (tiny avatars). */
  grain?: boolean;
};

export function maskHeight(width: number, cable = true) {
  return cable ? (width * 540) / 400 : (width * 450) / 400;
}

export const Mask = memo(function Mask({ width, cable = true, wave, live, bpm, levels, grain }: Props) {
  const height = maskHeight(width, cable);
  const vb = cable ? '0 -30 400 540' : '0 40 400 450';
  return (
    <View style={{ width, height }} pointerEvents="none" accessibilityRole="image" accessibilityLabel="Маска Hella Sound">
      <MaskBody width={width} height={height} viewBox={vb} cable={cable} wave={wave} grain={grain ?? width >= 56} />
      <MaskEq width={width} height={height} viewBox={vb} live={!!live} bpm={bpm} levels={levels} />
    </View>
  );
});

const MaskBody = memo(function MaskBody({
  width,
  height,
  viewBox,
  cable,
  wave,
  grain,
}: {
  width: number;
  height: number;
  viewBox: string;
  cable: boolean;
  wave?: number[];
  grain: boolean;
}) {
  const id = `m${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const bars = wave ?? [10, 22, 34, 22, 10];
  return (
    <Svg width={width} height={height} viewBox={viewBox} style={{ position: 'absolute' }}>
      <Defs>
        <RadialGradient id={`g${id}`} cx="50%" cy="34%" r="72%">
          <Stop offset="0" stopColor="#ffffff" />
          <Stop offset="0.5" stopColor={P} />
          <Stop offset="0.85" stopColor="#9a9894" />
          <Stop offset="1" stopColor="#4a4946" />
        </RadialGradient>
        <LinearGradient id={`n${id}`} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={INK} stopOpacity={0.35} />
          <Stop offset="0.45" stopColor="#fff" stopOpacity={0.5} />
          <Stop offset="0.55" stopColor="#fff" stopOpacity={0.5} />
          <Stop offset="1" stopColor={INK} stopOpacity={0.45} />
        </LinearGradient>
        <RadialGradient id={`s${id}`} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={INK} stopOpacity={0.55} />
          <Stop offset="1" stopColor={INK} stopOpacity={0} />
        </RadialGradient>
        <ClipPath id={`c${id}`}>
          <Path d={OUTLINE} />
        </ClipPath>
      </Defs>
      {cable ? <Path d="M200,8 V-300" stroke={P} strokeWidth={7} /> : null}
      <G fill="#1b1b1b" stroke="#444" strokeWidth={2}>
        <Rect x={36} y={206} width={24} height={44} rx={4} />
        <Rect x={340} y={206} width={24} height={44} rx={4} />
      </G>
      <G fill="#666">
        <Circle cx={47} cy={228} r={4} />
        <Circle cx={353} cy={228} r={4} />
      </G>
      <Path d={OUTLINE} fill={`url(#g${id})`} />
      <G clipPath={`url(#c${id})`}>
        <Ellipse cx={200} cy={244} rx={150} ry={34} fill={INK} opacity={0.1} />
        <Ellipse cx={148} cy={270} rx={56} ry={40} fill={`url(#s${id})`} />
        <Ellipse cx={252} cy={270} rx={56} ry={40} fill={`url(#s${id})`} />
        <Path
          d="M184,222 C180,262 172,300 176,320 C182,336 218,336 224,320 C228,300 220,262 216,222 Q200,212 184,222Z"
          fill={`url(#n${id})`}
        />
        <Ellipse cx={200} cy={336} rx={26} ry={7} fill={INK} opacity={0.18} />
        <Ellipse cx={148} cy={252} rx={38} ry={25} fill={INK} transform="rotate(8 148 252)" />
        <Ellipse cx={252} cy={252} rx={38} ry={25} fill={INK} transform="rotate(-8 252 252)" />
        {grain
          ? GRAIN.map((g, i) => <Circle key={i} cx={g.x} cy={g.y} r={g.r} fill={g.light ? '#fff' : INK} opacity={g.o} />)
          : null}
        {HOLES.map(([x, y], i) => (
          <G key={i}>
            <Circle cx={x} cy={y} r={7.5} fill={INK} />
            <Path
              d={`M${x - 7.5 * 0.75},${y + 7.5 * 0.45} A7.5,7.5 0 0 0 ${x + 7.5 * 0.75},${y + 7.5 * 0.45}`}
              stroke={P}
              strokeOpacity={0.6}
              strokeWidth={1.6}
              fill="none"
            />
          </G>
        ))}
        {bars.map((h, i) => (
          <Rect key={i} x={172 + i * 12} y={150 - h / 2} width={7} height={h} rx={3.5} fill={RED} />
        ))}
      </G>
      {cable ? (
        <G>
          <Rect x={187} y={48} width={26} height={24} rx={3} fill={INK} stroke={P} strokeWidth={3} />
          <Rect x={191} y={20} width={18} height={28} fill={P} />
          <Rect x={191} y={28} width={18} height={3} fill={INK} />
          <Rect x={191} y={36} width={18} height={3} fill={INK} />
          <Path d="M191,20 Q191,6 200,4 Q209,6 209,20Z" fill={RED} />
        </G>
      ) : null}
    </Svg>
  );
});

/** The mouth: 5 columns × 4 holes. Re-renders on its own so the rest of the mask stays still. */
function MaskEq({
  width,
  height,
  viewBox,
  live,
  bpm,
  levels,
}: {
  width: number;
  height: number;
  viewBox: string;
  live: boolean;
  bpm?: number | null;
  levels?: number[];
}) {
  const reduce = useReducedMotion();
  const [lv, setLv] = useState<number[]>(levels ?? EQ_IDLE);
  const run = live && !reduce;
  // Eighth notes of the track when its tempo is known, else the concept's 160 ms.
  const step = bpm && bpm > 40 ? Math.max(110, Math.min(400, 30000 / bpm)) : 160;
  useEffect(() => {
    if (!run) {
      setLv(levels ?? EQ_IDLE);
      return;
    }
    const t = setInterval(() => setLv(EQ_IDLE.map(() => 1 + Math.floor(Math.random() * 4))), step);
    return () => clearInterval(t);
  }, [run, step, levels]);
  const dots = useMemo(() => EQX.flatMap((x, c) => [0, 1, 2, 3].map((k) => ({ x, c, k }))), []);
  return (
    <Svg width={width} height={height} viewBox={viewBox} style={{ position: 'absolute' }}>
      {dots.map(({ x, c, k }) => (
        <Circle key={`${c}${k}`} cx={x} cy={EQB - k * EQS} r={7.5} fill={k < (lv[c] ?? 0) ? RED : INK} />
      ))}
    </Svg>
  );
}

// ---------------------------------------------------------------------------
// Default avatar: a mini mask on a disc in one of the stem colors (or red), with its own forehead
// wave, picked from the user's id or name so profiles don't all look the same.
// ---------------------------------------------------------------------------

const AVATARS: [string, number[]][] = [
  [stem.vocals, [12, 26, 34, 18, 8]],
  [stem.drums, [30, 12, 30, 12, 30]],
  [stem.bass, [8, 18, 34, 18, 8]],
  [stem.other, [20, 34, 10, 26, 16]],
  [RED, [34, 24, 14, 24, 34]],
];

export function avatarIndex(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return h % AVATARS.length;
}

export const MaskAvatar = memo(function MaskAvatar({ diameter, seed }: { diameter: number; seed: string }) {
  const [bg, wave] = AVATARS[avatarIndex(seed || 'hella')];
  const w = diameter * 0.72;
  return (
    <View
      style={{
        width: diameter,
        height: diameter,
        borderRadius: diameter / 2,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      <Mask width={w} cable={false} wave={wave} levels={[1, 2, 2, 2, 1]} grain={diameter >= 72} />
    </View>
  );
});

// ---------------------------------------------------------------------------
// Wordmark: HELLA SOUND in Oswald Bold with the S in red (as in the concept's top bar).
// ---------------------------------------------------------------------------
export { Wordmark } from './Wordmark';
