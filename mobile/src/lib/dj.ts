// DJ console engine: two decks, each playing a track's 4 stems (or the original file when the track
// has no stems on the server), a crossfader, stem kills, hot cues, loops, rolls, pad effects,
// tempo/SYNC and key shift.
// In the StemBeat build each deck is a native StemDeck (lib/engine.ts): stems on one clock, real
// 3-band EQ and filter, key shift and keylock live on the phone, sample-exact loops, scratch on the
// jog (the record can go backwards). In Expo Go it falls back to expo-audio:
// - EQ and the filter work on the stems (Низ = бас, Серед = вокал + остальное, Верх = ударные);
// - the key shift is rendered by the server per stem (?pitch=N), like «Тон» on the track screen;
// - loops and jumps seek the players, so they are close but not sample-exact;
// - recording saves the set's tracklist with timestamps (recording the sound needs a native engine).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Alert } from 'react-native';
import { makeMutable } from 'react-native-reanimated';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { STEM_ORDER, type StemId } from '@/theme';
import { apiFetch, authHeadersSync, jobState, stemUrl } from './api';
import { localStemUri } from './localSplit/paths';
import { audioContext, nativeAudio, StemDeck } from './engine';
import { matchShift, parseKey, shiftKey, type Key } from './camelot';
import { markAudio } from './crashlog';
import { claimAudio } from './focus';
import { sourceUri } from './files';
import { pause as pauseStudio, releaseForDj } from './player';
import { FREE_SET_SECONDS, isPro } from './pro';
import { offerSet, saveSet } from './setSave';
import { useStore, type Track } from './store';
import { SetRecorder } from '../../modules/set-recorder';
import { tr } from '@/lib/i18n';

export type DeckId = 'A' | 'B';
export const DECKS: DeckId[] = ['A', 'B'];
export type PadMode = 'cues' | 'stems' | 'sampler' | 'auto' | 'roll' | 'fx';
export type Peaks = { hop: number; stems: Partial<Record<StemId, number[]>> };

export const LOOP_BEATS = [1, 2, 4, 8, 16];
export const AUTO_LOOPS = [2, 4, 8, 16];
export const ROLLS = [
  { label: '1/4', beats: 0.25 },
  { label: '1/2', beats: 0.5 },
  { label: '1', beats: 1 },
  { label: '2', beats: 2 },
];
export const PAD_FX = ['Дроп', 'Свип', 'Гейт', 'Брейк'];
export const SAMPLE_NAMES = ['Горн', 'Сирена', 'Подъём', 'Дроп'];
export const GATE_DIVS = [1, 0.5, 0.25]; // beats per gate step: 1 доля, 1/2, 1/4
/** Tempo fader range, like ±8 on a turntable. */
export const PITCH_RANGE = 0.08;
/** The native engine is here: real EQ/filter, live key shift, scratch. */
export const djNative = !!nativeAudio();

export type DeckState = {
  trackId: string | null;
  playing: boolean;
  /** Seconds into the track (updated ~7×/s; the UI extrapolates from djClock). */
  position: number;
  duration: number;
  /** Manual BPM fix: ×2, ÷2 or a tapped value (bpm = track.bpm × mul). */
  mul: number;
  rate: number;
  keylock: boolean;
  /** Key shift in semitones, rendered by the server. */
  semi: number;
  /** The server is rendering the shifted key; the old sound keeps playing. */
  rendering: boolean;
  stems: Record<StemId, boolean>;
  vol: number;
  eq: { filter: number; low: number; mid: number; high: number };
  fx: { gate: number; rhythm: number; brake: number };
  cues: (number | null)[];
  cuePoint: number;
  loop: { start: number; beats: number } | null;
  loopBeats: number;
  roll: number | null;
  fxHeld: number | null;
  braking: boolean;
  synced: boolean;
  padMode: PadMode;
  fMode: 'vol' | 'bpm';
  /** Stems from the server (true) or the original file (false: no stem kills, no key shift). */
  hasStems: boolean;
  peaks: Peaks | null;
};

const freshDeck = (): DeckState => ({
  trackId: null,
  playing: false,
  position: 0,
  duration: 0,
  mul: 1,
  rate: 1,
  keylock: true,
  semi: 0,
  rendering: false,
  stems: { vocals: true, drums: true, bass: true, other: true },
  vol: 0.85,
  eq: { filter: 0.5, low: 0.5, mid: 0.5, high: 0.5 },
  fx: { gate: 0, rhythm: 0.5, brake: 0.5 },
  cues: [null, null, null, null],
  cuePoint: 0,
  loop: null,
  loopBeats: 4,
  roll: null,
  fxHeld: null,
  braking: false,
  synced: false,
  padMode: 'cues',
  fMode: 'vol',
  hasStems: false,
  peaks: null,
});

type DjState = {
  decks: Record<DeckId, DeckState>;
  xf: number;
  quantize: boolean;
  autoplay: boolean;
  grid: boolean;
  display: 'stems' | 'mono';
  /** Index into the waveform zoom levels (parts.tsx PPS), 0 = whole phrase .. 4 = single hits. */
  zoom: number;
  recStart: number | null;
  /** The running recording writes sound (SetRecorder), not only the tracklist. */
  recSound: boolean;
  toast: { text: string; at: number } | null;
  /** A track uploaded from the console that is still being split: it lands on this deck when done. */
  incoming: Record<DeckId, string | null>;
};

export const useDj = create<DjState>(() => ({
  decks: { A: freshDeck(), B: freshDeck() },
  xf: 0.5,
  quantize: true,
  autoplay: false,
  grid: true,
  display: 'stems',
  zoom: 2,
  recStart: null,
  recSound: false,
  toast: null,
  incoming: { A: null, B: null },
}));

/**
 * «+ Загрузить новый трек» on the console: the upload and the split run while the console stays
 * open (it used to jump back to the upright screens, user report 2026-11-25); the track loads onto
 * the deck by itself once its stems are ready.
 */
export function expectTrack(id: DeckId, trackId: string) {
  useDj.setState((s) => ({ incoming: { ...s.incoming, [id]: trackId } }));
  watchIncoming();
}

let incomingWatch: (() => void) | null = null;
function watchIncoming() {
  if (incomingWatch) return;
  const check = () => {
    const { incoming } = useDj.getState();
    let left = false;
    DECKS.forEach((id) => {
      const tid = incoming[id];
      if (!tid) return;
      const t = useStore.getState().tracks.find((x) => x.id === tid);
      if (!t || t.status === 'failed') {
        useDj.setState((s) => ({ incoming: { ...s.incoming, [id]: null } }));
        if (t) toast(tr('Не получилось разделить: {0}', { 0: t.error ?? tr('попробуй другой файл') }));
        return;
      }
      if (t.status === 'done') {
        useDj.setState((s) => ({ incoming: { ...s.incoming, [id]: null } }));
        if (!deck(id).playing) loadTrack(id, t);
        else toast(tr('«{title}» готов: выбери его в списке треков', { title: t.title }));
        return;
      }
      left = true;
    });
    if (!left) {
      incomingWatch?.();
      incomingWatch = null;
    }
  };
  incomingWatch = useStore.subscribe(check);
  check();
}

/** Remembered per track between sessions: hot cues and the BPM fix. */
type Memory = { cues: Record<string, (number | null)[]>; mul: Record<string, number>; sets: DjSet[] };
export type DjSet = {
  at: number;
  length: number;
  tracks: { title: string; deck: DeckId; at: number }[];
  /** The Медиатека track holding the set's sound and video, when they were recorded. */
  trackId?: string;
};
export const useDjMemory = create<Memory>()(
  persist(() => ({ cues: {}, mul: {}, sets: [] }) as Memory, {
    name: 'stembeat-dj',
    storage: createJSONStorage(() => AsyncStorage),
  }),
);

