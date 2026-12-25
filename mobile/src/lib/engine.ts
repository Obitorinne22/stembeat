// The native audio engine (react-native-audio-api, a Web Audio graph running in C++). It is in the
// StemBeat build (dev build / Sideloadly IPA), not in Expo Go: there `nativeAudio()` is null and the
// players stay on expo-audio, so the app keeps working in Expo Go exactly as before.
//
// A StemDeck plays several stems from one clock, sample-accurately, with live tempo (pitch kept),
// live key shift (tempo kept), a filter, echo and reverb, per-stem gain / EQ / pan. Nothing waits
// for the server any more: the sound changes while the finger moves.
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Directory, File, Paths } from 'expo-file-system';

import { authHeaders } from './api';
import { Platform } from 'react-native';
import type * as AudioApi from 'react-native-audio-api';

import { logError } from './crashlog';
import { FFT_LONG, FFT_SHORT } from './spectrum';
import { bandKind, EQ_FREQS, EQ_Q, EQ_RANGE } from './eq';

type Api = typeof AudioApi;
type Ctx = InstanceType<Api['AudioContext']>;
type Buffer = InstanceType<Api['AudioBuffer']>;
type Source = InstanceType<Api['AudioBufferSourceNode']>;
type Gain = InstanceType<Api['GainNode']>;
type Biquad = InstanceType<Api['BiquadFilterNode']>;
type Analyser = InstanceType<Api['AnalyserNode']>;
type Panner = InstanceType<Api['StereoPannerNode']>;
type Delay = InstanceType<Api['DelayNode']>;
type Convolver = InstanceType<Api['ConvolverNode']>;
type Shaper = InstanceType<Api['WaveShaperNode']>;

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
  /** «Лимит» 0..1: the output ceiling, -3 dB at 0 up to 0 dB at 1 (as the export's limiter). */
  limit?: number;
  /** «Нормализовать громкость»: bring the track to about -14 LUFS, like the exported file. */
  normalize?: boolean;
};

export type StripFx = { high: number; low: number; pan: number }; // 0..1, 0.5 = flat / centre

/** Студия: what the phone does to a take live (the rest of VocalFx is rendered by the server). */
export type ClipFx = {
  gain: number;
  low: number;
  presence: number;
  air: number;
  reverb: number;
  echo: number;
  radio: boolean;
  /** «Тон голоса», semitones (time-stretched: the take keeps its timing). */
  pitch?: number;
  /** «Дабл» 0..1: a second, slightly detuned and late copy of the voice. */
  double?: number;
};
export const NEUTRAL_CLIP_FX: ClipFx = { gain: 0, low: 0, presence: 0, air: 0, reverb: 0, echo: 0, radio: false, pitch: 0, double: 0 };

/** A recorded take placed on the track: plays from `offset` in its file at `at` on the track. */
export type Clip = { id: string; buffer: Buffer; at: number; offset: number; length: number; volume: number; fx: ClipFx };

const PREVIEW = '__preview';
/** «Дабл»: how far the second copy is detuned, cents (a second singer is never exactly in tune). */
const DOUBLE_CENTS = 9;

const NEUTRAL_FX: DeckFx = { filter: 0.5, echo: 0, reverb: 0, echoTime: 0.375, limit: 1, normalize: false };

type Strip = { buffer: Buffer | null; source: Source | null; low: Biquad; high: Biquad; pan: Panner; gain: Gain };
type ClipChain = {
  clip: Clip;
  source: Source | null;
  /** «Дабл»: the second copy of the voice, through its own level and a short delay into the EQ. */
  doubleSource: Source | null;
  doubleGain: Gain;
  doubleDelay: Delay;
  input: Gain;
  low: Biquad;
  presence: Biquad;
  air: Biquad;
  radio: Biquad;
  out: Gain;
  echo: Gain;
  reverb: Gain;
};

/**
 * Several stems (or one file) on one clock. Buffer sources cannot be restarted, so every play/seek
 * makes fresh sources that start together at the same context time and offset. Studio takes
 * (clips) are scheduled on the same clock, so they sit exactly on the beat.
 */
