// Splitting in the phone: the segments, fades and flushing around the graph (lib/localSplit/demix).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { demix } from '../src/lib/localSplit/demix.ts';

// A stand-in graph: each stem gets a quarter of the segment, so the stems must add back to the input
// (less its mean) wherever the segments overlap, end to end.
const quarter = async (input, C, L) => {
  const out = new Float32Array(4 * C * L);
  for (let s = 0; s < 4; s++) for (let c = 0; c < C; c++) for (let i = 0; i < L; i++) out[(s * C + c) * L + i] = input[c * L + i] / 4;
  return out;
};

for (const [N, step] of [[37000, 0.5], [37000, 0.25], [700, 0.5], [2500, 0.5]]) {
  test(`stems add back to the input: ${N} samples, step ${step}`, async () => {
    const x = [0, 1].map((c) => Float32Array.from({ length: N }, (_, i) => Math.sin(i * 0.013 + c) * 0.6 + 0.05));
    const got = [0, 1, 2, 3].map(() => [new Float32Array(N), new Float32Array(N)]);
    let next = 0;
    await demix(x, quarter, (at, stems) => {
      assert.equal(at, next, 'samples come out in order, none twice');
      next += stems[0][0].length;
      stems.forEach((st, s) => st.forEach((ch, c) => got[s][c].set(ch, at)));
    }, { segment: 1000, step });
    assert.equal(next, N, 'every sample comes out');
    const mean = (x[0].reduce((a, b) => a + b, 0) + x[1].reduce((a, b) => a + b, 0)) / (2 * N);
    let worst = 0;
    for (let c = 0; c < 2; c++) for (let i = 0; i < N; i++) {
      const sum = got[0][c][i] + got[1][c][i] + got[2][c][i] + got[3][c][i];
      worst = Math.max(worst, Math.abs(sum - (x[c][i] - mean)));
    }
    assert.ok(worst < 1e-4, `largest error ${worst}`);
  });
}

test('stops between segments when asked', async () => {
  const x = [new Float32Array(20000), new Float32Array(20000)];
  const signal = { aborted: false };
  let runs = 0;
  await assert.rejects(
    demix(x, async (i, C, L) => { if (++runs === 2) signal.aborted = true; return quarter(i, C, L); }, () => {}, { segment: 1000, step: 0.5, signal }),
    { name: 'AbortError' },
  );
  assert.equal(runs, 2);
});
