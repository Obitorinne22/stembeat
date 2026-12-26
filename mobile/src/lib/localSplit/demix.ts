// Splitting a song into stems in the phone, the part that is plain arithmetic: segments, fades,
// overlap and the order the finished samples come out in. The network itself (STFT, separation,
// inverse STFT, all inside one graph) runs natively through `run`, so this file never holds more
// than one segment of output at a time and never blocks the JS thread for long.
//
// It follows Music-Source-Separation-Training's demix() as @audio/neural-separate runs SCNet:
// the input standardized by its mean and deviation, segments of L samples every `step` of L,
// each faded in and out linearly over a tenth of it (the first not in, the last not out), the
// overlap divided by the summed fades, an input longer than two segments less a step reflected
// out by L − step on each side, a segment running past the end reflected when more than half of
// it is input, zero-padded when not. Stems come back scaled by the deviation; the mean (DC) goes
// to no stem.

export const STEMS = ['drums', 'bass', 'other', 'vocals'] as const;
export type LocalStem = (typeof STEMS)[number];

export type DemixOptions = {
  /** Samples per segment: the graph's fixed input (SCNet: 11 s at 44.1 kHz). */
  segment?: number;
  /** Fraction of a segment between starts: 0.25 hears every sample four times, 0.5 twice (half the work). */
  step?: number;
  /** Called after each segment with the share done (0..1). */
  onProgress?: (done: number) => void;
  /** Set to stop between segments; demix() then throws an Error named 'AbortError'. */
  signal?: { aborted: boolean };
};

/**
 * One segment through the graph: `input` holds C planes of L samples (channel after channel), the
 * result S·C planes of L samples (stem after stem, each its channels).
 */
export type SegmentRunner = (input: Float32Array, channels: number, length: number) => Promise<Float32Array>;

/** Finished samples, in order: `stems[s][c]` holds `length` samples starting at output sample `at`. */
export type Sink = (at: number, stems: Float32Array[][]) => void | Promise<void>;

const reflect = (i: number, n: number) => {
  if (n === 1) return 0;
  const p = 2 * (n - 1);
  i = ((i % p) + p) % p;
  return i < n ? i : p - i;
};

/** Lets the UI and timers run between heavy steps. */
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

export async function demix(channels: Float32Array[], run: SegmentRunner, sink: Sink, opts: DemixOptions = {}): Promise<void> {
  const C = channels.length;
  const N = channels[0].length;
  const S = STEMS.length;
  const L = opts.segment ?? 485100;
  const step = Math.max(1, Math.floor(L * (opts.step ?? 0.25)));
  const fade = Math.floor(L * 0.1);

  // standardize by the mono mix's mean and deviation (sample deviation, as torch.std)
  let mean = 0;
  for (let i = 0; i < N; i++) {
    let m = 0;
    for (let c = 0; c < C; c++) m += channels[c][i];
    mean += m / C;
  }
  mean /= N;
  let sq = 0;
  for (let i = 0; i < N; i++) {
    let m = 0;
    for (let c = 0; c < C; c++) m += channels[c][i];
    sq += (m / C - mean) ** 2;
  }
  const std = Math.sqrt(sq / Math.max(1, N - 1)) + 1e-8;
  await breathe();

  // the input reflected out by `border` on each side when it is long enough (x[i] = input[i − border])
  const border = L - step;
  const wide = border > 0 && N > 2 * border;
  const off = wide ? border : 0;
  const M = N + 2 * off;
  const at = (c: number, i: number) => channels[c][wide ? reflect(i - off, N) : i];
  const starts: number[] = [];
  for (let s = 0; ; s += step) {
    starts.push(s);
    if (s + L >= M) break;
  }

  // a rolling window of L samples from `base`: the weighted sums and the summed weights
  const acc = Array.from({ length: S }, () => Array.from({ length: C }, () => new Float32Array(L)));
  const wsum = new Float32Array(L);
  let base = 0;
  const input = new Float32Array(C * L);

  // samples [base, upto) of x are final: hand those inside the song to the sink, slide the window
  const flush = async (upto: number) => {
    const count = upto - base;
    if (count <= 0) return;
    const from = Math.max(base, off);
    const to = Math.min(upto, off + N);
    if (to > from) {
      const out = acc.map((st) =>
        st.map((a) => {
          const o = new Float32Array(to - from);
          for (let i = from; i < to; i++) {
            const w = wsum[i - base];
            o[i - from] = w > 0 ? (a[i - base] / w) * std : 0;
          }
          return o;
        }),
      );
      await sink(from - off, out);
    }
    const keep = L - count;
    for (const st of acc) for (const a of st) {
      a.copyWithin(0, count);
      a.fill(0, keep);
    }
    wsum.copyWithin(0, count);
    wsum.fill(0, keep);
    base = upto;
  };

  for (let k = 0; k < starts.length; k++) {
    if (opts.signal?.aborted) {
      const e = new Error('aborted');
      e.name = 'AbortError';
      throw e;
    }
    const start = starts[k];
    await flush(start);
    const len = Math.min(L, M - start);
    const mirror = len > L / 2;
    for (let c = 0; c < C; c++) {
      const plane = input.subarray(c * L, (c + 1) * L);
      for (let i = 0; i < L; i++) {
        const j = i < len ? start + i : mirror ? start + reflect(i, len) : -1;
        plane[i] = j < 0 ? 0 : (at(c, j) - mean) / std;
      }
    }
    await breathe();
    const y = await run(input, C, L);
    await breathe();
    const last = k === starts.length - 1;
    for (let i = 0; i < len; i++) {
      let w = 1;
      if (k > 0 && i < fade) w = i / (fade - 1);
      if (!last && i >= L - fade) w = Math.min(w, (L - 1 - i) / (fade - 1));
      wsum[i] += w;
    }
    for (let s = 0; s < S; s++)
      for (let c = 0; c < C; c++) {
        const a = acc[s][c];
        const src = y.subarray((s * C + c) * L, (s * C + c + 1) * L);
        for (let i = 0; i < len; i++) {
          let w = 1;
          if (k > 0 && i < fade) w = i / (fade - 1);
          if (!last && i >= L - fade) w = Math.min(w, (L - 1 - i) / (fade - 1));
          a[i] += src[i] * w;
        }
      }
    opts.onProgress?.((k + 1) / starts.length);
  }
  await flush(Math.min(M, base + L));
}