/** Where each deck is, for the UI thread: position at time `t` (Date.now ms), moving at `speed`. */
export const djClock: Record<DeckId, ReturnType<typeof makeMutable<{ pos: number; speed: number; t: number }>>> = {
  A: makeMutable({ pos: 0, speed: 0, t: 0 }),
  B: makeMutable({ pos: 0, speed: 0, t: 0 }),
};
/**
 * A finger holds the deck (the waveform, the record or the overview): the UI thread draws it
 * exactly where the finger is (`grabPos`, track seconds), the sound follows from the JS side.
 * Before, every move went to JS and back before anything moved, so the waves dragged behind the
 * finger and stuttered (user report, 2026-11-28).
 */
export const djGrabOn: Record<DeckId, ReturnType<typeof makeMutable<boolean>>> = { A: makeMutable(false), B: makeMutable(false) };
export const djGrabPos: Record<DeckId, ReturnType<typeof makeMutable<number>>> = { A: makeMutable(0), B: makeMutable(0) };
/** Track length per deck for the UI thread (keeps a dragged wave inside the track). */
export const djDur: Record<DeckId, ReturnType<typeof makeMutable<number>>> = { A: makeMutable(0), B: makeMutable(0) };

/**
 * Where the decks are, for the readouts (a few times a second). Kept apart from useDj: a position
 * tick in the deck state re-drew the whole console 14 times a second, which made the jogs and
 * waves lag while playing.
 */
export const useDjPos = create<Record<DeckId, number>>(() => ({ A: 0, B: 0 }));
function setPos(id: DeckId, pos: number) {
  if (useDjPos.getState()[id] !== pos) useDjPos.setState({ [id]: pos } as Partial<Record<DeckId, number>>);
}

/** Output level 0..1 per deck, for the jog glow (estimated from the peaks: expo-audio has no meter). */
export const djLevel: Record<DeckId, ReturnType<typeof makeMutable<number>>> = { A: makeMutable(0), B: makeMutable(0) };

// ---------------------------------------------------------------------------------------------
// Players

type Deck = {
  players: Partial<Record<StemId, AudioPlayer>>;
  original: AudioPlayer | null;
  bend: number;
  brake: number;
  gateOpen: boolean;
  rollFrom: { pos: number; at: number } | null;
  lastSeek: number;
  jumpTimer: ReturnType<typeof setTimeout> | null;
  renderSeq: number;
  /** Bumped by pause / a newer play, so a play still waiting for the stems to load gives up. */
  playSeq: number;
  lastSync: number;
  /** Native engine: the deck's stems (or the original file as 'original'). */
  nd: StemDeck | null;
  /** Scratch on the jog: the finger's speed and when it last moved. */
  scratch: { speed: number; target: number; timer: ReturnType<typeof setInterval> } | null;
  /** SYNC phase lock: a tiny speed trim that keeps the beats on the other deck's beats. */
  lock: number;
  /** SYNC plays at the other deck's tempo times this (½ or 2 for half / double time). */
  syncK: number;
  /** CUE held on pause: the deck plays from the cue point until the button is let go. */
  cuePreview: boolean;
  lastLockSeek: number;
};
const blank = (): Deck => ({
  players: {},
  original: null,
  bend: 1,
  brake: 1,
  gateOpen: true,
  rollFrom: null,
  lastSeek: 0,
  jumpTimer: null,
  renderSeq: 0,
  playSeq: 0,
  lastSync: 0,
  nd: null,
  scratch: null,
  lock: 1,
  syncK: 1,
  cuePreview: false,
  lastLockSeek: 0,
});
const live: Record<DeckId, Deck> = { A: blank(), B: blank() };
const ORIGINAL = 'original';
const all = (id: DeckId) => [...Object.values(live[id].players), live[id].original].filter((p): p is AudioPlayer => !!p);
const lead = (id: DeckId) => live[id].players.drums ?? all(id)[0] ?? null;

let samplers: AudioPlayer[] = [];
const SAMPLE_FILES = [
  require('../../assets/dj/horn.wav'),
  require('../../assets/dj/siren.wav'),
  require('../../assets/dj/riser.wav'),
  require('../../assets/dj/drop.wav'),
];

const deck = (id: DeckId) => useDj.getState().decks[id];
const other = (id: DeckId): DeckId => (id === 'A' ? 'B' : 'A');
function patch(id: DeckId, p: Partial<DeckState>) {
  useDj.setState((s) => ({ decks: { ...s.decks, [id]: { ...s.decks[id], ...p } } }));
  if (p.position !== undefined) setPos(id, p.position);
  if (p.duration !== undefined) djDur[id].value = p.duration;
}
export function toast(text: string) {
  useDj.setState({ toast: { text, at: Date.now() } });
}
export const trackOf = (id: DeckId): Track | null => {
  const tid = deck(id).trackId;
  return tid ? (useStore.getState().tracks.find((t) => t.id === tid) ?? null) : null;
};

/** BPM of the deck's track after the manual fix, and what is playing now. */
export const trueBpm = (d: DeckState, t: Track | null) => (t?.bpm ?? 0) * d.mul;
export const liveBpm = (d: DeckState, t: Track | null) => trueBpm(d, t) * d.rate;
/** The key that sounds now: the track's key, shifted, plus the turntable pitch when keylock is off. */
export function liveKey(d: DeckState, t: Track | null): Key | null {
  const k = parseKey(t?.key);
  if (!k) return null;
  return shiftKey(k, d.semi + (d.keylock ? 0 : Math.round(12 * Math.log2(d.rate))));
}
const beatSec = (d: DeckState, t: Track | null) => {
  const b = trueBpm(d, t);
  return b > 30 ? 60 / b : 0.5;
};
const offsetOf = (t: Track | null) => t?.beatOffset ?? 0;

let modeSet = false;
async function ensureMode() {
  if (modeSet) return;
  modeSet = true;
  await setAudioModeAsync({
    playsInSilentMode: true,
    shouldPlayInBackground: true,
    interruptionMode: 'doNotMix',
    allowsRecording: false,
    shouldRouteThroughEarpiece: false,
  });
}

function release(id: DeckId) {
  stopScratchTimer(id);
  live[id].nd?.dispose();
  live[id].nd = null;
  all(id).forEach((p) => {
    p.pause();
    p.remove();
  });
  live[id].players = {};
  live[id].original = null;
}

/** Put a library track on a deck (stops what played there). */
export function loadTrack(id: DeckId, track: Track) {
  const was = deck(id);
  if (was.playing) pauseDeck(id);
  release(id);
  const wantsStems = !track.demo && !track.plain && (!!track.jobId || !!track.localStems) && track.status === 'done';
  const c = audioContext();
  if (c) {
    // The track screen's player gives its memory to the decks.
    releaseForDj();
    const urls: Record<string, string> = {};
    if (wantsStems) STEM_ORDER.forEach((s) => (urls[s] = localStemUri(track, s) ?? stemUrl(track.jobId!, s)));
    else {
      const uri = sourceUri(track);
      if (uri) urls[ORIGINAL] = uri;
    }
    startNative(id, c, urls, track, wantsStems ? sourceUri(track) : null);
  } else if (wantsStems) {
    STEM_ORDER.forEach((s) => {
      const local = localStemUri(track, s);
      live[id].players[s] = local
        ? createAudioPlayer(local, { updateInterval: 100 })
        : createAudioPlayer({ uri: stemUrl(track.jobId!, s), headers: authHeadersSync() }, { updateInterval: 100 });
    });
  } else {
    const uri = sourceUri(track);
    if (uri) live[id].original = createAudioPlayer(uri, { updateInterval: 100 });
  }
  const mem = useDjMemory.getState();
  patch(id, {
    ...freshDeck(),
    vol: was.vol,
    eq: was.eq,
    fx: was.fx,
    padMode: was.padMode,
    fMode: was.fMode,
    keylock: was.keylock,
    loopBeats: was.loopBeats,
    trackId: track.id,
    duration: track.duration ?? 0,
    mul: mem.mul[track.id] ?? 1,
    cues: mem.cues[track.id] ?? [null, null, null, null],
    hasStems: wantsStems,
  });
  djClock[id].value = { pos: 0, speed: 0, t: Date.now() };
  live[id].bend = 1;
  live[id].brake = 1;
  applyRate(id);
  applyVolumes(id);
  if (wantsStems && track.jobId) {
    void checkServer(id, track);
    void loadPeaks(id, track);
  }
  logSet(id, track);
  ensureTicker();
  if (!all(id).length && !live[id].nd) toast(tr('Файл трека не найден на телефоне. Загрузи трек заново'));
}

