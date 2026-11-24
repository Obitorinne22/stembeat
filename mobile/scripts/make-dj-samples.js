// Writes the DJ console's sampler pads (assets/dj/*.wav): horn, siren, riser, drop. Synthesised here,
// so the app ships no third-party audio. Run: node scripts/make-dj-samples.js
const fs = require('fs');
const path = require('path');

const SR = 22050;
const out = path.join(__dirname, '..', 'assets', 'dj');

function wav(name, seconds, fn) {
  const n = Math.round(SR * seconds);
  const data = Buffer.alloc(n * 2);
  let peak = 0;
  const buf = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    buf[i] = fn(i / SR, i);
    peak = Math.max(peak, Math.abs(buf[i]));
  }
  const k = peak ? 0.89 / peak : 1;
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, buf[i] * k)) * 32767), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SR, 24);
  h.writeUInt32LE(SR * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(path.join(out, `${name}.wav`), Buffer.concat([h, data]));
}

const saw = (ph) => 2 * (ph - Math.floor(ph + 0.5));
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

// Horn: three blasts of a detuned saw stack.
wav('horn', 1.0, (t) => {
  const blasts = [[0, 0.14], [0.18, 0.14], [0.36, 0.55]];
  let v = 0;
  for (const [s, len] of blasts) {
    if (t < s || t > s + len) continue;
    const u = t - s;
    const env = Math.min(1, u / 0.015) * Math.min(1, (s + len - t) / 0.05);
    const f = 440 + 30 * (u / len);
    v += env * (saw(f * t) + 0.7 * saw(f * 1.5 * t) + 0.5 * saw(f * 2.01 * t));
  }
  return v;
});

// Siren: square wave wobbling 650–1150 Hz.
let sp = 0;
wav('siren', 1.8, (t) => {
  sp += (900 + 250 * Math.sin(2 * Math.PI * 3 * t)) / SR;
  const env = Math.min(1, t / 0.05) * Math.min(1, (1.8 - t) / 0.2);
  return env * (sp % 1 < 0.5 ? 0.5 : -0.5);
});

// Riser: noise through a resonant band-pass sweeping 300 Hz → 9 kHz.
let lp = 0;
let bp = 0;
wav('riser', 2.0, (t) => {
  const f = 300 * Math.pow(30, Math.min(1, t / 1.9));
  const q = 0.25;
  const w = 2 * Math.sin((Math.PI * f) / SR);
  const x = rnd();
  const hp = x - lp - q * bp;
  bp += w * hp;
  lp += w * bp;
  const env = Math.pow(Math.min(1, t / 1.9), 2) * Math.min(1, (2 - t) / 0.08);
  return env * bp;
});

// Drop: a sub boom sliding 110 → 30 Hz with a noise thump.
let dp = 0;
wav('drop', 1.4, (t) => {
  dp += (30 + 80 * Math.exp(-t * 2.5)) / SR;
  const env = Math.exp(-t * 2.2);
  return env * Math.sin(2 * Math.PI * dp) + 0.3 * Math.exp(-t * 12) * rnd();
});
console.log('wrote', fs.readdirSync(out));
