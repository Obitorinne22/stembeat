// Geometry of the Hella Sound mask drawn as a halftone of dots (user, 2026-11-28). Pure math, no
// React Native, so the app (components/DotMask.tsx) and the icon script (scripts/make-icons.mjs)
// draw the very same dots. The mask is the silhouette from components/Mask.tsx, in 400-wide units.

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
/**
 * The black face under the dots for light backgrounds (light theme, light splash), in mask units. Dots
 * in ink on paper would turn the logo into a negative: white eyes and holes. A touch wider than the
 * face, with the strap tabs. Place it with maskPlate().
 */
const wide = ([x, y]: [number, number]) => `${(200 + (x - 200) * 1.05).toFixed(1)},${(270 + (y - 270) * 1.04).toFixed(1)}`;
export const MASK_PLATE =
  `M${wide(OUTLINE_CUBICS[0][0])} ` +
  OUTLINE_CUBICS.map(([, b, c, d]) => `C${wide(b)} ${wide(c)} ${wide(d)}`).join(' ') +
  ' Z M60,258 L44,258 Q32,258 32,246 L32,212 Q32,200 44,200 L60,200 Z M340,200 L356,200 Q368,200 368,212 L368,246 Q368,258 356,258 L340,258 Z';
/** SVG transform that lays MASK_PLATE under dots built with the same scale, cx and top. */
export const maskPlate = (s: number, cx: number, top: number) => `translate(${cx - 200 * s} ${top - 60 * s}) scale(${s})`;
const sym = (a: [number, number][]) => a.flatMap(([x, y]) => [[x, y], [400 - x, y]] as [number, number][]);
const HOLES: [number, number][] = [
  ...sym([[172, 112], [158, 142], [150, 174], [124, 128], [104, 166], [96, 206]]),
  ...sym([[82, 262], [86, 298], [96, 332], [110, 364], [128, 392]]),
];
export const EQ_IDLE = [1, 2, 2, 2, 1];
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

export type Dot = { x: number; y: number; r: number };

export type MaskDotsOptions = {
  /** Size of the drawing in points (the lattice covers it from 0,0). */
  width: number;
  height: number;
  /** Points per mask unit (the mask is 400 units wide, its face 300). */
  scale: number;
  /** Where mask point (200, 60), the top of the face, lands. */
  cx: number;
  top: number;
  /** Lattice pitch in points (default 10 mask units, clamped to 3.5–8 pt). */
  pitch?: number;
  /** Collect the red beat ring round the face (track art). */
  ring?: boolean;
  /** Jack and cable on top, drawn in dots (logo). */
  cable?: boolean;
  /** Every lit dot the same size, no shading: an LED-matrix look that stays clear on a small icon. */
  flat?: boolean;
};

export function buildMaskDots({ width, height, scale: s, cx, top, pitch, ring: wantRing, cable, flat }: MaskDotsOptions) {
  const p = pitch ?? Math.max(3.5, Math.min(8, s * 10));
  const toMask = (fx: number, fy: number) => [200 + (fx - cx) / s, 60 + (fy - top) / s] as const;
  const col = (u: number) => Math.round((cx + (u - 200) * s) / p - 0.5);
  const row = (v: number) => Math.round((top + (v - 60) * s) / p - 0.5);
  const at = (i: number, j: number) => ({ x: (i + 0.5) * p, y: (j + 0.5) * p });

  const c0 = col(200);
  const mouthRow = row(436);
  const foreRow = row(150);
  // Mouth columns sit ~21 mask units apart: two lattice steps on a fine lattice, one on a coarse one.
  const k = Math.max(1, Math.round((21 * s) / p));
  const coarse = p / s > 14;
  const waveH = coarse ? [1, 2, 3, 2, 1] : WAVE;
  const holeAt = HOLES.map(([u, v]) => [col(u), row(v)] as const);
  const holeSet = new Set(holeAt.map(([i, j]) => `${i},${j}`));
  const nearHole = new Set(holeAt.flatMap(([i, j]) => [`${i - 1},${j}`, `${i + 1},${j}`, `${i},${j - 1}`, `${i},${j + 1}`]));
  const diagHole = new Set(holeAt.flatMap(([i, j]) => [`${i - 1},${j - 1}`, `${i + 1},${j - 1}`, `${i - 1},${j + 1}`, `${i + 1},${j + 1}`]));
  const waveSet = new Set(
    waveH.flatMap((h, w) => Array.from({ length: h }, (_, n) => `${c0 - 2 + w},${foreRow - Math.floor((h - 1) / 2) + n}`)),
  );
  const reserved = (i: number, j: number) =>
    (Math.abs(i - c0) <= 2 * k && j >= mouthRow - 3 * k && j <= mouthRow) || waveSet.has(`${i},${j}`);

  const dots: Dot[] = [];
  const swell: Dot[] = [];
  const ring: Dot[] = [];
  const jack: Dot[] = [];
  const jackTip: Dot[] = [];
  const ringReach = (2.2 * p) / s;
  const i0 = Math.max(0, col(30) - 1);
  const i1 = Math.min(Math.ceil(width / p) - 1, col(370) + 1);
  const j0 = Math.max(0, cable ? 0 : row(40) - 1);
  const j1 = Math.min(Math.ceil(height / p) - 1, row(500) + 1);
  for (let i = i0; i <= i1; i++) {
    for (let j = j0; j <= j1; j++) {
      const { x, y } = at(i, j);
      const [u, v] = toMask(x, y);
      if (!inside(u, v)) {
        const tab = (u > 34 && u < 62) || (u > 338 && u < 366);
        if (tab && v > 204 && v < 252) dots.push({ x, y, r: p * 0.3 });
        else if (cable && v < 74 && Math.abs(u - 200) <= 15) {
          // The 3.5 mm jack: housing, plug with two rings, red tip, then the cable going up.
          const du = Math.abs(u - 200);
          if (v >= 48) jack.push({ x, y, r: p * (du > 9 ? 0.42 : 0.3) });
          else if (v >= 20 && du <= 10) jack.push({ x, y, r: p * (v > 28 && v < 40 ? 0.32 : 0.46) });
          else if (v >= 2 && du <= 9) jackTip.push({ x, y, r: p * 0.44 });
          else if (v < 2 && i === c0) jack.push({ x, y, r: p * 0.3 });
        } else if (wantRing && edgeDistance(u, v) < ringReach) ring.push({ x, y, r: p * 0.34 });
        continue;
      }
      if (reserved(i, j) || holeSet.has(`${i},${j}`)) continue;
      const key = `${i},${j}`;
      const b = brightness(u, v) * (nearHole.has(key) ? 0.25 : diagHole.has(key) ? 0.6 : 1);
      if (flat && (b < 0.3 || nearHole.has(key))) continue;
      const r = flat ? p * 0.4 : p * 0.5 * Math.pow(b, 0.8) * 0.96;
      if (r < p * 0.17) continue;
      dots.push({ x, y, r });
      if (b > 0.45) swell.push({ x, y, r: Math.min(p * 0.62, r * 1.3) });
    }
  }
  const wave: Dot[] = waveH.flatMap((h, w) => {
    const i = c0 - 2 + w;
    return Array.from({ length: h }, (_, n) => ({ ...at(i, foreRow - Math.floor((h - 1) / 2) + n), r: p * 0.4 }));
  });
  // Mouth (user, 2026-12-05): the same small lattice dots as the rest of the face, one EQ column per
  // lattice column, dots bottom-first. Unlit they look like the face; while music plays they fill red.
  const eq: Dot[][] = [];
  for (let i = c0 - 2 * k; i <= c0 + 2 * k; i++) {
    const column: Dot[] = [];
    for (let j = mouthRow; j >= mouthRow - 3 * k; j--) {
      const { x, y } = at(i, j);
      const [u, v] = toMask(x, y);
      if (!inside(u, v)) continue;
      const b = Math.max(0.55, brightness(u, v));
      column.push({ x, y, r: flat ? p * 0.4 : p * 0.5 * Math.pow(b, 0.8) * 0.96 });
    }
    eq.push(column);
  }
  return { p, dots, swell, ring, wave, eq, jack, jackTip };
}


