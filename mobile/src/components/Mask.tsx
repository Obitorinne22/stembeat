// The Hella Sound mask logo as a halftone of dots, the same drawing as the track art (user, 2026-11-28:
// the old raster-looking mask was rejected; of three dot variants they picked C, «полутон»). Dot size
// follows the light on the plastic, holes and eyes are missing dots, a red sound wave on the forehead,
// the mouth is the face's own small dots that fill red to the beat while music plays (paper when silent), and a dotted 3.5 mm jack on top.
// The app icons come from the same geometry (scripts/make-icons.mjs, LOGO=C).
import { memo, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { buildMaskDots, eqFill, eqJump, MASK_PLATE, maskPlate, type Dot } from '@/lib/maskDots';
import { brandRed, isLight, night } from '@/theme';
import { tr } from '@/lib/i18n';

const RED = brandRed;
export const EQ_IDLE = [0, 0, 0, 0, 0];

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
  /** Fixed EQ levels 0..4 per band (5 bands) when not live; silent by default. */
  levels?: number[];
  /** Kept for callers of the old drawing (no grain on the LED logo). */
  grain?: boolean;
  /** Face color, for a background that is dark (or light) in both themes. Without it the mask is paper
   * dots, and in the light theme they lie on a black face, so the logo looks the same in both. */
  color?: string;
  /** Color of the forehead wave and lit EQ dots. */
  accent?: string;
};

export function maskHeight(width: number, cable = true) {
  return cable ? (width * 540) / 400 : (width * 450) / 400;
}

function layout(width: number, cable: boolean) {
  const height = maskHeight(width, cable);
  const scale = width / 400;
  // About 30 dots across the face; never more than ~24 per width on tiny masks (avatars).
  const pitch = Math.max(scale * 10, width / 40);
  const top = (60 - (cable ? -30 : 40)) * scale;
  const m = buildMaskDots({ width, height, scale, cx: width / 2, top, pitch, cable });
  return { height, plate: maskPlate(scale, width / 2, top), dots: { paper: m.dots, red: m.wave, eq: m.eq }, jack: m.jack, tip: m.jackTip };
}

export const Mask = memo(function Mask({ width, cable = true, live, bpm, levels, color: asked, accent = RED }: Props) {
  const plate = !asked && isLight();
  const color = asked ?? night.textPrimary;
  const art = useMemo(() => layout(width, cable), [width, cable]);
  return (
    <View
      style={{ width, height: art.height, overflow: 'visible' }}
      pointerEvents="none"
      accessibilityRole="image"
      accessibilityLabel={tr('Маска Hella Sound')}
    >
      <Svg width={width} height={art.height} style={{ position: 'absolute' }}>
        {plate ? <Path d={MASK_PLATE} transform={art.plate} fill={night.backgroundBody} /> : null}
        {art.jack.map((d, k) => (
          <Circle key={`j${k}`} cx={d.x} cy={d.y} r={d.r} fill={plate ? night.backgroundBody : color} />
        ))}
        {art.tip.map((d, k) => (
          <Circle key={`t${k}`} cx={d.x} cy={d.y} r={d.r} fill={accent} />
        ))}
        {art.dots.paper.map((d, k) => (
          <Circle key={k} cx={d.x} cy={d.y} r={d.r} fill={color} />
        ))}
        {art.dots.red.map((d, k) => (
          <Circle key={`r${k}`} cx={d.x} cy={d.y} r={d.r} fill={accent} />
        ))}
      </Svg>
      <MaskEq eq={art.dots.eq} width={width} height={art.height} live={!!live} bpm={bpm} levels={levels} color={color} accent={accent} />
    </View>
  );
});

/** The mouth: the lattice dots under the nose, bottom-first per column. Re-renders on its own so the rest of the mask stays still. */
function MaskEq({
  eq,
  width,
  height,
  live,
  bpm,
  levels,
  color,
  accent,
}: {
  eq: Dot[][];
  width: number;
  height: number;
  live: boolean;
  bpm?: number | null;
  levels?: number[];
  color: string;
  accent: string;
}) {
  const reduce = useReducedMotion();
  const [jump, setJump] = useState<number[]>(EQ_IDLE);
  const run = live && !reduce;
  const lv = eqFill(eq, run ? jump : (levels ?? EQ_IDLE).map((v) => v / 4));
  // Eighth notes of the track when its tempo is known, else the concept's 160 ms.
  const step = bpm && bpm > 40 ? Math.max(110, Math.min(400, 30000 / bpm)) : 160;
  useEffect(() => {
    if (!run) return;
    const t = setInterval(() => setJump(eqJump()), step);
    return () => clearInterval(t);
  }, [run, step]);
  return (
    <Svg width={width} height={height} style={{ position: 'absolute' }}>
      {eq.map((column, c) =>
        column.map((d, k) => <Circle key={`${c}${k}`} cx={d.x} cy={d.y} r={d.r} fill={k < (lv[c] ?? 0) ? accent : color} />),
      )}
    </Svg>
  );
}

// ---------------------------------------------------------------------------
// Default avatar: a mini mask on a disc in one of the stem colors (or red), with its own forehead
// wave, picked from the user's id or name so profiles don't all look the same.
// ---------------------------------------------------------------------------

// Ink shades only, in the light theme too, like empty covers: the paper mask disappears on light discs.
const AVATARS: [string, number[]][] = [
  [night.panel, [12, 26, 34, 18, 8]],
  [night.panelRaised, [30, 12, 30, 12, 30]],
  ['#2B2A28', [8, 18, 34, 18, 8]],
  ['#363532', [20, 34, 10, 26, 16]],
  ['#22211F', [34, 24, 14, 24, 34]],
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
      <Mask width={w} cable={false} wave={wave} color={night.textPrimary} accent={bg === RED ? night.backgroundBody : RED} />
    </View>
  );
});

// ---------------------------------------------------------------------------
// Wordmark: HELLA SOUND in Oswald Bold with the S in red (as in the concept's top bar).
// ---------------------------------------------------------------------------
export { Wordmark } from './Wordmark';
