import { tr } from '@/lib/i18n';
// «Эквалайзер»: a 10-band graphic EQ on the whole mix, like the one in Apple Music but with a live
// spectrum and a drawn curve. The same numbers drive three places, so they always agree:
//   1. the native engine (lib/engine.ts setGraphicEq): live sound while the track plays,
//   2. the curve on screen (eqCurve below, also run on the UI thread),
//   3. the exported file (backend audio.Fx.master: the same bands as ffmpeg filters).

/** Band centres, Hz. The ends are shelves, the rest are bells an octave apart. */
export const EQ_FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
export const EQ_LABELS = ['32', '64', '125', '250', '500', '1к', '2к', '4к', '8к', '16к'];
export const EQ_BANDS = EQ_FREQS.length;
/** Bell width: Q 1.41 = one octave, so neighbouring bands blend into a smooth curve. */
export const EQ_Q = 1.41;
export const EQ_RANGE = 12;

export type EqSettings = {
  on: boolean;
  /** dB per band, -12..+12. */
  gains: number[];
  /** The preset the gains came from, '' once the user moved a band. */
  preset: string;
  /** Lower the output by the biggest boost so a boosted band does not just hit the limiter. */
  autoGain: boolean;
};

export const FLAT = Array.from({ length: EQ_BANDS }, () => 0);
export const DEFAULT_EQ: EqSettings = { on: true, gains: FLAT, preset: 'flat', autoGain: true };

export type EqPreset = { id: string; label: string; gains: number[]; note: string };

// Curves tuned by ear for rap and beats over phone speakers and earbuds.
export const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', get label() { return tr('Оригинал'); }, gains: FLAT, get note() { return tr('без изменений'); } },
  { id: 'bass', get label() { return tr('Больше баса'); }, gains: [6, 5, 3.5, 1.5, 0, -0.5, 0, 0, 0.5, 1], get note() { return tr('плотный низ для 808'); } },
  { id: 'beat', get label() { return tr('Хип-хоп'); }, gains: [3, 4.5, 2, -1.5, -2, -0.5, 1.5, 3, 2, 1], get note() { return tr('удар бочки и щелчок снейра'); } },
  { id: 'vocal', get label() { return tr('Вокал'); }, gains: [-2, -1.5, -1, 0, 1, 2.5, 3.5, 3, 1.5, 0.5], get note() { return tr('голос вперёд'); } },
  { id: 'clear', get label() { return tr('Чёткость'); }, gains: [0, 0, -1, -2, -1, 0, 1.5, 3, 4, 4.5], get note() { return tr('меньше мути, больше воздуха'); } },
  { id: 'club', get label() { return tr('Клуб'); }, gains: [5, 4, 2, 0, -1.5, -1.5, 0, 2, 3.5, 3], get note() { return tr('мощный низ и яркий верх'); } },
  { id: 'concert', get label() { return tr('Концерт'); }, gains: [3, 2, 0.5, -1, -1.5, 0, 1.5, 2.5, 3, 2.5], get note() { return tr('как со сцены'); } },
  { id: 'warm', get label() { return tr('Тёплый'); }, gains: [2, 2.5, 2, 1, 0.5, 0, -1, -2, -2.5, -3], get note() { return tr('мягко, без резкости'); } },
  { id: 'lofi', get label() { return tr('Лоу-фай'); }, gains: [-6, -3, 0, 2, 3, 2, 0, -3, -7, -10], get note() { return tr('как с кассеты'); } },
  { id: 'bassdown', get label() { return tr('Меньше баса'); }, gains: [-6, -5, -3, -1, 0, 0, 0, 0, 0, 0], get note() { return tr('для громких колонок'); } },
  { id: 'night', get label() { return tr('Ночью'); }, gains: [-3, -2, 0, 0, 0, 0, 0, -1.5, -3, -4], get note() { return tr('тише низ и шипящие'); } },
  { id: 'phone', get label() { return tr('Динамик телефона'); }, gains: [-6, -3, 2, 3, 2, 1, 1.5, 1, 0, -1], get note() { return tr('слышно без наушников'); } },
];

export function presetOf(id: string) {
  return EQ_PRESETS.find((p) => p.id === id) ?? null;
}

export function clampGain(g: number) {
  'worklet';
  if (!Number.isFinite(g)) return 0;
  return Math.max(-EQ_RANGE, Math.min(EQ_RANGE, g));
}

/** A copy that is always EQ_BANDS finite numbers in range (old or broken saves). */
export function cleanGains(gains: unknown): number[] {
  const a = Array.isArray(gains) ? gains : [];
  return Array.from({ length: EQ_BANDS }, (_, i) => clampGain(Number(a[i] ?? 0)));
}

export function eqOf(eq: Partial<EqSettings> | undefined): EqSettings {
  return { ...DEFAULT_EQ, ...eq, gains: cleanGains(eq?.gains ?? FLAT) };
}

