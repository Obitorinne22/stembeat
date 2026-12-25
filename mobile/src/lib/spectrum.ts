// The live spectrum on the EQ screen: from the analysers' dB bins to bar heights. Pure maths, so the
// tests can feed it known sounds.
//
// Why two analysers: a short window (2048 samples) follows drums and hats closely but has only one
// point per 23 Hz, so the whole bass used to be one flat step (user's screenshot, 2026-12-25). A long
// window (8192) has a point per 6 Hz and tells a kick from an 808. Bass bars read the long one, the
// rest the short one, with a soft handover between them.

export const BARS = 60;
const F_LO = 20;
const DECADES = 1000; // 20 Hz .. 20 kHz
export const FFT_LONG = 8192;
export const FFT_SHORT = 2048;
/** Below this the long window, above twice this the short one, mixed in between. */
const CROSS = 250;

/** Quietest and loudest level the graph shows, dB. */
const FLOOR = -70;
const TOP = -16;
/** Music falls towards the highs; this much lift per octave (from 1 kHz) keeps the right side alive. */
const TILT = 1.5;

export const barFreq = (b: number) => F_LO * DECADES ** (b / BARS);

/** Power of one bar, dB: every bin it covers added up, with the edge bins counted by their share. */
function band(db: Float32Array, hzPerBin: number, lo: number, hi: number) {
  const a = lo / hzPerBin;
  const b = hi / hzPerBin;
  if (b - a < 1) {
    // Narrower than one bin: read between the two nearest points instead of repeating one of them.
    const c = Math.min(db.length - 1.001, Math.max(0, (a + b) / 2));
    const i = Math.floor(c);
    const x = db[i] + (db[i + 1] - db[i]) * (c - i);
    return Number.isFinite(x) ? x : -200;
  }
  let sum = 0;
  const last = Math.min(db.length - 1, Math.floor(b + 0.5));
  for (let i = Math.max(1, Math.floor(a + 0.5)); i <= last; i++) {
    const share = Math.min(b, i + 0.5) - Math.max(a, i - 0.5);
    if (share > 0 && db[i] > -160) sum += share * 10 ** (db[i] / 10);
  }
  return sum > 0 ? 10 * Math.log10(sum) : -200;
}

/** Bar heights 0..1, left (20 Hz) to right (20 kHz). */
export function spectrumBars(long: Float32Array, short: Float32Array, sampleRate: number): number[] {
  const longHz = sampleRate / 2 / long.length;
  const shortHz = sampleRate / 2 / short.length;
  const out: number[] = [];
  for (let b = 0; b < BARS; b++) {
    const lo = barFreq(b);
    const hi = barFreq(b + 1);
    const mid = Math.sqrt(lo * hi);
    const w = Math.max(0, Math.min(1, Math.log2(mid / CROSS)));
    let db = 0;
    if (w < 1) db += (1 - w) * band(long, longHz, lo, hi);
    if (w > 0) db += w * band(short, shortHz, lo, hi);
    db += TILT * Math.log2(mid / 1000);
    out.push(Math.max(0, Math.min(1, (db - FLOOR) / (TOP - FLOOR))));
  }
  return out;
}

/**
 * One screen frame of movement, like a hardware meter: a bar jumps up with the sound and falls back
 * evenly; the cap over it hangs for a moment, then drops faster and faster. `dt` in ms, so it moves
 * the same at 60 and 120 Hz. Changes the arrays in place, returns whether anything still moves.
 */
export function meterFrame(target: number[], level: number[], cap: number[], hang: number[], dt: number) {
  'worklet';
  const up = 1 - Math.exp(-dt / 14);
  const down = 1 - Math.exp(-dt / 110);
  let moving = false;
  for (let i = 0; i < level.length; i++) {
    const t = target[i] ?? 0;
    level[i] += (t - level[i]) * (t > level[i] ? up : down);
    if (level[i] < 0.002) level[i] = 0;
    if (level[i] >= cap[i]) {
      cap[i] = level[i];
      hang[i] = 0;
    } else {
      hang[i] += dt;
      if (hang[i] > 320) cap[i] = Math.max(level[i], cap[i] - ((hang[i] - 320) / 1000) * (dt / 1000) * 2.4);
    }
    if (cap[i] > 0) moving = true;
  }
  return moving;
}