/** Native: a StemDeck for the deck; decoding runs in the background (play waits for it). */
function startNative(
  id: DeckId,
  c: NonNullable<ReturnType<typeof audioContext>>,
  urls: Record<string, string>,
  track: Track,
  preview?: string | null,
) {
  if (!Object.keys(urls).length) return;
  const nd = new StemDeck(c);
  live[id].nd = nd;
  markAudio(`DJ: ${DECKS.filter((d) => d === id || live[d].nd).join('+')}`);
  // The original sounds at once; the stems take over when they are in (play no longer waits).
  nd.onPlayable = () => {
    if (live[id].nd !== nd) return;
    applyRate(id);
    applyVolumes(id);
    applyLoop(id);
  };
  nd.load(urls, preview).then(
    () => {
      if (live[id].nd !== nd || deck(id).trackId !== track.id) return;
      if (nd.duration && Math.abs(nd.duration - deck(id).duration) > 0.5) patch(id, { duration: nd.duration });
      applyRate(id);
      applyVolumes(id);
      applyLoop(id);
    },
    () => {
      if (live[id].nd === nd) toast(tr('Трек не загрузился. Проверь интернет и сервер'));
    },
  );
}

/** If the server lost the stems, play the original file instead and say so. */
async function checkServer(id: DeckId, track: Track) {
  const state = await jobState(track.jobId!);
  if (state === 'ok' || deck(id).trackId !== track.id) return;
  const wasAt = livePos(id);
  const wasPlaying = deck(id).playing;
  if (wasPlaying) pauseDeck(id);
  release(id);
  const uri = sourceUri(track);
  const c = audioContext();
  if (c) {
    if (uri) startNative(id, c, { [ORIGINAL]: uri }, track);
    live[id].nd?.seek(wasAt);
  } else if (uri) live[id].original = createAudioPlayer(uri, { updateInterval: 100 });
  patch(id, { hasStems: false, peaks: null });
  applyRate(id);
  applyVolumes(id);
  toast(state === 'gone' ? tr('Сервер не нашёл стемы трека, играет оригинал') : tr('Сервер не отвечает, играет оригинал'));
  if (wasPlaying && live[id].nd) void playDeck(id);
}

async function loadPeaks(id: DeckId, track: Track) {
  try {
    // 10 ms steps: the zoomed-in wave shows single hits (an older server answers with 50 ms).
    const res = await apiFetch(`/jobs/${track.jobId}/peaks?hop=0.01`);
    if (!res.ok) return;
    const peaks = (await res.json()) as Peaks;
    if (deck(id).trackId === track.id) patch(id, { peaks });
  } catch {
    // No peaks: the console draws a stand-in wave.
  }
}

// ---------------------------------------------------------------------------------------------
// Volumes, rate, key

const xfGain = (id: DeckId, xf: number) => {
  const c = id === 'A' ? Math.cos((xf * Math.PI) / 2) : Math.sin((xf * Math.PI) / 2);
  return Math.min(1, c / Math.SQRT1_2);
};
/** EQ knob → gain: the left half cuts to silence (a kill), the right half stays at full. */
const eqGain = (v: number) => (v >= 0.5 ? 1 : Math.pow(v / 0.5, 1.6));
const EQ_BAND: Record<StemId, 'low' | 'mid' | 'high'> = { bass: 'low', vocals: 'mid', other: 'mid', drums: 'high' };

/** Gain of one stem on a deck after stem kills, EQ, filter, pad effects and the gate. */
export function stemGain(d: DeckState, s: StemId, gateOpen = true, native = false) {
  let g = d.stems[s] ? 1 : 0;
  if (d.fxHeld === 0 && (s === 'drums' || s === 'bass')) g = 0; // Дроп
  // The native engine has a real EQ and filter on the deck; Expo Go fakes them with the stems.
  if (!native) g *= eqGain(d.eq[EQ_BAND[s]]);
  const f = native ? 0.5 : d.eq.filter;
  if (f < 0.47) {
    // Low-pass feel: the bright stems go first.
    const k = f / 0.47;
    if (s === 'drums') g *= Math.pow(k, 1.4);
    if (s === 'vocals' || s === 'other') g *= Math.pow(k, 0.8);
  } else if (f > 0.53) {
    // High-pass feel: the bass goes first, then the kick-heavy drums.
    const k = 1 - (f - 0.53) / 0.47;
    if (s === 'bass') g *= Math.pow(k, 1.4);
    if (s === 'drums') g *= 0.4 + 0.6 * k;
  }
  const gate = d.fxHeld === 2 ? 1 : d.fx.gate;
  if (!gateOpen) g *= 1 - gate;
  return Math.max(0, Math.min(1, g));
}

export function applyVolumes(id: DeckId) {
  const d = deck(id);
  const base = d.vol * xfGain(id, useDj.getState().xf);
  const L = live[id];
  if (L.nd) {
    const nd = L.nd;
    STEM_ORDER.forEach((s) => nd.setGain(s, base * stemGain(d, s, L.gateOpen, true)));
    nd.setGain(ORIGINAL, base * Math.max(...STEM_ORDER.map((s) => stemGain(d, s, L.gateOpen, true))));
    nd.setEq(eqDb(d.eq.low), eqDb(d.eq.mid), eqDb(d.eq.high));
    nd.setFx({ filter: d.eq.filter, echo: 0, reverb: 0, echoTime: 0.375 });
    return;
  }
  STEM_ORDER.forEach((s) => {
    const p = L.players[s];
    if (p) p.volume = base * stemGain(d, s, L.gateOpen);
  });
  if (L.original) L.original.volume = base * Math.max(...STEM_ORDER.map((s) => stemGain(d, s, L.gateOpen)));
}

/** EQ knob → dB on the native EQ: up to +6 dB, the left half down to a kill. */
const eqDb = (v: number) => (v >= 0.5 ? ((v - 0.5) / 0.5) * 6 : 20 * Math.log10(Math.max(0.003, eqGain(v))));

function applyRate(id: DeckId) {
  const d = deck(id);
  const L = live[id];
  const r = Math.max(0.1, Math.min(2, d.rate * L.bend * L.brake * L.lock));
  const keep = d.keylock && L.brake === 1;
  if (L.nd) {
    // Keylock: the engine time-stretches, the key stays (plus the key shift). Off: like vinyl.
    L.nd.setRate(r);
    L.nd.setPitch(d.semi + (keep ? 0 : 12 * Math.log2(r)));
    return;
  }
  all(id).forEach((p) => {
    p.shouldCorrectPitch = keep;
    p.setPlaybackRate(r, 'high');
  });
}