// ---------------------------------------------------------------------------
// The logo: the same mask drawn by hand on a 21 × 24 dot grid (an LED sign), so it stays clear even
// as a 60 px home-screen icon, where a sampled halftone turns to mush. # = paper dot, r = red (the
// forehead mark), e = mouth EQ dot, t = strap tab (dim), anything else = no dot (holes, eyes).
// ---------------------------------------------------------------------------
export const LOGO_GRID = [
  '.......#######.......',
  '.....###########.....',
  '....###.#####.###....',
  '...#######r#######...',
  '..###.##r#r#r##.###..',
  '..####r#r#r#r#r####..',
  '.##.####r#r#r####.##.',
  '.######.##r##.######.',
  '.###################.',
  '.####....###....####.',
  't#.#.....###.....#.#t',
  't###.....###.....###t',
  '.####...#####...####.',
  '.##.#############.##.',
  '..#################..',
  '..##.###########.##..',
  '...#####eeeee#####...',
  '...##.##eeeee##.##...',
  '....####eeeee####....',
  '....##.#eeeee#.##....',
  '.....###########.....',
  '......#########......',
  '.......#######.......',
  '........#####........',
];
export const LOGO_COLS = LOGO_GRID[0].length;
export const LOGO_ROWS = LOGO_GRID.length;

export type LogoDots = { paper: Dot[]; red: Dot[]; tabs: Dot[]; eq: Dot[][] };

/** Dots of the logo grid in a box `pitch` points per cell, from (x0, y0). EQ columns bottom-first. */
export function logoDots(pitch: number, x0 = 0, y0 = 0, radius = 0.42): LogoDots {
  const out: LogoDots = { paper: [], red: [], tabs: [], eq: [[], [], [], [], []] };
  const eqCols: number[] = [];
  LOGO_GRID.forEach((line, j) => {
    for (let i = 0; i < line.length; i++) {
      const d = { x: x0 + (i + 0.5) * pitch, y: y0 + (j + 0.5) * pitch, r: pitch * radius };
      const ch = line[i];
      if (ch === '#') out.paper.push(d);
      else if (ch === 'r') out.red.push(d);
      else if (ch === 't') out.tabs.push({ ...d, r: pitch * radius * 0.75 });
      else if (ch === 'e') {
        if (!eqCols.includes(i)) eqCols.push(i);
        out.eq[eqCols.indexOf(i)].unshift(d);
      }
    }
  });
  return out;
}

/** How many dots to light in each mouth column: `bands` are 5 levels 0..1 (left to right) spread
 *  smoothly over however many lattice columns the mouth has. */
export function eqFill(eq: Dot[][], bands: number[]) {
  const n = eq.length;
  return eq.map((column, c) => {
    const t = n > 1 ? (c * (bands.length - 1)) / (n - 1) : 0;
    const a = Math.floor(t);
    const b = Math.min(bands.length - 1, a + 1);
    const v = bands[a] + (bands[b] - bands[a]) * (t - a);
    return Math.round(Math.max(0, Math.min(1, v)) * column.length);
  });
}

/** A random EQ frame: 5 bands between a quarter and full height. */
export const eqJump = () => [0, 0, 0, 0, 0].map(() => 0.25 + Math.random() * 0.75);
