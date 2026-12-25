// «Эквалайзер»: the drawn curve is the sound (same biquads), and flat/off never touches the export.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { EQ_FREQS, EQ_PRESETS, cleanGains, eqActive, eqCurve, eqExport, eqOf, eqTrim, freqToX } from '../src/lib/eq.ts';

const at = (gains, hz) => {
  const n = 2001;
  const c = eqCurve(gains, n);
  return c[Math.round(freqToX(hz) * (n - 1))];
};

test('a band peaks at its own frequency by its gain', () => {
  for (const [i, hz] of EQ_FREQS.entries()) {
    if (i === 0 || i === EQ_FREQS.length - 1) continue;
    const g = Array(10).fill(0);
    g[i] = 6;
    assert.ok(Math.abs(at(g, hz) - 6) < 0.6, `${hz} Hz: ${at(g, hz)}`);
    const away = hz * 8 < 16000 ? hz * 8 : hz / 8;
    assert.ok(Math.abs(at(g, away)) < 1.2, `${hz} Hz leaks three octaves away`);
  }
});

test('shelves lift the ends', () => {
  const g = Array(10).fill(0);
  g[0] = 9;
  g[9] = -9;
  assert.ok(at(g, 22) > 6);
  assert.ok(at(g, 19000) < -6);
  assert.ok(Math.abs(at(g, 1000)) < 0.5);
});

test('flat or off means no export and no trim', () => {
  assert.equal(eqExport(eqOf(undefined)), null);
  assert.equal(eqExport({ ...eqOf({ gains: [6, 0, 0, 0, 0, 0, 0, 0, 0, 0] }), on: false }), null);
  const e = eqExport(eqOf({ gains: [6, 0, 0, 0, 0, 0, 0, 0, 0, 0] }));
  assert.deepEqual(e, { gains: [6, 0, 0, 0, 0, 0, 0, 0, 0, 0], trim: -3 });
  assert.equal(eqTrim({ ...eqOf({ gains: [6] }), autoGain: false }), 0);
});

test('junk gains are cleaned, presets are valid', () => {
  assert.deepEqual(cleanGains([NaN, 99, -99, '3']), [0, 12, -12, 3, 0, 0, 0, 0, 0, 0]);
  for (const p of EQ_PRESETS) {
    assert.equal(p.gains.length, 10, p.id);
    assert.ok(p.gains.every((g) => Math.abs(g) <= 12), p.id);
  }
  assert.equal(eqActive(eqOf({ preset: 'bass', gains: EQ_PRESETS[1].gains })), true);
});
