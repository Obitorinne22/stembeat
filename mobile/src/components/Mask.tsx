// The Hella Sound mask logo, drawn as an LED sign of dots (user, 2026-11-28: the old raster-looking
// mask was rejected, «логотип надо доработать и поменять везде»). The grid is hand-drawn in
// lib/maskDots.ts (LOGO_GRID) so it reads even as a tiny icon; the app icons are rendered from the same
// grid by scripts/make-icons.mjs. Paper dots for the face, a red sound wave on the forehead, the mouth
// is a 5-column EQ of red dots that jumps while music plays, and a dotted 3.5 mm jack on top.
import { memo, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { LOGO_COLS, LOGO_ROWS, logoDots, type Dot } from '@/lib/maskDots';
import { stem, studio } from '@/theme';

const P = studio.textPrimary;
const RED = studio.red;
const SLOT = '#262626';
const TAB = '#6d6b66';
export const EQ_IDLE = [2, 4, 3, 4, 2];

type Props = {
  /** Width in points; height follows the mask's 4:5 box (or the icon crop without the cable). */
  width: number;
  /** Show the jack on top (and the cable going up off the mask). */
  cable?: boolean;
  /** Kept for callers of the old drawing; the LED logo has one forehead wave. */
  wave?: number[];
  /** Mouth EQ jumps (to the beat when bpm is known). Off with Reduce Motion. */
  live?: boolean;
  bpm?: number | null;
  /** Fixed EQ levels 0..4 per column when not live. */
  levels?: number[];
  /** Kept for callers of the old drawing (no grain on the LED logo). */
  grain?: boolean;
  /** Face color (paper by default; ink on a light disc). */
  color?: string;
  /** Color of the forehead wave and lit EQ dots. */
  accent?: string;
};

export function maskHeight(width: number, cable = true) {
  return cable ? (width * 540) / 400 : (width * 450) / 400;
}

function layout(width: number, cable: boolean) {
  const height = maskHeight(width, cable);
  const pitch = (width * 0.84) / LOGO_COLS;
  const x0 = (width - pitch * LOGO_COLS) / 2;
  const y0 = cable ? height - pitch * LOGO_ROWS - (height - pitch * LOGO_ROWS) * 0.08 : (height - pitch * LOGO_ROWS) / 2;
  const dots = logoDots(pitch, x0, y0);
  // Dotted jack above the forehead: housing (3 wide × 2), plug (2), red tip, then the cable up.
  const jack: Dot[] = [];
  const tip: Dot[] = [];
  if (cable) {
    const cx = x0 + (LOGO_COLS / 2) * pitch;
    const row = (k: number) => y0 - (k + 0.5) * pitch;
    const r = pitch * 0.42;
    [-1, 0, 1].forEach((d) => [0, 1].forEach((k) => jack.push({ x: cx + d * pitch, y: row(k), r })));
    jack.push({ x: cx, y: row(2), r }, { x: cx, y: row(3), r });
    tip.push({ x: cx, y: row(4), r });
    for (let k = 5; row(k) > -pitch; k++) jack.push({ x: cx, y: row(k), r: pitch * 0.22 });
  }
  return { height, dots, jack, tip };
}

export const Mask = memo(function Mask({ width, cable = true, live, bpm, levels, color = P, accent = RED }: Props) {
  const art = useMemo(() => layout(width, cable), [width, cable]);
  return (
    <View
      style={{ width, height: art.height, overflow: 'visible' }}
      pointerEvents="none"
      accessibilityRole="image"
      accessibilityLabel="Маска Hella Sound"
    >
      <Svg width={width} height={art.height} style={{ position: 'absolute' }}>
        {art.jack.map((d, k) => (
          <Circle key={`j${k}`} cx={d.x} cy={d.y} r={d.r} fill={color} />
        ))}
        {art.tip.map((d, k) => (
          <Circle key={`t${k}`} cx={d.x} cy={d.y} r={d.r} fill={accent} />
        ))}
        {art.dots.paper.map((d, k) => (
          <Circle key={k} cx={d.x} cy={d.y} r={d.r} fill={color} />
        ))}
        {art.dots.tabs.map((d, k) => (
          <Circle key={`s${k}`} cx={d.x} cy={d.y} r={d.r} fill={TAB} />
        ))}
        {art.dots.red.map((d, k) => (
          <Circle key={`r${k}`} cx={d.x} cy={d.y} r={d.r} fill={accent} />
        ))}
      </Svg>
      <MaskEq eq={art.dots.eq} width={width} height={art.height} live={!!live} bpm={bpm} levels={levels} accent={accent} />
    </View>
  );
});

/** The mouth: 5 columns × 4 dots. Re-renders on its own so the rest of the mask stays still. */
function MaskEq({
  eq,
  width,
  height,
  live,
  bpm,
  levels,
  accent,
}: {
  eq: Dot[][];
  width: number;
  height: number;
  live: boolean;
  bpm?: number | null;
  levels?: number[];
  accent: string;
}) {
  const reduce = useReducedMotion();
  const [jump, setJump] = useState<number[]>(EQ_IDLE);
  const run = live && !reduce;
  const lv = run ? jump : (levels ?? EQ_IDLE);
  // Eighth notes of the track when its tempo is known, else the concept's 160 ms.
  const step = bpm && bpm > 40 ? Math.max(110, Math.min(400, 30000 / bpm)) : 160;
  useEffect(() => {
    if (!run) return;
    const t = setInterval(() => setJump(EQ_IDLE.map(() => 1 + Math.floor(Math.random() * 4))), step);
    return () => clearInterval(t);
  }, [run, step]);
  return (
    <Svg width={width} height={height} style={{ position: 'absolute' }}>
      {eq.map((column, c) =>
        column.map((d, k) => <Circle key={`${c}${k}`} cx={d.x} cy={d.y} r={d.r} fill={k < (lv[c] ?? 0) ? accent : SLOT} />),
      )}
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
      <Mask width={w} cable={false} wave={wave} levels={[1, 2, 2, 2, 1]} accent={bg === RED ? studio.backgroundBody : RED} />
    </View>
  );
});

// ---------------------------------------------------------------------------
// Wordmark: HELLA SOUND in Oswald Bold with the S in red (as in the concept's top bar).
// ---------------------------------------------------------------------------
export { Wordmark } from './Wordmark';
