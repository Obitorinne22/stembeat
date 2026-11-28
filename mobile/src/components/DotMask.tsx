// The track art mask drawn as a halftone (user, 2026-11-28: «квадрат из точек и из точек должна быть
// нарисована маска, и она должна быть динамичной под бит»). The whole square is one dot lattice: dim
// grey dots for the background, and on the mask the same dots grow with the mask's brightness, like a
// xerox halftone, so the mask is made of dots instead of being a picture pasted on a dotted card.
// Eye sockets and vent holes are dots that are missing. On each beat the bright dots swell and a ring
// of red dots flashes round the mask; the mouth is a 5-column EQ of big dots that jumps in eighths.
import { memo, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Defs, Pattern, Rect } from 'react-native-svg';

import { useBeatPulse } from '@/lib/beat';
import { studio } from '@/theme';

const PAPER = studio.textPrimary;
const RED = studio.red;
const DIM = '#45443f';
const HOLE = '#141414';

// Mask geometry in its own 400-wide units (the same silhouette as components/Mask.tsx).
const OUTLINE_CUBICS: [number, number][][] = [
  [[200, 60], [292, 60], [346, 116], [350, 206]],
  [[350, 206], [354, 292], [334, 372], [294, 426]],
  [[294, 426], [266, 462], [236, 480], [200, 480]],
  [[200, 480], [164, 480], [134, 462], [106, 426]],
  [[106, 426], [66, 372], [46, 292], [50, 206]],
  [[50, 206], [54, 116], [108, 60], [200, 60]],
];
const POLY: [number, number][] = OUTLINE_CUBICS.flatMap(([a, b, c, d]) =>
  Array.from({ length: 24 }, (_, i) => {
    const t = i / 24;
    const m = 1 - t;
    return [
      m * m * m * a[0] + 3 * m * m * t * b[0] + 3 * m * t * t * c[0] + t * t * t * d[0],
      m * m * m * a[1] + 3 * m * m * t * b[1] + 3 * m * t * t * c[1] + t * t * t * d[1],
    ] as [number, number];
  }),
);
const sym = (a: [number, number][]) => a.flatMap(([x, y]) => [[x, y], [400 - x, y]] as [number, number][]);
const HOLES: [number, number][] = [
  ...sym([[172, 112], [158, 142], [150, 174], [124, 128], [104, 166], [96, 206]]),
  ...sym([[82, 262], [86, 298], [96, 332], [110, 364], [128, 392]]),
];
const EQ_IDLE = [1, 2, 2, 2, 1];
const WAVE = [1, 3, 5, 3, 1];

function inside(x: number, y: number) {
  let hit = false;
  for (let i = 0, j = POLY.length - 1; i < POLY.length; j = i++) {
    const [xi, yi] = POLY[i];
    const [xj, yj] = POLY[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function edgeDistance(x: number, y: number) {
  let d = Infinity;
  for (const [px, py] of POLY) d = Math.min(d, Math.hypot(px - x, py - y));
  return d;
}

function inEllipse(x: number, y: number, cx: number, cy: number, rx: number, ry: number, deg = 0) {
  const a = (deg * Math.PI) / 180;
  const dx = x - cx;
  const dy = y - cy;
  const u = (dx * Math.cos(a) + dy * Math.sin(a)) / rx;
  const v = (-dx * Math.sin(a) + dy * Math.cos(a)) / ry;
  return u * u + v * v;
}

/** Brightness 0..1 of the lit plastic at a mask point (approximates the old gradient + shading). */
function brightness(x: number, y: number) {
  const t = Math.hypot((x - 200) / 216, (y - 203) / 302);
  const stops: [number, number][] = [[0, 1], [0.45, 0.92], [0.8, 0.6], [1, 0.25]];
  let b = 0.16;
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, b0] = stops[i - 1];
      const [t1, b1] = stops[i];
      b = b0 + ((t - t0) / (t1 - t0)) * (b1 - b0);
      break;
    }
  }
  const eyeL = inEllipse(x, y, 148, 252, 40, 27, 8);
  const eyeR = inEllipse(x, y, 252, 252, 40, 27, -8);
  const eye = Math.min(eyeL, eyeR);
  if (eye < 1) return 0;
  if (eye < 1.7) b *= 0.3 + 0.7 * ((eye - 1) / 0.7);
  if (inEllipse(x, y, 200, 244, 150, 34) < 1) b *= 0.8;
  // Cheeks turn away from the light.
  const cheek = Math.min(inEllipse(x, y, 120, 330, 60, 80), inEllipse(x, y, 280, 330, 60, 80));
  if (cheek < 1) b *= 0.75 + 0.25 * cheek;
  const nx = Math.abs(x - 200);
  if (y > 230 && y < 330) {
    if (nx < 10) b = Math.max(b, 0.97);
    else if (y > 280 && nx < 22) b *= 0.5;
  }
  if (inEllipse(x, y, 200, 338, 30, 9) < 1) b *= 0.55;
  return Math.max(0, Math.min(1, b));
}

type Dot = { x: number; y: number; r: number };