export function setRate(id: DeckId, rate: number) {
  patch(id, { rate: Math.max(0.5, Math.min(1.5, rate)), synced: false });
  live[id].lock = 1;
  applyRate(id);
  // A deck synced to this one follows its tempo.
  followTempo(other(id));
}

export function setKeylock(id: DeckId, on: boolean) {
  patch(id, { keylock: on });
  applyRate(id);
}

/** Shift the key by re-rendering the stems on the server; swap at the live position when ready. */
export function setSemi(id: DeckId, semi: number) {
  const d = deck(id);
  const t = trackOf(id);
  if (!t) return;
  if (live[id].nd) {
    // Native: the key moves right away, on stems and on the original file alike.
    semi = Math.max(-6, Math.min(6, Math.round(semi)));
    if (semi === d.semi) return;
    patch(id, { semi });
    applyRate(id);
    toast(semi ? tr('Тон {0}{semi} пт', { 0: semi > 0 ? '+' : '', semi }) : tr('Тон как в оригинале'));
    return;
  }
  if (!d.hasStems || !t.jobId) {
    toast(tr('Тон меняется у разделённых треков: нужен сервер'));
    return;
  }
  semi = Math.max(-6, Math.min(6, Math.round(semi)));
  if (semi === d.semi) return;
  patch(id, { semi, rendering: true });
  const seq = ++live[id].renderSeq;
  const next: Partial<Record<StemId, AudioPlayer>> = {};
  STEM_ORDER.forEach((s) => {
    next[s] = createAudioPlayer({ uri: stemUrl(t.jobId!, s, semi ? `pitch=${semi}` : ''), headers: authHeadersSync() }, { updateInterval: 100 });
  });
  const started = Date.now();
  const wait = setInterval(() => {
    const fresh = Object.values(next) as AudioPlayer[];
    const stale = seq !== live[id].renderSeq || deck(id).trackId !== t.id;
    const ready = fresh.every((p) => p.isLoaded);
    if (stale) {
      clearInterval(wait);
      fresh.forEach((p) => p.remove());
      return;
    }
    if (!ready && Date.now() - started < 60000) return;
    clearInterval(wait);
    if (!ready) {
      fresh.forEach((p) => p.remove());
      patch(id, { rendering: false, semi: d.semi });
      toast(tr('Сервер не успел пересчитать тон'));
      return;
    }
    const at = livePos(id);
    const wasPlaying = deck(id).playing;
    const old = all(id);
    live[id].players = next;
    applyRate(id);
    applyVolumes(id);
    fresh.forEach((p) => p.seekTo(at, 0, 0));
    if (wasPlaying) fresh.forEach((p) => p.play());
    old.forEach((p) => {
      p.pause();
      p.remove();
    });
    patch(id, { rendering: false });
    toast(semi ? tr('Тон {0}{semi} пт', { 0: semi > 0 ? '+' : '', semi }) : tr('Тон как в оригинале'));
  }, 150);
}

/** Shift this deck's key to the nearest one that mixes with the other deck. */
export function matchKey(id: DeckId) {
  const d = deck(id);
  const o = deck(other(id));
  const mine = parseKey(trackOf(id)?.key);
  const theirs = liveKey(o, trackOf(other(id)));
  if (!mine || !theirs) {
    toast(tr('У одного из треков нет тональности'));
    return;
  }
  const extra = d.keylock ? 0 : Math.round(12 * Math.log2(d.rate));
  const s = matchShift(shiftKey(mine, extra), theirs, d.semi);
  if (s === null) toast(tr('Не нашлось сдвига в пределах ±6'));
  else if (s === d.semi) toast(tr('Ключи уже совместимы'));
  else setSemi(id, s);
}

// ---------------------------------------------------------------------------------------------
// Transport

export function livePos(id: DeckId) {
  const nd = live[id].nd;
  if (nd) return nd.loaded ? nd.position : deck(id).position;
  const p = lead(id);
  if (p && p.isLoaded) return p.currentTime;
  return deck(id).position;
}

function publishClock(id: DeckId, pos: number) {
  const d = deck(id);
  const L = live[id];
  const speed = L.scratch ? L.scratch.speed : d.playing ? d.rate * L.bend * L.brake : 0;
  djClock[id].value = { pos, speed, t: Date.now() };
}

export async function playDeck(id: DeckId) {
  if (scrubbing[id].timer) flushScrub(id);
  const d = deck(id);
  if (!d.trackId) return;
  claimAudio('studio');
  pauseStudio();
  await ensureMode();
  const nd = live[id].nd;
  if (nd) {
    if (!nd.loaded) {
      const tid = d.trackId;
      const seq = ++live[id].playSeq;
      toast(tr('Трек загружается…'));
      const started = Date.now();
      while (!nd.loaded && !nd.failed && Date.now() - started < 120000) {
        await new Promise((r) => setTimeout(r, 100));
        if (seq !== live[id].playSeq || deck(id).trackId !== tid || live[id].nd !== nd) return;
      }
      if (!nd.loaded) {
        toast(tr('Трек не загрузился. Проверь интернет и сервер'));
        return;
      }
    }
    live[id].brake = 1;
    applyRate(id);
    applyLoop(id);
    const at = deck(id).position;
    nd.play(at);
    patch(id, { playing: true, braking: false });
    publishClock(id, at);
    ensureTicker();
    hintSync(id);
    return;
  }
  const list = all(id);
  if (!list.length) {
    toast(tr('У трека нет звука на телефоне'));
    return;
  }
  // Four stems stream separately: start them only once all are loaded, or they start apart.
  if (list.some((p) => !p.isLoaded)) {
    const tid = d.trackId;
    const seq = ++live[id].playSeq;
    toast(tr('Трек загружается…'));
    const started = Date.now();
    while (all(id).some((p) => !p.isLoaded) && Date.now() - started < 15000) {
      await new Promise((r) => setTimeout(r, 100));
      if (seq !== live[id].playSeq || deck(id).trackId !== tid) return;
    }
    if (all(id).some((p) => !p.isLoaded)) {
      toast(tr('Трек не загрузился. Проверь, что сервер на ПК запущен'));
      return;
    }
  }
  const at = deck(id).position;
  const players = all(id);
  live[id].brake = 1;
  applyRate(id);
  players.forEach((p) => p.seekTo(at, 0, 0));
  players.forEach((p) => p.play());
  live[id].lastSync = Date.now();
  patch(id, { playing: true, braking: false });
  publishClock(id, at);
  ensureTicker();
  hintSync(id);
}

function hintSync(id: DeckId) {
  const d = deck(id);
  const o = deck(other(id));
  const tt = trackOf(id);
  const to = trackOf(other(id));
  if (o.playing && !d.synced && Math.abs(liveBpm(o, to) - liveBpm(d, tt)) > 0.05) toast(tr('Темпы разные. Нажми SYNC на деке {id}', { id }));
}

export function pauseDeck(id: DeckId) {
  live[id].playSeq++;
  const pos = livePos(id);
  live[id].nd?.pause();
  all(id).forEach((p) => p.pause());
  live[id].brake = 1;
  live[id].lock = 1;
  patch(id, { playing: false, position: pos, braking: false });
  applyRate(id);
  publishClock(id, pos);
}

export function togglePlay(id: DeckId) {
  // Play pressed while CUE is held: keep playing when CUE is let go (as on a CDJ).
  if (live[id].cuePreview) {
    live[id].cuePreview = false;
    return;
  }
  if (deck(id).playing) pauseDeck(id);
  else void playDeck(id);
}