export class StemDeck<K extends string = string> {
  private readonly c: Ctx;
  private strips = new Map<K, Strip>();
  private clips = new Map<string, ClipChain>();
  private bus: Gain;
  private eqLow: Biquad;
  private eqMid: Biquad;
  private eqHigh: Biquad;
  private filter: Biquad;
  private echoSend: Gain;
  private delay: Delay;
  private feedback: Gain;
  private reverbSend: Gain;
  private convolver: Convolver;
  private master: Gain;
  private clipBus: Gain;
  /** Normalize: make-up gain measured from the loaded stems. */
  private loud: Gain;
  private limiter: Shaper;
  /** After the limiter: brings its fixed 0 dB curve down to the «Лимит» ceiling. */
  private ceilingGain: Gain;
  /** «Эквалайзер»: 10 bands on the whole mix (lib/eq.ts), then a trim so boosts do not just clip. */
  private geq: Biquad[] = [];
  private geqTrim: Gain;
  /** The master level for studio takes, which bypass the EQ. */
  private clipMaster: Gain;
  /** Taps the output for the spectrum on the EQ screen (passes the sound through unchanged). */
  private analyser: Analyser;
  /** The same with a long window, for the bass bars (lib/spectrum.ts). */
  private analyserLong: Analyser;
  /** Gain that brings the loaded stems to about -14 LUFS (1 until they are measured). */
  private normGain = 1;
  private fx: DeckFx = NEUTRAL_FX;
  private rate = 1;
  private cents = 0;
  private playing = false;
  /** Scratch: the sources run without time-stretch at the finger's speed (can be < 0). */
  private scratching = false;
  private scratchSpeed = 0;
  private scratchResume = false;
  private loop: { start: number; end: number } | null = null;
  /** Track position at `anchorTime` (context seconds); the position moves at `speed` from there. */
  private anchorPos = 0;
  private anchorTime = 0;
  private gen = 0;
  duration = 0;
  loaded = false;
  failed: string | null = null;
  /** Called once the deck can make sound (the preview or the stems are decoded). */
  onPlayable: (() => void) | null = null;
  /** Called when the end of the stems is reached while playing. */
  onEnded: (() => void) | null = null;

  constructor(c: Ctx) {
    this.c = c;
    this.bus = c.createGain();
    this.eqLow = c.createBiquadFilter();
    this.eqLow.type = 'lowshelf';
    this.eqLow.frequency.value = 250;
    this.eqMid = c.createBiquadFilter();
    this.eqMid.type = 'peaking';
    this.eqMid.frequency.value = 1000;
    this.eqMid.Q.value = 0.7;
    this.eqHigh = c.createBiquadFilter();
    this.eqHigh.type = 'highshelf';
    this.eqHigh.frequency.value = 4000;
    this.filter = c.createBiquadFilter();
    this.filter.type = 'allpass';
    this.master = c.createGain();
    this.clipBus = c.createGain();
    this.echoSend = c.createGain();
    this.delay = c.createDelay(2);
    this.feedback = c.createGain();
    this.reverbSend = c.createGain();
    this.convolver = c.createConvolver();
    this.convolver.buffer = impulse(c, 2.4, 3);

    this.bus.connect(this.eqLow);
    this.eqLow.connect(this.eqMid);
    this.eqMid.connect(this.eqHigh);
    this.eqHigh.connect(this.filter);
    this.filter.connect(this.master);
    this.filter.connect(this.echoSend);
    this.echoSend.connect(this.delay);
    this.delay.connect(this.feedback);
    this.feedback.connect(this.delay);
    this.delay.connect(this.master);
    this.filter.connect(this.reverbSend);
    this.reverbSend.connect(this.convolver);
    this.convolver.connect(this.master);
    // Master → normalize gain → soft limiter → out. The limiter also keeps four loud stems
    // from clipping the phone's output.
    // The shaper's curve can be set only once in this engine (setting it again threw «The curve can
    // only be set once» and broke the screen, user report 2026-11-28). So the curve is fixed at a
    // 0 dB ceiling and «Лимит» moves the level around it: ×1/ceiling before, ×ceiling after.
    this.loud = c.createGain();
    this.limiter = c.createWaveShaper();
    this.limiter.oversample = '2x';
    this.limiter.curve = limiterCurve(1);
    this.ceilingGain = c.createGain();
    // Master → EQ bands → trim → normalize → limiter → analyser → out.
    EQ_FREQS.forEach((f, i) => {
      const b = c.createBiquadFilter();
      const kind = bandKind(i);
      b.type = kind === 1 ? 'lowshelf' : kind === 2 ? 'highshelf' : 'peaking';
      b.frequency.value = f;
      if (kind === 0) b.Q.value = EQ_Q;
      b.gain.value = 0;
      this.geq.push(b);
    });
    this.geqTrim = c.createGain();
    this.master.connect(this.geq[0]);
    for (let i = 1; i < this.geq.length; i++) this.geq[i - 1].connect(this.geq[i]);
    this.geq[this.geq.length - 1].connect(this.geqTrim);
    this.geqTrim.connect(this.loud);
    // Studio takes join after the EQ: the EQ colors the beat only, exactly like the Studio export
    // (backend applies it to the beat stems), so the mixed file sounds like what was heard.
    this.clipMaster = c.createGain();
    this.clipBus.connect(this.clipMaster);
    this.clipMaster.connect(this.loud);
    this.loud.connect(this.limiter);
    this.limiter.connect(this.ceilingGain);
    this.analyser = c.createAnalyser();
    this.analyser.fftSize = FFT_SHORT;
    this.analyserLong = c.createAnalyser();
    this.analyserLong.fftSize = FFT_LONG;
    // No smoothing here: the bars have their own rise and fall on the UI thread, every frame.
    this.analyser.smoothingTimeConstant = 0;
    this.analyserLong.smoothingTimeConstant = 0;
    this.ceilingGain.connect(this.analyser);
    this.analyser.connect(this.analyserLong);
    this.analyserLong.connect(c.destination);
    this.setFx(NEUTRAL_FX);
  }