function build(width: number, height: number) {
  const H = height * 0.9;
  const s = H / 420; // points per mask unit
  const p = Math.max(3.5, Math.min(8, H / 48)); // lattice pitch in points
  const cx = width / 2;
  const top = (height - H) / 2;
  const toMask = (fx: number, fy: number) => [200 + (fx - cx) / s, 60 + (fy - top) / s] as const;
  const col = (u: number) => Math.round((cx + (u - 200) * s) / p - 0.5);
  const row = (v: number) => Math.round((top + (v - 60) * s) / p - 0.5);
  const at = (i: number, j: number) => ({ x: (i + 0.5) * p, y: (j + 0.5) * p });

  const c0 = col(200);
  const mouthRow = row(436);
  const foreRow = row(150);
  const holeAt = HOLES.map(([u, v]) => [col(u), row(v)] as const);
  const holeSet = new Set(holeAt.map(([i, j]) => `${i},${j}`));
  const nearHole = new Set(holeAt.flatMap(([i, j]) => [`${i - 1},${j}`, `${i + 1},${j}`, `${i},${j - 1}`, `${i},${j + 1}`]));
  const diagHole = new Set(holeAt.flatMap(([i, j]) => [`${i - 1},${j - 1}`, `${i + 1},${j - 1}`, `${i - 1},${j + 1}`, `${i + 1},${j + 1}`]));
  const waveSet = new Set(
    WAVE.flatMap((h, k) => Array.from({ length: h }, (_, n) => `${c0 - 2 + k},${foreRow - (h - 1) / 2 + n}`)),
  );
  const reserved = (i: number, j: number) =>
    (Math.abs(i - c0) <= 4 && j >= mouthRow - 6 && j <= mouthRow) || waveSet.has(`${i},${j}`);

  const dots: Dot[] = [];
  const swell: Dot[] = [];
  const ring: Dot[] = [];
  const ringReach = (2.2 * p) / s;
  const i0 = Math.max(0, col(30) - 1);
  const i1 = Math.min(Math.ceil(width / p), col(370) + 1);
  const j0 = Math.max(0, row(40) - 1);
  const j1 = Math.min(Math.ceil(height / p), row(500) + 1);
  for (let i = i0; i <= i1; i++) {
    for (let j = j0; j <= j1; j++) {
      const { x, y } = at(i, j);
      const [u, v] = toMask(x, y);
      if (!inside(u, v)) {
        const tab = (u > 34 && u < 62) || (u > 338 && u < 366);
        if (tab && v > 204 && v < 252) dots.push({ x, y, r: p * 0.3 });
        else if (edgeDistance(u, v) < ringReach) ring.push({ x, y, r: p * 0.34 });
        continue;
      }
      if (reserved(i, j) || holeSet.has(`${i},${j}`)) continue;
      const key = `${i},${j}`;
      const b = brightness(u, v) * (nearHole.has(key) ? 0.25 : diagHole.has(key) ? 0.6 : 1);
      const r = p * 0.5 * Math.pow(b, 0.8) * 0.96;
      if (r < p * 0.17) continue;
      dots.push({ x, y, r });
      if (b > 0.45) swell.push({ x, y, r: Math.min(p * 0.62, r * 1.3) });
    }
  }
  const wave: Dot[] = WAVE.flatMap((h, k) => {
    const i = c0 - 2 + k;
    return Array.from({ length: h }, (_, n) => ({ ...at(i, foreRow - (h - 1) / 2 + n), r: p * 0.4 }));
  });
  // Mouth: 5 columns two lattice steps apart, 4 rows, bottom row first.
  const eq = [-4, -2, 0, 2, 4].map((dc) => [0, 2, 4, 6].map((dr) => ({ ...at(c0 + dc, mouthRow - dr), r: p * 0.78 })));
  return { p, dots, swell, ring, wave, eq };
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
  playing,
  bpm,
  beatBpm,
  beatOffset,
}: {
  width: number;
  height: number;
  playing: boolean;
  /** Tempo as heard (with the Темп tool), for the mouth EQ steps. */
  bpm?: number | null;
  /** The track's own BPM and first-beat offset, for the beat clock on the media position. */
  beatBpm?: number | null;
  beatOffset?: number | null;
}) {
  const reduce = useReducedMotion();
  const live = playing && !reduce;
  const art = useMemo(() => build(width, height), [width, height]);
  const pulse = useBeatPulse(beatBpm, beatOffset, live);
  return (
    <View style={{ width, height }} pointerEvents="none" accessibilityRole="image" accessibilityLabel="Маска Hella Sound из точек">
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        <Defs>
          <Pattern id="dotmaskbg" width={art.p} height={art.p} patternUnits="userSpaceOnUse">
            <Circle cx={art.p / 2} cy={art.p / 2} r={art.p * 0.17} fill={DIM} />
          </Pattern>
        </Defs>
        <Rect width={width} height={height} fill={studio.backgroundBody} />
        <Rect width={width} height={height} fill="url(#dotmaskbg)" />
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

/** Mouth EQ: re-renders on its own (20 dots) so the big lattice stays still. */
function MouthEq({ eq, live, bpm, w, h }: { eq: Dot[][]; live: boolean; bpm?: number | null; w: number; h: number }) {
  const [jump, setJump] = useState(EQ_IDLE);
  const step = bpm && bpm > 40 ? Math.max(110, Math.min(400, 30000 / bpm)) : 160;
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setJump(EQ_IDLE.map(() => 1 + Math.floor(Math.random() * 4))), step);
    return () => clearInterval(t);
  }, [live, step]);
  const lv = live ? jump : EQ_IDLE;
  return (
    <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
      {eq.map((column, c) =>
        column.map((d, k) => (
          <Circle key={`${c}${k}`} cx={d.x} cy={d.y} r={d.r} fill={k < lv[c] ? RED : HOLE} stroke={DIM} strokeWidth={0.6} />
        )),
      )}
    </Svg>
  );
}