export function seekDeck(id: DeckId, seconds: number) {
  const d = deck(id);
  const t = Math.max(0, Math.min(seconds, (d.duration || seconds + 1) - 0.05));
  live[id].nd?.seek(t);
  all(id).forEach((p) => p.seekTo(t, 0, 0));
  live[id].lastSeek = Date.now();
  patch(id, { position: t });
  publishClock(id, t);
}

/**
 * CUE like on a CDJ. Playing: back to the cue point and stop. Paused: the cue point moves to where the
 * deck stands, and while the button is held the deck plays from it; let go and it is back at the cue
 * point (user, 2026-11-28: «cue вообще не работает»: it only set a point, silently).
 */
export function cueDown(id: DeckId) {
  const d = deck(id);
  const L = live[id];
  if (!d.trackId) return;
  if (d.playing && !L.cuePreview) {
    pauseDeck(id);
    seekDeck(id, d.cuePoint);
    patch(id, { loop: null });
    return;
  }
  const here = livePos(id);
  if (Math.abs(here - d.cuePoint) > 0.02) {
    patch(id, { cuePoint: here });
    toast(tr('Дека {id}: точка CUE {1}', { id, 1: fmtCue(here) }));
  }
  L.cuePreview = true;
  void playDeck(id);
}

export function cueUp(id: DeckId) {
  const L = live[id];
  if (!L.cuePreview) return;
  L.cuePreview = false;
  pauseDeck(id);
  seekDeck(id, deck(id).cuePoint);
}

/** Old single-press form, for callers without press-in / press-out. */
export function cue(id: DeckId) {
  cueDown(id);
  cueUp(id);
}

const fmtCue = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Temporary speed change: the − / + buttons, the jog and the waveform while playing. */
export function bend(id: DeckId, factor: number) {
  live[id].bend = Math.max(0.6, Math.min(1.4, factor));
  applyRate(id);
  publishClock(id, livePos(id));
}

/** Jog or waveform moved while paused: move through the track (seeks and redraws are throttled). */
const scrubbing: Record<DeckId, { pos: number; at: number; timer: ReturnType<typeof setTimeout> | null }> = {
  A: { pos: 0, at: 0, timer: null },
  B: { pos: 0, at: 0, timer: null },
};
export function scrub(id: DeckId, seconds: number) {
  const d = deck(id);
  const t = Math.max(0, Math.min(seconds, d.duration || seconds));
  const s = scrubbing[id];
  s.pos = t;
  s.at = Date.now();
  publishClock(id, t);
  // The wave draws the chunks around this position: without it a fast drag showed empty gaps.
  setPos(id, t);
  if (!s.timer) s.timer = setTimeout(() => flushScrub(id), 80);
}
/** Where a scrub is now: the latest finger position, or the deck's position when not scrubbing. */
export function scrubBase(id: DeckId) {
  const s = scrubbing[id];
  return s.timer || Date.now() - s.at < 400 ? s.pos : deck(id).position;
}
function flushScrub(id: DeckId) {
  const s = scrubbing[id];
  if (s.timer) clearTimeout(s.timer);
  s.timer = null;
  live[id].nd?.seek(s.pos);
  all(id).forEach((pl) => pl.seekTo(s.pos, 0, 0));
  patch(id, { position: s.pos });
}

/**
 * Scratch (native engine): the finger on the record. While it is down the record follows it,
 * forwards and backwards, with the sound of the stems at that speed; let go and it plays on.
 */
export function scratchStart(id: DeckId, from?: number): boolean {
  const L = live[id];
  if (!L.nd || !L.nd.loaded || L.scratch) return false;
  L.nd.scratchBegin();
  const at = from ?? livePos(id);
  L.scratch = { speed: 0, target: at, timer: setInterval(() => steer(id), 16) };
  publishClock(id, at);
  return true;
}

/**
 * The record chases the finger: its speed is set so the sound reaches the finger's spot in about
 * 40 ms, and a still finger stops it. The sound cannot drift away from what is on screen.
 */
function steer(id: DeckId) {
  const sc = live[id].scratch;
  const nd = live[id].nd;
  if (!sc || !nd) return;
  const err = sc.target - nd.position;
  let speed = Math.abs(err) < 0.004 ? 0 : err / 0.04;
  speed = Math.max(-4, Math.min(4, speed));
  if (Math.abs(speed - sc.speed) < 0.01) return;
  sc.speed = speed;
  nd.scratchTo(speed);
}

/** The finger moved the record / wave to `pos` (track seconds). */
export function scratchTo(id: DeckId, pos: number) {
  const sc = live[id].scratch;
  if (!sc) return;
  const dur = deck(id).duration || live[id].nd?.duration || pos;
  sc.target = Math.max(0, Math.min(pos, dur));
  steer(id);
}

/** The record turned by `deg` degrees (one turn of the jog is 1.8 s of the track). */
export function scratchMove(id: DeckId, deg: number) {
  const sc = live[id].scratch;
  if (sc) scratchTo(id, sc.target + deg / 200);
}

/**
 * The waveform (or the scratch area of the record) under a finger, at track position `pos` that
 * the UI thread already draws. Native engine: a scratch with sound, the deck plays on from there
 * when let go. Expo Go: paused it moves through the track, playing it nudges the tempo.
 */
const waveHeld: Record<DeckId, 'scratch' | 'scrub' | 'bend' | null> = { A: null, B: null };
const waveLast: Record<DeckId, number> = { A: 0, B: 0 };
export function waveGrab(id: DeckId, pos: number) {
  const d = deck(id);
  waveLast[id] = pos;
  if (!d.trackId) {
    waveHeld[id] = null;
    djGrabOn[id].value = false;
    return;
  }
  if (djNative && scratchStart(id, pos)) waveHeld[id] = 'scratch';
  else if (d.playing) {
    // The tempo nudge moves with the clock, not with the finger.
    waveHeld[id] = 'bend';
    djGrabOn[id].value = false;
  } else waveHeld[id] = 'scrub';
}
export function waveTo(id: DeckId, pos: number) {
  const mode = waveHeld[id];
  const delta = pos - waveLast[id];
  waveLast[id] = pos;
  if (mode === 'scratch') scratchTo(id, pos);
  else if (mode === 'scrub') scrub(id, pos);
  else if (mode === 'bend') bend(id, 1 + delta * 4);
}
export function waveRelease(id: DeckId, pos: number) {
  const mode = waveHeld[id];
  waveHeld[id] = null;
  if (mode === 'scratch') scratchEnd(id, pos);
  else if (mode === 'scrub') {
    scrub(id, pos);
    flushScrub(id);
  } else if (mode === 'bend') bend(id, 1);
  djGrabOn[id].value = false;
}
/** Waveform, legacy relative form (seconds moved): kept for callers that drag by a delta. */
export function waveMove(id: DeckId, seconds: number) {
  waveTo(id, waveLast[id] + seconds);
}

export function scratchEnd(id: DeckId, at?: number) {
  const L = live[id];
  if (!L.scratch) {
    djGrabOn[id].value = false;
    return;
  }
  const target = at ?? L.scratch.target;
  stopScratchTimer(id);
  L.nd?.scratchEnd(target);
  const pos = livePos(id);
  patch(id, { position: pos });
  live[id].lastSeek = Date.now();
  publishClock(id, pos);
  djGrabOn[id].value = false;
}

function stopScratchTimer(id: DeckId) {
  const sc = live[id].scratch;
  if (!sc) return;
  clearInterval(sc.timer);
  live[id].scratch = null;
}

/** Native: put the deck's loop / roll on the engine (sample-exact, no seeking). */
function applyLoop(id: DeckId) {
  const nd = live[id].nd;
  if (!nd) return;
  const d = deck(id);
  if (!d.loop) {
    nd.setLoop(null);
    return;
  }
  const b = beatSec(d, trackOf(id));
  nd.setLoop(d.loop.start, d.loop.start + d.loop.beats * b);
}

