import assert from 'node:assert/strict';
import test from 'node:test';
import { BARS, barFreq, FFT_LONG, FFT_SHORT, meterFrame, spectrumBars } from '../src/lib/spectrum.ts';
import { ART_COLORS, artColor, artIndex } from '../src/lib/artColor.ts';

const SR = 48000;
/** dB bins an analyser with a Blackman window would show for sine waves [hz, amplitude]. */
function bins(size, tones) {
  const hz = SR / size;
  const out = new Float32Array(size / 2).fill(-140);
  for (const [f, a] of tones) {
    const c = f / hz;
    const shape = [1, 0.6, 0.095, 0.0005];
    for (let i = Math.floor(c) - 3; i <= Math.ceil(c) + 3; i++) {
      const d = Math.abs(i - c);
      if (i < 0 || d >= 3) continue;
      const k = Math.floor(d);
      const v = a * 0.42 * (shape[k] + (shape[k + 1] - shape[k]) * (d - k));
      out[i] = Math.max(out[i], 20 * Math.log10(Math.max(1e-7, v)));
    }
  }
  return out;
}
const barOf = (f) => Array.from({ length: BARS }, (_, b) => b).find((b) => barFreq(b) <= f && f < barFreq(b + 1));

test('kick and bass notes show as separate peaks', () => {
  const bars = spectrumBars(bins(FFT_LONG, [[50, 0.5], [110, 0.5]]), bins(FFT_SHORT, [[50, 0.5], [110, 0.5]]), SR);
  const mid = Math.min(...bars.slice(barOf(50), barOf(110)));
  assert.ok(bars[barOf(50)] - mid > 0.15 && bars[barOf(110)] - mid > 0.15, bars.map((x) => x.toFixed(2)).join(' '));
});

test('low bars differ from their neighbours instead of one flat step', () => {
  const bars = spectrumBars(bins(FFT_LONG, [[60, 0.4]]), bins(FFT_SHORT, [[60, 0.4]]), SR);
  assert.ok(new Set(bars.slice(0, 20).map((x) => x.toFixed(2))).size > 5);
  assert.ok(Math.abs(bars.indexOf(Math.max(...bars)) - barOf(60)) <= 1);
});

test('each tone lights its own place, silence nothing', () => {
  for (const f of [40, 100, 440, 1000, 5000, 12000]) {
    const bars = spectrumBars(bins(FFT_LONG, [[f, 0.3]]), bins(FFT_SHORT, [[f, 0.3]]), SR);
    assert.ok(Math.abs(bars.indexOf(Math.max(...bars)) - barOf(f)) <= 1, `${f}`);
  }
  const quiet = new Float32Array(FFT_LONG / 2).fill(-Infinity);
  assert.ok(spectrumBars(quiet, new Float32Array(FFT_SHORT / 2).fill(-Infinity), SR).every((x) => x === 0));
});

test('pink-like noise is close to level across the graph', () => {
  const pink = (size) => Float32Array.from({ length: size / 2 }, (_, i) => -40 - 10 * Math.log10(Math.max(1, (i * SR) / size) / 1000) + 10 * Math.log10(SR / size / 23.4));
  const bars = spectrumBars(pink(FFT_LONG), pink(FFT_SHORT), SR).slice(6, -4);
  assert.ok(Math.max(...bars) - Math.min(...bars) < 0.32, bars.map((x) => x.toFixed(2)).join(' '));
});

test('meter rises at once, falls evenly and comes to rest', () => {
  const level = [0], cap = [0], hang = [0];
  for (let i = 0; i < 4; i++) meterFrame([1], level, cap, hang, 16);
  assert.ok(level[0] > 0.95);
  let frames = 0;
  while (meterFrame([0], level, cap, hang, 16) && frames < 400) frames++;
  assert.ok(frames > 20 && frames < 200, String(frames));
  assert.equal(cap[0], 0);
});

test('a track keeps its art colour and ids spread over all of them', () => {
  assert.equal(artColor('abc'), artColor('abc'));
  const n = ART_COLORS.map(() => 0);
  for (let i = 0; i < 800; i++) n[artIndex(`17${i}-track`)]++;
  assert.ok(n.length === 5 && Math.min(...n) > 110 && Math.max(...n) < 215, n.join(' '));
});
