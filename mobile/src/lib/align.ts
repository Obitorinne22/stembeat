// «Голос сам встаёт в долю»: after a take is recorded, its syllable onsets are compared with the
// beat's 1/16 grid. Phones, Bluetooth and the route add a steady delay, so the onsets all sit a little
// late (or early) by about the same amount; the median of those deviations becomes the take's «Сдвиг».
// A take sung freely around the grid (no common deviation) is left as it was.
import { audioContext } from './engine';

const HOP = 0.005; // s, envelope step
const WIN = 0.01; // s, envelope window
const MAX_SHIFT = 0.09; // s: a bigger offset is a choice of the singer, not latency
const MIN_SHIFT = 0.008; // s: below this nobody hears it

/** Onset times (s) in mono samples: the level jumps by 9 dB over ~30 ms above -42 dB. */
export function onsets(data: Float32Array, sr: number): number[] {
  const hop = Math.max(1, Math.round(sr * HOP));
  const win = Math.max(hop, Math.round(sr * WIN));
  const env: number[] = [];
  for (let start = 0; start + win <= data.length; start += hop) {
    let sum = 0;
    for (let i = start; i < start + win; i++) sum += data[i] * data[i];
    env.push(10 * Math.log10(Math.max(1e-12, sum / win)));
  }
  const out: number[] = [];
  let last = -1;
  for (let i = 6; i < env.length; i++) {
    if (env[i] < -42) continue;
    let floor = Infinity;
    for (let j = i - 6; j < i; j++) floor = Math.min(floor, env[j]);
    if (env[i] - floor < 9) continue;
    const t = refine(data, sr, i * hop, win);
    if (last >= 0 && t - last < 0.12) continue;
    out.push(t);
    last = t;
  }
  return out;
}

/** The exact start inside the hop that jumped: the first sample above a quarter of the attack's peak. */
function refine(data: Float32Array, sr: number, from: number, win: number): number {
  const end = Math.min(data.length, from + win + Math.round(sr * 0.02));
  let peak = 0;
  for (let i = from; i < end; i++) peak = Math.max(peak, Math.abs(data[i]));
  const level = peak / 4;
  for (let i = from; i < end; i++) if (Math.abs(data[i]) >= level) return i / sr;
  return from / sr;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * The «Сдвиг» (s) that puts the take's onsets on the grid, or null when there is no clear common
 * offset. `start` is where the take's file begins on the beat (recordedAt + nudge).
 */
export function gridShift(times: number[], start: number, bpm: number, offset: number): number | null {
  if (!(bpm > 40 && bpm < 250) || times.length < 4) return null;
  const step = 60 / bpm / 4;
  const dev = times.map((t) => {
    const x = (start + t - offset) / step;
    return (x - Math.round(x)) * step;
  });
  const m = median(dev);
  // Most onsets must agree on it: within a third of a 1/16 around the median.
  const agree = dev.filter((d) => Math.abs(d - m) < step / 3).length / dev.length;
  if (agree < 0.5) return null;
  if (Math.abs(m) < MIN_SHIFT || Math.abs(m) > Math.min(MAX_SHIFT, step / 2)) return null;
  return -m;
}

/** Native engine only: decode the take and work out its «Сдвиг». Null when unsure or unavailable. */
export async function alignTake(uri: string, start: number, bpm: number | null, offset: number | null): Promise<number | null> {
  const c = audioContext();
  if (!c || !bpm) return null;
  try {
    const buf = await c.decodeAudioData(uri);
    const times = onsets(buf.getChannelData(0), buf.sampleRate);
    const shift = gridShift(times, start, bpm, offset ?? 0);
    return shift == null ? null : Math.round(shift * 100) / 100;
  } catch {
    return null;
  }
}