// Loops change in many places (pads, auto-loop, rolls, CUE); follow them from the store.
let loopKeys: Record<DeckId, string> = { A: '', B: '' };
useDj.subscribe((s) => {
  DECKS.forEach((id) => {
    if (!live[id].nd) return;
    const d = s.decks[id];
    const key = d.loop ? `${d.loop.start}|${d.loop.beats}|${d.mul}` : '';
    if (key === loopKeys[id]) return;
    loopKeys[id] = key;
    applyLoop(id);
  });
});

/**
 * SYNC tempo: the other deck's tempo, or half / double of it when that is closer to the track's own
 * (user, 2026-11-28: an 86 BPM track synced to 143.8 jumped to +50% and stuck at the limit; now it
 * plays at 71.9, −16%, with every beat on every second beat of the other deck).
 */
function syncTarget(id: DeckId): { rate: number; k: number } | null {
  const t = trackOf(id);
  const to = trackOf(other(id));
  const base = trueBpm(deck(id), t);
  const target = liveBpm(deck(other(id)), to);
  if (!(base > 30) || !(target > 30)) return null;
  let best = { rate: target / base, k: 1 };
  for (const k of [0.5, 2]) {
    const rate = (target * k) / base;
    if (Math.abs(Math.log(rate)) < Math.abs(Math.log(best.rate))) best = { rate, k };
  }
  return best;
}

/**
 * How far this deck's beat is from the other deck's beat, in track seconds of this deck (−½..½ of
 * the longer beat). Half / double time is matched by counting the faster deck's beats in pairs.
 */
function phaseGap(id: DeckId, k: number) {
  const o = other(id);
  const t = trackOf(id);
  const to = trackOf(o);
  const bMine = beatSec(deck(id), t) * (k === 2 ? 2 : 1);
  const bTheirs = beatSec(deck(o), to) * (k === 0.5 ? 2 : 1);
  const ph = (pos: number, off: number, b: number) => ((((pos - off) / b) % 1) + 1) % 1;
  let diff = ph(livePos(o), offsetOf(to), bTheirs) - ph(livePos(id), offsetOf(t), bMine);
  if (diff > 0.5) diff -= 1;
  if (diff < -0.5) diff += 1;
  return diff * bMine;
}

export function sync(id: DeckId) {
  const t = trackOf(id);
  const to = trackOf(other(id));
  if (!t?.bpm || !to?.bpm) {
    toast(tr('Нет BPM у одного из треков'));
    return;
  }
  const s = syncTarget(id);
  if (!s) return;
  if (s.rate < 0.5 || s.rate > 1.5) {
    toast(tr('Темпы слишком разные даже для двойного темпа'));
    return;
  }
  const L = live[id];
  L.syncK = s.k;
  L.lock = 1;
  patch(id, { rate: s.rate });
  applyRate(id);
  if (deck(other(id)).playing) seekDeck(id, livePos(id) + phaseGap(id, s.k));
  patch(id, { synced: true });
  const how = s.k === 1 ? '' : s.k === 0.5 ? tr(' (половинный темп)') : tr(' (двойной темп)');
  toast(tr('Дека {id} → {1} BPM{how}, доли совпали', { id, 1: liveBpm(deck(id), t).toFixed(1), how }));
}

/** A synced deck takes the other deck's new tempo (its fader, ±, BPM panel). */
function followTempo(id: DeckId) {
  if (!deck(id).synced) return;
  const L = live[id];
  const t = trackOf(id);
  const to = trackOf(other(id));
  const base = trueBpm(deck(id), t);
  const target = liveBpm(deck(other(id)), to) * L.syncK;
  if (!(base > 30) || !(target > 30)) return;
  const rate = Math.max(0.5, Math.min(1.5, target / base));
  if (Math.abs(rate - deck(id).rate) < 1e-4) return;
  patch(id, { rate });
  applyRate(id);
}

/**
 * Phase lock while both decks play and this one is synced: the grids would slowly slide apart
 * (rounding, a nudge, a jump), so the speed is trimmed by up to 3% until the beats meet again;
 * a big gap (a jump far off the beat) is closed with one quick seek.
 */
function holdPhase(id: DeckId, now: number) {
  const L = live[id];
  const d = deck(id);
  let lock = 1;
  if (d.synced && d.playing && deck(other(id)).playing && !L.scratch && L.bend === 1 && L.brake === 1 && !d.loop && now - L.lastSeek > 400) {
    const gap = phaseGap(id, L.syncK);
    if (Math.abs(gap) > 0.12 && now - L.lastLockSeek > 1500) {
      L.lastLockSeek = now;
      seekDeck(id, livePos(id) + gap);
    } else if (Math.abs(gap) > 0.004) lock = 1 + Math.max(-0.03, Math.min(0.03, gap * 1.5));
  }
  if (Math.abs(lock - L.lock) > 0.0015 || (lock === 1 && L.lock !== 1)) {
    L.lock = lock;
    applyRate(id);
  }
}

/** Correct a wrong BPM: ×2, ÷2, or 0 to undo. */
export function fixBpm(id: DeckId, factor: number) {
  const d = deck(id);
  const mul = factor ? d.mul * factor : 1;
  setMul(id, mul);
}

export function tapBpm(id: DeckId, bpm: number) {
  const t = trackOf(id);
  if (!t || !(bpm > 30 && bpm < 300)) return;
  if (!t.bpm) {
    // The server found no tempo: the tapped one becomes the track's BPM, with the grid starting here.
    const d = deck(id);
    const raw = bpm / d.rate;
    const beat = 60 / raw;
    useStore.getState().updateTrack(t.id, { bpm: raw, beatOffset: ((livePos(id) % beat) + beat) % beat });
    patch(id, { mul: 1, synced: false });
    toast(tr('BPM трека: {0}', { 0: raw.toFixed(1) }));
    return;
  }
  setMul(id, bpm / (t.bpm * deck(id).rate));
}

function setMul(id: DeckId, mul: number) {
  const d = deck(id);
  patch(id, { mul, synced: false });
  if (d.trackId) useDjMemory.setState((m) => ({ mul: { ...m.mul, [d.trackId!]: mul } }));
  const t = trackOf(id);
  toast(tr('BPM трека: {0}', { 0: trueBpm(deck(id), t).toFixed(1) }));
}

// ---------------------------------------------------------------------------------------------
// Cues, loops, pads

function saveCues(id: DeckId, cues: (number | null)[]) {
  const tid = deck(id).trackId;
  patch(id, { cues });
  if (tid) useDjMemory.setState((m) => ({ cues: { ...m.cues, [tid]: cues } }));
}

/**
 * Jump to a hot cue at once (no waiting for the next beat: users felt it as pads lagging by up to a
 * beat). With quantize on, the jump keeps where we are inside the beat, so the music stays on the
 * grid and a synced deck stays with the other one.
 */
function quantizedJump(id: DeckId, to: number) {
  const L = live[id];
  if (L.jumpTimer) clearTimeout(L.jumpTimer);
  L.jumpTimer = null;
  const d = deck(id);
  if (!d.playing || !useDj.getState().quantize) {
    seekDeck(id, to);
    return;
  }
  const t = trackOf(id);
  const b = beatSec(d, t);
  const off = offsetOf(t);
  const ph = (x: number) => ((((x - off) / b) % 1) + 1) % 1;
  let diff = ph(livePos(id)) - ph(to);
  if (diff > 0.5) diff -= 1;
  if (diff < -0.5) diff += 1;
  seekDeck(id, Math.max(0, to + diff * b));
}