  /**
   * Decode the stems (URLs or file:// paths). Resolves once all are in memory.
   *
   * `preview`: a local file of the whole track (the user's original). It decodes in about a second,
   * so play() sounds right away; the stems take over at the same spot once they are downloaded and
   * decoded. Before this the record spun in silence for a long time (user report, 2026-11-25).
   */
  async load(urls: Partial<Record<K, string>>, preview?: string | null) {
    const entries = Object.entries(urls) as [K, string][];
    entries.forEach(([id]) => this.strip(id));
    const stems = Promise.all(entries.map(([, url]) => localCopy(url).then((uri) => this.decode(uri))));
    if (preview) {
      this.decode(preview).then(
        (buf) => {
          if (this.loaded || this.disposed) return;
          this.previewStrip().buffer = buf;
          this.duration = buf.duration;
          this.loaded = true;
          this.previewing = true;
          if (this.playing) this.start(this.anchorPos);
          this.onPlayable?.();
        },
        () => {},
      );
    }
    try {
      const buffers = await stems;
      if (this.disposed) return;
      const at = this.position;
      entries.forEach(([id], i) => {
        this.strip(id).buffer = buffers[i];
      });
      this.duration = Math.max(0, ...buffers.map((b) => b.duration));
      this.normGain = normalizeGain(buffers);
      const first = !this.loaded;
      this.dropPreview();
      this.loaded = true;
      this.setFx(this.fx);
      if (this.playing) this.start(at);
      if (first) this.onPlayable?.();
    } catch (e) {
      this.failed = e instanceof Error ? e.message : String(e);
      throw e;
    }
  }

  /** The original file plays while the stems load. */
  private previewing = false;
  private disposed = false;
  private gains = new Map<string, number>();

  get isPreviewing() {
    return this.previewing;
  }

  /**
   * Decode at the context's own sample rate. Without it the buffer kept the file's rate (44.1 kHz)
   * while the engine plays at the phone's (48 kHz): every track sounded ~9% fast and high.
   */
  private decode(uri: string) {
    return this.c.decodeAudioData(uri);
  }

  private previewStrip(): Strip {
    const s = this.strip(PREVIEW as K);
    s.gain.gain.value = this.previewLevel();
    return s;
  }

  /** The original stands in for the mix: as loud as the loudest stem (all off = silence). */
  private previewLevel() {
    let g = 0;
    let any = false;
    this.gains.forEach((v, id) => {
      if (id === PREVIEW) return;
      any = true;
      g = Math.max(g, v);
    });
    return any ? g : 1;
  }

