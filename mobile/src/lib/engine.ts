// The native audio engine (react-native-audio-api, a Web Audio graph running in C++). It is in the
// StemBeat build (dev build / Sideloadly IPA), not in Expo Go: there `nativeAudio()` is null and the
// players stay on expo-audio, so the app keeps working in Expo Go exactly as before.
//
// A StemDeck plays several stems from one clock, sample-accurately, with live tempo (pitch kept),
// live key shift (tempo kept), a filter, echo and reverb, per-stem gain / EQ / pan. Nothing waits
// for the server any more: the sound changes while the finger moves.
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import type * as AudioApi from 'react-native-audio-api';

type Api = typeof AudioApi;
type Ctx = InstanceType<Api['AudioContext']>;
type Buffer = InstanceType<Api['AudioBuffer']>;
type Source = InstanceType<Api['AudioBufferSourceNode']>;
type Gain = InstanceType<Api['GainNode']>;
type Biquad = InstanceType<Api['BiquadFilterNode']>;
type Panner = InstanceType<Api['StereoPannerNode']>;
type Delay = InstanceType<Api['DelayNode']>;
type Convolver = InstanceType<Api['ConvolverNode']>;

let api: Api | null | undefined;

/** The engine module, or null in Expo Go / on the web. */
export function nativeAudio(): Api | null {
  if (api !== undefined) return api;
  api = null;
  if (Platform.OS === 'web' || Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return api;
  try {
    // Required lazily: importing it where the native part is missing throws.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-audio-api') as Api;
    // expo-audio already runs the iOS audio session (playback / recording); one owner is enough.
    mod.AudioManager.disableSessionManagement();
    api = mod;
  } catch {
    api = null;
  }
  return api;
}

let ctx: Ctx | null = null;

/** One shared context for the whole app (the player, DJ decks and the studio share the output). */
export function audioContext(): Ctx | null {
  const a = nativeAudio();
  if (!a) return null;
  if (!ctx) ctx = new a.AudioContext();
  return ctx;
}

export type DeckFx = {
  /** 0..1, 0.5 = off; below: low-pass (darker), above: high-pass (thinner). */
  filter: number;
  /** 0..1 wet levels. */
  echo: number;
  reverb: number;
  /** Echo time in seconds (a dotted 1/8 at the track's BPM sounds musical). */
  echoTime: number;
};

export type StripFx = { high: number; low: number; pan: number }; // 0..1, 0.5 = flat / centre

const NEUTRAL_FX: DeckFx = { filter: 0.5, echo: 0, reverb: 0, echoTime: 0.375 };

type Strip = { buffer: Buffer | null; source: Source | null; low: Biquad; high: Biquad; pan: Panner; gain: Gain };

/**
 * Several stems (or one file) on one clock. Buffer sources cannot be restarted, so every play/seek
 * makes fresh sources that start together at the same context time and offset.
 */
export class StemDeck<K extends string = string> {
  private readonly c: Ctx;
  private strips = new Map<K, Strip>();
  private bus: Gain;
  private filter: Biquad;
  private echoSend: Gain;
  private delay: Delay;
  private feedback: Gain;
  private reverbSend: Gain;
  private convolver: Convolver;
  private master: Gain;
  private rate = 1;
  private cents = 0;
  private playing = false;
  /** Track position at `anchorTime` (context seconds); the position moves at `rate` from there. */
  private anchorPos = 0;
  private anchorTime = 0;
  private gen = 0;
  duration = 0;
  loaded = false;
  failed: string | null = null;
  /** Called when the end of the stems is reached while playing. */
  onEnded: (() => void) | null = null;

  constructor(c: Ctx) {
    this.c = c;
    this.bus = c.createGain();
    this.filter = c.createBiquadFilter();
    this.filter.type = 'allpass';
    this.master = c.createGain();
    this.echoSend = c.createGain();
    this.delay = c.createDelay(2);
    this.feedback = c.createGain();
    this.reverbSend = c.createGain();
    this.convolver = c.createConvolver();
    this.convolver.buffer = impulse(c, 2.4, 3);

    this.bus.connect(this.filter);
    this.filter.connect(this.master);
    this.filter.connect(this.echoSend);
    this.echoSend.connect(this.delay);
    this.delay.connect(this.feedback);
    this.feedback.connect(this.delay);
    this.delay.connect(this.master);
    this.filter.connect(this.reverbSend);
    this.reverbSend.connect(this.convolver);
    this.convolver.connect(this.master);
    this.master.connect(c.destination);
    this.setFx(NEUTRAL_FX);
  }

  /** Decode the stems (URLs or file:// paths). Resolves once all are in memory. */
  async load(urls: Partial<Record<K, string>>) {
    const a = nativeAudio()!;
    const entries = Object.entries(urls) as [K, string][];
    entries.forEach(([id]) => this.strip(id));
    try {
      const buffers = await Promise.all(entries.map(([, url]) => a.decodeAudioData(url)));
      entries.forEach(([id], i) => {
        this.strip(id).buffer = buffers[i];
      });
      this.duration = Math.max(0, ...buffers.map((b) => b.duration));
      this.loaded = true;
      if (this.playing) this.start(this.anchorPos);
    } catch (e) {
      this.failed = e instanceof Error ? e.message : String(e);
      throw e;
    }
  }

  private strip(id: K): Strip {
    let s = this.strips.get(id);
    if (s) return s;
    const low = this.c.createBiquadFilter();
    low.type = 'lowshelf';
    low.frequency.value = 220;
    const high = this.c.createBiquadFilter();
    high.type = 'highshelf';
    high.frequency.value = 3500;
    const pan = this.c.createStereoPanner();
    const gain = this.c.createGain();
    low.connect(high);
    high.connect(pan);
    pan.connect(gain);
    gain.connect(this.bus);
    s = { buffer: null, source: null, low, high, pan, gain };
    this.strips.set(id, s);
    return s;
  }

  get isPlaying() {
    return this.playing;
  }

  /** Where playback is, in track seconds. */
  get position() {
    if (!this.playing || !this.loaded) return this.anchorPos;
    const p = this.anchorPos + (this.c.currentTime - this.anchorTime) * this.rate;
    return this.duration ? Math.min(p, this.duration) : p;
  }

  private start(at: number) {
    this.stopSources();
    const gen = ++this.gen;
    const when = this.c.currentTime + 0.03;
    const offset = Math.max(0, Math.min(at, Math.max(0, this.duration - 0.01)));
    this.anchorPos = offset;
    this.anchorTime = when;
    let first = true;
    this.strips.forEach((s) => {
      if (!s.buffer) return;
      const src = this.c.createBufferSource({ pitchCorrection: true });
      src.buffer = s.buffer;
      src.playbackRate.value = this.rate;
      src.detune.value = this.cents;
      src.connect(s.low);
      if (first) {
        first = false;
        src.onended = () => {
          if (gen !== this.gen || !this.playing) return;
          this.playing = false;
          this.anchorPos = this.duration;
          this.onEnded?.();
        };
      }
      src.start(when, offset);
      s.source = src;
    });
  }

  private stopSources() {
    this.gen++;
    this.strips.forEach((s) => {
      if (!s.source) return;
      s.source.onended = null;
      try {
        s.source.stop();
      } catch {
        // already stopped
      }
      s.source.disconnect();
      s.source = null;
    });
  }

  play(at = this.anchorPos) {
    void this.c.resume();
    this.playing = true;
    this.anchorPos = at;
    if (this.loaded) this.start(at);
  }

  pause() {
    if (!this.playing) return;
    this.anchorPos = this.position;
    this.playing = false;
    this.stopSources();
  }

  seek(t: number) {
    const at = Math.max(0, this.duration ? Math.min(t, this.duration) : t);
    if (this.playing && this.loaded) this.start(at);
    else this.anchorPos = at;
  }

  /** Tempo: playback speed with the pitch kept (time-stretch). */
  setRate(rate: number) {
    if (rate === this.rate) return;
    this.anchorPos = this.position;
    this.anchorTime = this.c.currentTime;
    this.rate = rate;
    this.strips.forEach((s) => s.source?.playbackRate.setValueAtTime(rate, this.c.currentTime));
  }

  /** Key: pitch shift in semitones with the tempo kept. */
  setPitch(semitones: number) {
    const cents = semitones * 100;
    if (cents === this.cents) return;
    this.cents = cents;
    this.strips.forEach((s) => s.source?.detune.setValueAtTime(cents, this.c.currentTime));
  }

  setGain(id: K, v: number) {
    const s = this.strips.get(id);
    if (s) s.gain.gain.setTargetAtTime(v, this.c.currentTime, 0.015);
  }

  setMaster(v: number) {
    this.master.gain.setTargetAtTime(v, this.c.currentTime, 0.015);
  }

  /** Пульт: per-stem high / low shelf (±12 dB) and pan. */
  setStrip(id: K, fx: StripFx) {
    const s = this.strips.get(id);
    if (!s) return;
    const now = this.c.currentTime;
    s.low.gain.setTargetAtTime((fx.low - 0.5) * 24, now, 0.02);
    s.high.gain.setTargetAtTime((fx.high - 0.5) * 24, now, 0.02);
    s.pan.pan.setTargetAtTime((fx.pan - 0.5) * 2, now, 0.02);
  }

  setFx(fx: DeckFx) {
    const now = this.c.currentTime;
    const f = fx.filter;
    if (Math.abs(f - 0.5) < 0.03) {
      this.filter.type = 'allpass';
    } else if (f < 0.5) {
      // 0.5 → 20 kHz, 0 → 200 Hz, exponential so the sweep sounds even.
      this.filter.type = 'lowpass';
      this.filter.frequency.setTargetAtTime(200 * 100 ** (f / 0.5), now, 0.02);
      this.filter.Q.value = 0.9;
    } else {
      // 0.5 → 20 Hz, 1 → 4 kHz.
      this.filter.type = 'highpass';
      this.filter.frequency.setTargetAtTime(20 * 200 ** ((f - 0.5) / 0.5), now, 0.02);
      this.filter.Q.value = 0.9;
    }
    this.echoSend.gain.setTargetAtTime(fx.echo * 0.7, now, 0.03);
    this.feedback.gain.setTargetAtTime(0.25 + fx.echo * 0.35, now, 0.03);
    this.delay.delayTime.setTargetAtTime(Math.min(1.9, Math.max(0.05, fx.echoTime)), now, 0.05);
    this.reverbSend.gain.setTargetAtTime(fx.reverb * 0.9, now, 0.03);
  }

  dispose() {
    this.playing = false;
    this.stopSources();
    this.onEnded = null;
    this.master.disconnect();
    this.strips.forEach((s) => s.gain.disconnect());
    this.strips.clear();
  }
}

/** A stereo noise tail that decays like a room: the reverb's impulse response. */
function impulse(c: Ctx, seconds: number, decay: number): Buffer {
  const rate = c.sampleRate;
  const length = Math.floor(rate * seconds);
  const buf = c.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = new Float32Array(length);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** decay;
    buf.copyToChannel(data, ch);
  }
  return buf;
}