function snap(id: DeckId, pos: number) {
  if (!useDj.getState().quantize) return pos;
  const t = trackOf(id);
  const b = beatSec(deck(id), t);
  const off = offsetOf(t);
  return Math.max(0, off + Math.round((pos - off) / b) * b);
}

export function hotCue(id: DeckId, i: number) {
  const d = deck(id);
  const c = d.cues[i];
  if (c != null) {
    patch(id, { loop: null });
    quantizedJump(id, c);
  } else {
    const at = snap(id, livePos(id));
    const cues = [...d.cues];
    cues[i] = at;
    saveCues(id, cues);
    toast(tr('Метка {0} поставлена', { 0: i + 1 }));
  }
}

export function clearCue(id: DeckId, i: number) {
  const cues = [...deck(id).cues];
  cues[i] = null;
  saveCues(id, cues);
  toast(tr('Метка {0} стёрта', { 0: i + 1 }));
}

export function setLoop(id: DeckId, beats: number | null) {
  if (!beats) {
    patch(id, { loop: null });
    return;
  }
  const t = trackOf(id);
  const b = beatSec(deck(id), t);
  const pos = livePos(id);
  const off = offsetOf(t);
  const start = useDj.getState().quantize ? Math.max(0, off + Math.floor((pos - off) / b) * b) : pos;
  patch(id, { loop: { start, beats }, loopBeats: beats });
  toast(tr('Дека {id}: луп {1}', { id, 1: beatsWord(beats) }));
}

export function resizeLoop(id: DeckId, dir: -1 | 1) {
  const d = deck(id);
  const i = Math.max(0, Math.min(LOOP_BEATS.length - 1, LOOP_BEATS.indexOf(d.loopBeats) + dir));
  const beats = LOOP_BEATS[i];
  patch(id, { loopBeats: beats, loop: d.loop ? { ...d.loop, beats } : null });
  toast(tr('Луп: {0}', { 0: beatsWord(beats) }));
}

export const beatsWord = (n: number) => `${n} ${n === 1 ? tr('доля') : n < 5 ? tr('доли') : tr('долей')}`;

export function setPadMode(id: DeckId, padMode: PadMode) {
  patch(id, { padMode });
}

export function toggleStem(id: DeckId, s: StemId) {
  const d = deck(id);
  if (!d.hasStems) toast(tr('Стемы появятся, когда трек разделится на сервере'));
  patch(id, { stems: { ...d.stems, [s]: !d.stems[s] } });
  applyVolumes(id);
}

export function padDown(id: DeckId, i: number) {
  const d = deck(id);
  switch (d.padMode) {
    case 'cues':
      hotCue(id, i);
      break;
    case 'stems':
      toggleStem(id, STEM_ORDER[i]);
      break;
    case 'sampler':
      playSample(i);
      break;
    case 'auto': {
      const beats = AUTO_LOOPS[i];
      setLoop(id, d.loop && d.loop.beats === beats ? null : beats);
      break;
    }
    case 'roll': {
      if (!d.playing) return;
      const pos = livePos(id);
      live[id].rollFrom = { pos, at: Date.now() };
      const t = trackOf(id);
      const b = beatSec(d, t) * ROLLS[i].beats;
      const off = offsetOf(t);
      const start = useDj.getState().quantize ? off + Math.floor((pos - off) / b) * b : pos;
      patch(id, { roll: i, loop: { start: Math.max(0, start), beats: ROLLS[i].beats } });
      break;
    }
    case 'fx':
      patch(id, { fxHeld: i });
      if (i === 1) startSweep(id);
      if (i === 3 && d.playing) patch(id, { braking: true });
      applyVolumes(id);
      break;
  }
}

export function padUp(id: DeckId, i: number) {
  const d = deck(id);
  if (d.padMode === 'roll' && d.roll === i) {
    const from = live[id].rollFrom;
    live[id].rollFrom = null;
    patch(id, { roll: null, loop: null });
    // Back to where the track would be without the roll.
    if (from) seekDeck(id, from.pos + ((Date.now() - from.at) / 1000) * d.rate);
  }
  if (d.padMode === 'fx' && d.fxHeld === i) {
    if (i === 1) stopSweep(id);
    patch(id, { fxHeld: null });
    applyVolumes(id);
  }
}

/** Свип: the filter knob runs to the high-pass side over 8 beats while the pad is held. */
const sweeps: Partial<Record<DeckId, { timer: ReturnType<typeof setInterval>; was: number }>> = {};
function startSweep(id: DeckId) {
  stopSweep(id);
  const d = deck(id);
  const was = d.eq.filter;
  const dur = beatSec(d, trackOf(id)) * 8 * 1000;
  const t0 = Date.now();
  const timer = setInterval(() => {
    const k = Math.min(1, (Date.now() - t0) / dur);
    patch(id, { eq: { ...deck(id).eq, filter: 0.5 + 0.48 * k } });
    applyVolumes(id);
  }, 50);
  sweeps[id] = { timer, was };
}
function stopSweep(id: DeckId) {
  const s = sweeps[id];
  if (!s) return;
  clearInterval(s.timer);
  patch(id, { eq: { ...deck(id).eq, filter: s.was } });
  delete sweeps[id];
  applyVolumes(id);
}

export function playSample(i: number) {
  if (!samplers.length) samplers = SAMPLE_FILES.map((f) => createAudioPlayer(f));
  const p = samplers[i];
  void ensureMode();
  p.seekTo(0);
  p.play();
}

// ---------------------------------------------------------------------------------------------
// Mixer

export function setXf(v: number) {
  useDj.setState({ xf: Math.max(0, Math.min(1, v)) });
  DECKS.forEach(applyVolumes);
}
export function setVol(id: DeckId, v: number) {
  patch(id, { vol: Math.max(0, Math.min(1, v)) });
  applyVolumes(id);
}
export function setEq(id: DeckId, key: keyof DeckState['eq'], v: number) {
  patch(id, { eq: { ...deck(id).eq, [key]: v } });
  applyVolumes(id);
}
export function setFx(id: DeckId, key: keyof DeckState['fx'], v: number) {
  patch(id, { fx: { ...deck(id).fx, [key]: v } });
  applyVolumes(id);
}
export function setDeckUi(id: DeckId, p: Partial<Pick<DeckState, 'fMode'>>) {
  patch(id, p);
}
export function setOption(p: Partial<Pick<DjState, 'quantize' | 'autoplay' | 'grid' | 'display' | 'zoom'>>) {
  useDj.setState(p);
}

// ---------------------------------------------------------------------------------------------
// Recording: the set's sound (and the screen for a TikTok video) through the SetRecorder module,
// plus the tracklist with timestamps. Without the module (Expo Go) only the tracklist is kept.

let setLog: DjSet['tracks'] = [];
let recBusy = false;
function logSet(id: DeckId, track: Track) {
  const start = useDj.getState().recStart;
  if (start) setLog.push({ title: track.title, deck: id, at: (Date.now() - start) / 1000 });
}
const recorderReady = () => {
  try {
    return !!SetRecorder?.isAvailable();
  } catch {
    return false;
  }
};

let freeStop: ReturnType<typeof setTimeout> | null = null;
function beginSet(withSound: boolean) {
  const now = Date.now();
  useDj.setState({ recStart: now, recSound: withSound });
  // Free: a set records up to 10 minutes, then it is saved by itself (Pro: any length).
  if (freeStop) clearTimeout(freeStop);
  freeStop = isPro()
    ? null
    : setTimeout(() => {
        freeStop = null;
        if (useDj.getState().recStart !== now) return;
        toggleRecord();
        toast(tr('В Free сет пишется до 10 минут: запись сохранена. В Pro длина любая'));
      }, FREE_SET_SECONDS * 1000);
  setLog = [];
  DECKS.forEach((id) => {
    const t = trackOf(id);
    if (t && deck(id).playing) setLog.push({ title: t.title, deck: id, at: 0 });
  });
}