  private dropPreview() {
    const s = this.strips.get(PREVIEW as K);
    if (!s) return;
    if (s.source) {
      s.source.onended = null;
      try {
        s.source.stop();
      } catch {
        // already stopped
      }
      s.source.disconnect();
    }
    s.gain.disconnect();
    this.strips.delete(PREVIEW as K);
    this.previewing = false;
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

  /** How fast the position moves now: the tempo, or the finger while scratching. */
  private get speed() {
    return this.scratching ? this.scratchSpeed : this.rate;
  }

  /** Where playback is, in track seconds. */
  get position() {
    if (!this.playing || !this.loaded) return this.anchorPos;
    let p = this.anchorPos + (this.c.currentTime - this.anchorTime) * this.speed;
    const l = this.loop;
    if (l && !this.scratching && this.anchorPos < l.end && p >= l.end) p = l.start + ((p - l.start) % (l.end - l.start));
    p = Math.max(0, p);
    return this.duration ? Math.min(p, this.duration) : p;
  }

  private reanchor() {
    this.anchorPos = this.position;
    this.anchorTime = this.c.currentTime;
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
      // Scratching plays the plain buffer (it can go backwards); otherwise time-stretch keeps the key.
      const src = this.c.createBufferSource({ pitchCorrection: !this.scratching });
      src.buffer = s.buffer;
      src.playbackRate.value = this.speed;
      if (!this.scratching) src.detune.value = this.cents;
      if (this.loop && !this.scratching) {
        src.loop = true;
        src.loopStart = this.loop.start;
        src.loopEnd = this.loop.end;
      }
      src.connect(s.low);
      if (first) {
        first = false;
        src.onended = () => {
          if (gen !== this.gen || !this.playing || this.scratching) return;
          this.playing = false;
          this.anchorPos = this.duration;
          this.onEnded?.();
        };
      }
      src.start(when, offset);
      s.source = src;
    });
    if (!this.scratching) this.scheduleClips(offset, when);
  }

  private stopSources() {
    this.gen++;
    const kill = (src: Source | null) => {
      if (!src) return;
      src.onended = null;
      try {
        src.stop();
      } catch {
        // already stopped
      }
      try {
        src.disconnect();
      } catch {
        // already disconnected
      }
    };
    this.strips.forEach((s) => {
      kill(s.source);
      s.source = null;
    });
    this.clips.forEach((ch) => {
      kill(ch.source);
      kill(ch.doubleSource);
      ch.source = null;
      ch.doubleSource = null;
    });
  }

  play(at = this.anchorPos) {
    at = fin(at, this.anchorPos);
    this.c.resume().catch(() => {});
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
    t = fin(t, this.anchorPos);
    const at = Math.max(0, this.duration ? Math.min(t, this.duration) : t);
    if (this.playing && this.loaded) this.start(at);
    else this.anchorPos = at;
  }

  /** Tempo: playback speed with the pitch kept (time-stretch). */
  setRate(rate: number) {
    rate = Math.max(0.25, Math.min(4, fin(rate, 1)));
    if (rate === this.rate) return;
    this.reanchor();
    this.rate = rate;
    if (this.scratching) return;
    const now = this.c.currentTime;
    this.strips.forEach((s) => s.source?.playbackRate.setValueAtTime(rate, now));
    this.clips.forEach((ch) => {
      ch.source?.playbackRate.setValueAtTime(rate, now);
      ch.doubleSource?.playbackRate.setValueAtTime(rate, now);
    });
  }

  /** Key: pitch shift in semitones with the tempo kept. */
  setPitch(semitones: number) {
    const cents = Math.max(-4800, Math.min(4800, fin(semitones, 0) * 100));
    if (cents === this.cents) return;
    this.cents = cents;
    if (this.scratching) return;
    this.strips.forEach((s) => s.source?.detune.setValueAtTime(cents, this.c.currentTime));
  }

  /** A loop on the track (seconds), sample-exact; null ends it and playback runs on. */
  setLoop(start: number | null, end?: number) {
    const ok = start != null && end != null && Number.isFinite(start) && Number.isFinite(end) && start >= 0;
    const next = ok && end! - start! > 0.01 ? { start: start!, end: Math.min(end!, this.duration || end!) } : null;
    if (JSON.stringify(next) === JSON.stringify(this.loop)) return;
    this.reanchor();
    this.loop = next;
    this.strips.forEach((s) => {
      if (!s.source) return;
      if (next) {
        s.source.loopStart = next.start;
        s.source.loopEnd = next.end;
      }
      s.source.loop = !!next;
    });
  }

  /** Scratch: the finger takes the record. While held the deck moves only with `scratchTo`. */
  scratchBegin() {
    if (!this.loaded || this.scratching) return;
    this.c.resume().catch(() => {});
    this.scratchResume = this.playing;
    const at = this.position;
    this.scratching = true;
    this.scratchSpeed = 0;
    this.playing = true;
    this.start(at);
  }

  /** The finger's speed in track seconds per second (negative = backwards). */
  scratchTo(speed: number) {
    if (!this.scratching) return;
    this.reanchor();
    this.scratchSpeed = Math.max(-4, Math.min(4, fin(speed, 0)));
    const now = this.c.currentTime;
    this.strips.forEach((s) => s.source?.playbackRate.setTargetAtTime(this.scratchSpeed, now, 0.008));
  }

  /** Let go: the record plays on (if it was playing) from where the finger left it. */
  scratchEnd(to?: number) {
    if (!this.scratching) return;
    // Where the finger let go: the record plays on from exactly there.
    const at = to != null && Number.isFinite(to) ? Math.max(0, this.duration ? Math.min(to, this.duration) : to) : this.position;
    this.scratching = false;
    this.scratchSpeed = 0;
    if (this.scratchResume) this.start(at);
    else {
      this.stopSources();
      this.playing = false;
      this.anchorPos = at;
    }
  }

  setGain(id: K, v: number) {
    v = Math.max(0, fin(v, 0));
    this.gains.set(id, v);
    const s = this.strips.get(id);
    if (s) s.gain.gain.setTargetAtTime(v, this.c.currentTime, 0.015);
    const p = this.strips.get(PREVIEW as K);
    if (p && id !== PREVIEW) p.gain.gain.setTargetAtTime(this.previewLevel(), this.c.currentTime, 0.015);
  }

  setMaster(v: number) {
    v = Math.max(0, fin(v, 1));
    this.master.gain.setTargetAtTime(v, this.c.currentTime, 0.015);
    this.clipMaster.gain.setTargetAtTime(v, this.c.currentTime, 0.015);
  }

  /** Пульт: per-stem high / low shelf (±12 dB) and pan. */
  setStrip(id: K, fx: StripFx) {
    const s = this.strips.get(id);
    if (!s || !fx) return;
    fx = { low: fin(fx.low, 0.5), high: fin(fx.high, 0.5), pan: fin(fx.pan, 0.5) };
    const now = this.c.currentTime;
    s.low.gain.setTargetAtTime((fx.low - 0.5) * 24, now, 0.02);
    s.high.gain.setTargetAtTime((fx.high - 0.5) * 24, now, 0.02);
    s.pan.pan.setTargetAtTime((fx.pan - 0.5) * 2, now, 0.02);
  }

  /** «Эквалайзер»: band gains in dB (lib/eq.ts EQ_FREQS order), off = all flat, trim in dB. */
  setGraphicEq(gains: number[], on: boolean, trimDb: number) {
    const now = this.c.currentTime;
    this.geq.forEach((b, i) => {
      const g = on ? Math.max(-EQ_RANGE, Math.min(EQ_RANGE, fin(gains[i], 0))) : 0;
      b.gain.setTargetAtTime(g, now, 0.012);
    });
    const trim = on ? Math.max(-EQ_RANGE, Math.min(0, fin(trimDb, 0))) : 0;
    this.geqTrim.gain.setTargetAtTime(10 ** (trim / 20), now, 0.03);
  }

  /** The output spectrum in dB per bin: the long window (bass) and the short one (the rest). */
  readSpectrum(long: Float32Array, short: Float32Array) {
    this.analyserLong.getFloatFrequencyData(long);
    this.analyser.getFloatFrequencyData(short);
  }

  /** DJ: the deck's 3-band EQ in dB (a kill is about -50 dB). */
  setEq(low: number, mid: number, high: number) {
    low = fin(low, 0);
    mid = fin(mid, 0);
    high = fin(high, 0);
    const now = this.c.currentTime;
    this.eqLow.gain.setTargetAtTime(low, now, 0.015);
    this.eqMid.gain.setTargetAtTime(mid, now, 0.015);
    this.eqHigh.gain.setTargetAtTime(high, now, 0.015);
  }

  setFx(fx: DeckFx) {
    fx = {
      ...fx,
      filter: fin(fx.filter, 0.5),
      echo: fin(fx.echo, 0),
      reverb: fin(fx.reverb, 0),
      echoTime: fin(fx.echoTime, 0.375),
      limit: fin(fx.limit ?? 1, 1),
    };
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
    this.fx = fx;
    const ceiling = 10 ** ((-3 * (1 - Math.max(0, Math.min(1, fx.limit ?? 1)))) / 20);
    this.loud.gain.setTargetAtTime((fx.normalize ? this.normGain : 1) / ceiling, now, 0.05);
    this.ceilingGain.gain.setTargetAtTime(ceiling, now, 0.05);
  }

  // -------------------------------------------------------------------------------------------
  // Студия: takes on the beat's clock, with live EQ / reverb / echo / «Рация».

  /** Replace the takes that play. Chains are kept for ids that stay (no clicks while editing). */
  setClips(list: Clip[]) {
    const keep = new Set(list.map((k) => k.id));
    this.clips.forEach((ch, id) => {
      if (keep.has(id)) return;
      this.stopClip(ch);
      ch.out.disconnect();
      ch.echo.disconnect();
      ch.reverb.disconnect();
      this.clips.delete(id);
    });
    let moved = false;
    list.forEach((clip) => {
      const ch = this.clips.get(clip.id);
      if (!ch) {
        this.clips.set(clip.id, this.clipChain(clip));
        moved = true;
        return;
      }
      if (ch.clip.buffer !== clip.buffer || ch.clip.at !== clip.at || ch.clip.offset !== clip.offset || ch.clip.length !== clip.length)
        moved = true;
      // «Дабл» turned on (or off) while playing: its second source has to start (or stop).
      if (ch.source && !!ch.doubleSource !== (clip.fx.double ?? 0) > 0.01) moved = true;
      ch.clip = clip;
      this.applyClip(ch);
    });
    // A take moved or appeared while playing: re-schedule just the takes.
    if (moved && this.playing && this.loaded && !this.scratching) {
      this.clips.forEach((ch) => this.stopClip(ch));
      this.scheduleClips(this.position, this.c.currentTime + 0.03);
    }
  }

  private stopClip(ch: ClipChain) {
    [ch.source, ch.doubleSource].forEach((src) => {
      if (!src) return;
      src.onended = null;
      try {
        src.stop();
      } catch {
        // already stopped
      }
      try {
        src.disconnect();
      } catch {
        // already disconnected
      }
    });
    ch.source = null;
    ch.doubleSource = null;
  }

  setClipVolume(id: string, volume: number) {
    const ch = this.clips.get(id);
    if (!ch) return;
    ch.clip = { ...ch.clip, volume };
    this.applyClip(ch);
  }

  private clipChain(clip: Clip): ClipChain {
    const c = this.c;
    const input = c.createGain();
    const low = c.createBiquadFilter();
    low.type = 'lowshelf';
    low.frequency.value = 200;
    const presence = c.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 3500;
    presence.Q.value = 0.9;
    const air = c.createBiquadFilter();
    air.type = 'highshelf';
    air.frequency.value = 10000;
    const radio = c.createBiquadFilter();
    radio.type = 'allpass';
    const out = c.createGain();
    const echo = c.createGain();
    const reverb = c.createGain();
    const doubleGain = c.createGain();
    doubleGain.gain.value = 0;
    const doubleDelay = c.createDelay(0.1);
    doubleDelay.delayTime.value = 0.028;
    doubleGain.connect(doubleDelay);
    doubleDelay.connect(low);
    input.connect(low);
    low.connect(presence);
    presence.connect(air);
    air.connect(radio);
    radio.connect(out);
    out.connect(this.clipBus);
    radio.connect(echo);
    echo.connect(this.delay);
    radio.connect(reverb);
    reverb.connect(this.convolver);
    const ch: ClipChain = { clip, source: null, doubleSource: null, doubleGain, doubleDelay, input, low, presence, air, radio, out, echo, reverb };
    this.applyClip(ch);
    return ch;
  }

  private applyClip(ch: ClipChain) {
    const now = this.c.currentTime;
    const fx = ch.clip.fx;
    const level = ch.clip.volume * 10 ** (fx.gain / 20);
    const dbl = Math.max(0, Math.min(1, fx.double ?? 0));
    ch.input.gain.setTargetAtTime(level, now, 0.015);
    ch.doubleGain.gain.setTargetAtTime(level * 0.55 * dbl, now, 0.03);
    const cents = Math.max(-1200, Math.min(1200, (fx.pitch ?? 0) * 100));
    ch.source?.detune.setValueAtTime(cents, now);
    ch.doubleSource?.detune.setValueAtTime(cents + DOUBLE_CENTS, now);
    ch.low.gain.setTargetAtTime(fx.low, now, 0.02);
    ch.presence.gain.setTargetAtTime(fx.presence, now, 0.02);
    ch.air.gain.setTargetAtTime(fx.air, now, 0.02);
    if (fx.radio) {
      ch.radio.type = 'bandpass';
      ch.radio.frequency.value = 1600;
      ch.radio.Q.value = 1.1;
    } else ch.radio.type = 'allpass';
    ch.echo.gain.setTargetAtTime(fx.echo * 0.6, now, 0.03);
    ch.reverb.gain.setTargetAtTime(fx.reverb * 0.8, now, 0.03);
  }

  /** Start every take that is still ahead of (or under) `at`, `when` being `at` in context time. */
  private scheduleClips(at: number, when: number) {
    this.clips.forEach((ch) => {
      const k = ch.clip;
      const into = at - k.at;
      if (!k.buffer || ![k.at, k.offset, k.length, into].every(Number.isFinite) || into >= k.length) return;
      try {
        const skip = Math.max(0, into);
        const cents = Math.max(-1200, Math.min(1200, (k.fx.pitch ?? 0) * 100));
        const make = (to: Gain, detune: number) => {
          const src = this.c.createBufferSource({ pitchCorrection: true });
          src.buffer = k.buffer;
          src.playbackRate.value = this.rate;
          if (detune) src.detune.value = detune;
          src.connect(to);
          src.start(when + Math.max(0, -into) / this.rate, Math.max(0, k.offset + skip), k.length - skip);
          return src;
        };
        ch.source = make(ch.input, cents);
        // The double costs a second time-stretcher: only when it is turned up.
        ch.doubleSource = (k.fx.double ?? 0) > 0.01 ? make(ch.doubleGain, cents + DOUBLE_CENTS) : null;
      } catch (e) {
        logError(e, 'studio take');
      }
    });
  }

  /**
   * Free the deck. Every node is disconnected, not just the strips: the old dispose left the
   * master chain (convolver reverb, echo feedback loop, limiter) wired to the speakers, so each
   * opened track added one more reverb that kept running on the audio thread for the rest of the
   * session. After a dozen tracks the sound crackled and iOS closed the app (user report, 2026-11-28).
   */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.playing = false;
    this.scratching = false;
    this.stopSources();
    this.onEnded = null;
    this.onPlayable = null;
    const cut = (n: { disconnect(): void } | null | undefined) => {
      try {
        n?.disconnect();
      } catch {
        // already disconnected
      }
    };
    this.strips.forEach((s) => {
      [s.low, s.high, s.pan, s.gain].forEach(cut);
      s.buffer = null;
    });
    this.strips.clear();
    this.clips.forEach((ch) => [ch.doubleGain, ch.doubleDelay, ch.input, ch.low, ch.presence, ch.air, ch.radio, ch.out, ch.echo, ch.reverb].forEach(cut));
    this.clips.clear();
    [
      this.bus,
      this.eqLow,
      this.eqMid,
      this.eqHigh,
      this.filter,
      this.echoSend,
      this.delay,
      this.feedback,
      this.reverbSend,
      this.convolver,
      this.clipBus,
      this.master,
      this.loud,
      this.limiter,
      this.ceilingGain,
      ...this.geq,
      this.geqTrim,
      this.clipMaster,
      this.analyser,
      this.analyserLong,
    ].forEach(cut);
  }
}