/** True when the EQ changes the sound. */
export function eqActive(eq: EqSettings) {
  return eq.on && eq.gains.some((g) => Math.abs(g) >= 0.25);
}

/** Output trim in dB: half the biggest boost (the curve keeps its shape, the limiter stays calm). */
export function eqTrim(eq: EqSettings) {
  'worklet';
  if (!eq.autoGain) return 0;
  let max = 0;
  for (let i = 0; i < eq.gains.length; i++) max = Math.max(max, eq.gains[i]);
  return -max * 0.5;
}

/** What the server needs for the export: null when flat or off, so the file stays untouched. */
export function eqExport(eq: EqSettings): { gains: number[]; trim: number } | null {
  if (!eqActive(eq)) return null;
  return { gains: eq.gains.map((g) => Math.round(g * 10) / 10), trim: Math.round(eqTrim(eq) * 10) / 10 };
}

// ---------------------------------------------------------------------------------------------
// Curve math (RBJ cookbook biquads, the same filters as WebAudio and ffmpeg), so the drawn curve is
// what you hear. Worklets: the curve is redrawn on the UI thread while a band is dragged.

const SR = 48000;

/** Gain in dB of one biquad band at frequency f. */
function bandDb(kind: number, f0: number, gain: number, f: number) {
  'worklet';
  if (Math.abs(gain) < 0.01) return 0;
  const A = Math.pow(10, gain / 40);
  const w0 = (2 * Math.PI * f0) / SR;
  const cw = Math.cos(w0);
  const sw = Math.sin(w0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let a0 = 0;
  let a1 = 0;
  let a2 = 0;
  if (kind === 0) {
    // peaking
    const alpha = sw / (2 * 1.41);
    b0 = 1 + alpha * A;
    b1 = -2 * cw;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cw;
    a2 = 1 - alpha / A;
  } else {
    // shelves, slope 1
    const alpha = (sw / 2) * Math.SQRT2;
    const s = 2 * Math.sqrt(A) * alpha;
    if (kind === 1) {
      b0 = A * (A + 1 - (A - 1) * cw + s);
      b1 = 2 * A * (A - 1 - (A + 1) * cw);
      b2 = A * (A + 1 - (A - 1) * cw - s);
      a0 = A + 1 + (A - 1) * cw + s;
      a1 = -2 * (A - 1 + (A + 1) * cw);
      a2 = A + 1 + (A - 1) * cw - s;
    } else {
      b0 = A * (A + 1 + (A - 1) * cw + s);
      b1 = -2 * A * (A - 1 + (A + 1) * cw);
      b2 = A * (A + 1 + (A - 1) * cw - s);
      a0 = A + 1 - (A - 1) * cw + s;
      a1 = 2 * (A - 1 - (A + 1) * cw);
      a2 = A + 1 - (A - 1) * cw - s;
    }
  }
  const w = (2 * Math.PI * f) / SR;
  const c1 = Math.cos(w);
  const s1 = Math.sin(w);
  const c2 = Math.cos(2 * w);
  const s2 = Math.sin(2 * w);
  const nr = b0 + b1 * c1 + b2 * c2;
  const ni = -(b1 * s1 + b2 * s2);
  const dr = a0 + a1 * c1 + a2 * c2;
  const di = -(a1 * s1 + a2 * s2);
  const mag = Math.sqrt((nr * nr + ni * ni) / (dr * dr + di * di));
  return 20 * Math.log10(mag);
}

/** 0 = peaking, 1 = low shelf, 2 = high shelf. */
export function bandKind(i: number) {
  'worklet';
  return i === 0 ? 1 : i === EQ_BANDS - 1 ? 2 : 0;
}

export const F_MIN = 20;
export const F_MAX = 20000;

/** x 0..1 on the log frequency axis → Hz. */
export function xToFreq(x: number) {
  'worklet';
  return F_MIN * Math.pow(F_MAX / F_MIN, x);
}

/** Hz → x 0..1. */
export function freqToX(f: number) {
  'worklet';
  return Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN);
}

/** The total response in dB at `points` log-spaced frequencies (trim not included). */
export function eqCurve(gains: number[], points: number) {
  'worklet';
  const out: number[] = [];
  for (let p = 0; p < points; p++) {
    const f = xToFreq(p / (points - 1));
    let db = 0;
    for (let i = 0; i < gains.length; i++) db += bandDb(bandKind(i), [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000][i], gains[i], f);
    out.push(db);
  }
  return out;
}

/** The total response in dB at one frequency. */
export function eqAt(gains: number[], f: number) {
  'worklet';
  let db = 0;
  for (let i = 0; i < gains.length; i++) db += bandDb(bandKind(i), [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000][i], gains[i], f);
  return db;
}