async function startSetCapture(withVideo: boolean) {
  if (recBusy || !SetRecorder) return;
  recBusy = true;
  try {
    // iOS asks once «Разрешить запись экрана?»; the set starts when the user allows it.
    await SetRecorder.start(withVideo);
    beginSet(true);
    toast(withVideo ? tr('Запись пошла: звук и видео экрана') : tr('Запись сета пошла'));
  } catch (e) {
    toast((e as Error).message || tr('Не получилось начать запись'));
  } finally {
    recBusy = false;
  }
}

export function toggleRecord() {
  const start = useDj.getState().recStart;
  if (!start) {
    if (recBusy) return;
    if (!recorderReady()) {
      beginSet(false);
      toast(tr('Запись сета пошла: сохраняем треклист с таймкодами'));
      return;
    }
    Alert.alert(tr('Записать сет'), tr('Видео экрана с пультом подойдёт для TikTok и Reels. Файл видео заметно больше.'), [
      { text: tr('Только звук'), onPress: () => void startSetCapture(false) },
      { text: tr('Звук и видео'), onPress: () => void startSetCapture(true) },
      { text: tr('Отмена'), style: 'cancel' },
    ]);
    return;
  }
  const withSound = useDj.getState().recSound;
  const length = (Date.now() - start) / 1000;
  const tracks = setLog;
  const set: DjSet = { at: start, length, tracks };
  useDj.setState({ recStart: null, recSound: false });
  if (freeStop) clearTimeout(freeStop);
  freeStop = null;
  if (!withSound || !SetRecorder) {
    useDjMemory.setState((m) => ({ sets: [set, ...m.sets].slice(0, 50) }));
    toast(tr('Сет сохранён: {0} мин, треков: {length}', { 0: Math.round(length / 60), length: tracks.length }));
    return;
  }
  recBusy = true;
  toast(tr('Сохраняю запись…'));
  void SetRecorder.stop()
    .then((rec) => {
      const saved = saveSet(rec, start, tracks);
      useDjMemory.setState((m) => ({ sets: [{ ...set, trackId: saved?.trackId }, ...m.sets].slice(0, 50) }));
      if (!saved) {
        toast(tr('Звук не записался: сохранил только треклист'));
        return;
      }
      offerSet(saved, rec.duration || length);
    })
    .catch((e: Error) => toast(tr('Запись не сохранилась: {message}', { message: e.message })))
    .finally(() => {
      recBusy = false;
    });
}

// ---------------------------------------------------------------------------------------------
// Clock: loops, rolls, gate, brake, end of track, level for the glow.

let ticker: ReturnType<typeof setInterval> | null = null;
let lastPublish = 0;
function ensureTicker() {
  if (!ticker) ticker = setInterval(tick, 30);
}

function tick() {
  const now = Date.now();
  const publish = now - lastPublish > 140;
  if (publish) lastPublish = now;
  DECKS.forEach((id) => {
    const d = deck(id);
    const L = live[id];
    if (!d.trackId) return;
    if (L.scratch) {
      // The finger has the record: only the position moves.
      if (publish) setPos(id, livePos(id));
      return;
    }
    if (!d.playing) {
      djLevel[id].value = djLevel[id].value * 0.85;
      // Tracks saved without a length get it from the loaded file.
      const len = L.nd ? L.nd.duration : lead(id)?.duration;
      if (len && Math.abs(len - d.duration) > 0.5) patch(id, { duration: len });
      return;
    }
    // Keep the stems together: every 2 s pull any stem that drifted more than 40 ms back to the lead.
    if (!L.nd && now - L.lastSync > 2000 && now - L.lastSeek > 300) {
      L.lastSync = now;
      const ref = lead(id);
      if (ref?.isLoaded) {
        const at = ref.currentTime;
        all(id).forEach((p) => {
          if (p !== ref && p.isLoaded && Math.abs(p.currentTime - at) > 0.04) p.seekTo(at, 0, 0);
        });
      }
    }
    holdPhase(id, now);
    const t = trackOf(id);
    const pos = livePos(id);
    const b = beatSec(d, t);
    // Loop / roll: jump back from the end (seek 20 ms early to cover the seek delay).
    if (d.loop && !L.nd && now - L.lastSeek > 120) {
      const end = d.loop.start + d.loop.beats * b;
      if (pos >= end - 0.02) seekDeck(id, d.loop.start + Math.max(0, pos - end));
    }
    // Brake: slow to a stop.
    if (d.braking) {
      L.brake *= 1 - (0.02 + d.fx.brake * 0.07);
      if (L.brake < 0.08) {
        pauseDeck(id);
        L.brake = 1;
        applyRate(id);
        return;
      }
      applyRate(id);
    }
    // Gate: chop the volume on the beat grid.
    const depth = d.fxHeld === 2 ? 1 : d.fx.gate;
    if (depth > 0.02) {
      const div = b * GATE_DIVS[Math.min(2, Math.floor(d.fx.rhythm * 3))];
      const ph = ((((pos - offsetOf(t)) / div) % 1) + 1) % 1;
      const open = ph < 0.5;
      if (open !== L.gateOpen) {
        L.gateOpen = open;
        applyVolumes(id);
      }
    } else if (!L.gateOpen) {
      L.gateOpen = true;
      applyVolumes(id);
    }
    // Glow level from the stem peaks under the playhead.
    const pk = d.peaks;
    if (pk) {
      const i = Math.floor(pos / pk.hop);
      let lv = 0;
      STEM_ORDER.forEach((s) => {
        const arr = pk.stems[s];
        if (arr && arr[i] !== undefined) lv += (arr[i] / 100) * stemGain(d, s);
      });
      djLevel[id].value = Math.min(1, (lv / 2.2) * d.vol * xfGain(id, useDj.getState().xf));
    } else {
      const ph = ((((pos - offsetOf(t)) / b) % 1) + 1) % 1;
      djLevel[id].value = Math.max(0, 1 - ph * 3) * 0.7 * d.vol;
    }
    // End of track.
    const dur = (L.nd ? L.nd.duration : lead(id)?.duration) || d.duration;
    if (dur && dur !== d.duration) patch(id, { duration: dur });
    if (dur && pos >= dur - 0.25) {
      pauseDeck(id);
      seekDeck(id, 0);
      if (useDj.getState().autoplay) {
        const next = nextTrack(d.trackId);
        if (next) {
          loadTrack(id, next);
          void playDeck(id);
          toast(tr('Автоплей: {title} на деке {id}', { title: next.title, id }));
        }
      }
      return;
    }
    if (publish) {
      setPos(id, pos);
      publishClock(id, pos);
    }
  });
}

function nextTrack(id: string | null): Track | null {
  const list = useStore.getState().tracks.filter((t) => t.status === 'done');
  const i = list.findIndex((t) => t.id === id);
  return list[i + 1] ?? list[0] ?? null;
}

/** The console closed: stop both decks and free the players. */
export function closeDj() {
  DECKS.forEach((id) => {
    if (deck(id).playing) pauseDeck(id);
    release(id);
    loopKeys = { A: '', B: '' };
    if (live[id].jumpTimer) clearTimeout(live[id].jumpTimer);
    stopSweep(id);
  });
  if (ticker) clearInterval(ticker);
  ticker = null;
  samplers.forEach((p) => p.remove());
  samplers = [];
  if (useDj.getState().recStart) toggleRecord();
  useDj.setState({ decks: { A: freshDeck(), B: freshDeck() }, incoming: { A: null, B: null } });
  incomingWatch?.();
  incomingWatch = null;
}