/**
 * A number the native engine can take. NaN or Infinity reaching a C++ param or a read index is
 * not an error there: it reads outside the buffer and the whole app closes.
 */
function fin(v: number | null | undefined, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** Decoded files by URI, so the studio does not decode a take again on every edit. */
const decoded = new Map<string, Promise<Buffer>>();
export function decodeCached(uri: string): Promise<Buffer> {
  let p = decoded.get(uri);
  if (!p) {
    // At the context's rate, or the take plays fast and high (see StemDeck.decode).
    p = audioContext()!.decodeAudioData(uri);
    p.catch(() => decoded.delete(uri));
    decoded.set(uri, p);
    if (decoded.size > 24) decoded.delete(decoded.keys().next().value as string);
  }
  return p;
}

/**
 * A soft limiter as a wave-shaper curve: straight up to 70% of the ceiling, then bends smoothly
 * so peaks never pass the ceiling (input beyond ±1 stays at the curve's ends).
 */
function limiterCurve(ceiling: number): Float32Array<ArrayBuffer> {
  const n = 2049;
  const curve = new Float32Array(n);
  const knee = 0.7 * ceiling;
  const room = ceiling - knee;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= knee ? a : knee + room * Math.tanh((a - knee) / room);
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}

/**
 * Make-up gain that brings the stems played together to about -14 LUFS (≈ -16 dBFS RMS for
 * music), like loudnorm on the export. Measured on 160 short slices, not the whole file, so a
 * long track costs a few milliseconds and no big copies.
 */
function normalizeGain(buffers: Buffer[]): number {
  const length = Math.min(...buffers.map((b) => b.length));
  if (!buffers.length || !Number.isFinite(length) || length < 4096) return 1;
  const slice = 1024;
  const slices = 160;
  const chunk = new Float32Array(slice);
  const sum = new Float32Array(slice);
  let energy = 0;
  let count = 0;
  for (let k = 0; k < slices; k++) {
    const at = Math.floor(((k + 0.5) / slices) * (length - slice));
    sum.fill(0);
    buffers.forEach((b) => {
      for (let ch = 0; ch < Math.min(2, b.numberOfChannels); ch++) {
        b.copyFromChannel(chunk, ch, at);
        const w = 1 / Math.min(2, b.numberOfChannels);
        for (let i = 0; i < slice; i++) sum[i] += chunk[i] * w;
      }
    });
    for (let i = 0; i < slice; i++) energy += sum[i] * sum[i];
    count += slice;
  }
  const rms = Math.sqrt(energy / count);
  if (rms < 1e-4) return 1;
  return Math.max(0.4, Math.min(3, 0.16 / rms));
}

/**
 * Stems from the server are kept in the phone's cache: the first open downloads them once (native,
 * straight to a file), every later open of the track (player, DJ, studio) starts from disk.
 * Local paths pass through.
 */
async function localCopy(url: string): Promise<string> {
  if (!/^https?:/i.test(url)) return url;
  const m = /\/jobs\/([^/]+)\/stems\/([^/?]+)/.exec(url);
  if (!m) return url;
  // No fallback to streaming the URL: the decoder sends no token and the server needs one, so a
  // failed download must fail the load (the track screen then says so and offers a retry).
  const dir = new Directory(Paths.cache, 'stems', m[1]);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, m[2]);
  if (file.exists && (file.size ?? 0) > 1024) return file.uri;
  const part = new File(dir, `${m[2]}.part`);
  // A fresh token each time (the sync copy could be an expired one: the server then answers 401
  // and the original kept playing instead of the stems). One retry for a dropped connection.
  for (let attempt = 0; ; attempt++) {
    if (part.exists) part.delete();
    try {
      await File.downloadFileAsync(url, part, { idempotent: true, headers: await authHeaders() });
      break;
    } catch (e) {
      if (attempt >= 1) throw e;
    }
  }
  part.move(file);
  return file.uri;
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
