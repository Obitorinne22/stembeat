// Plays the 4 stems of one track together; volumes follow the mix (after mute/solo).
// In the StemBeat build the native engine (lib/engine.ts) plays them from one clock with live
// Темп / Тон / Эффекты / Пульт. In Expo Go there is no engine: one expo-audio player per stem,
// started and seeked together, and Тон (tempo kept) / Эффекты are rendered by the server.
// Without the server (demo) there are no stems: the user's original file plays instead, and its
// volume follows the loudest stem so «all off» is silence.
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { STEM_ORDER, type StemId } from '@/theme';
import { authHeadersSync, jobState, stemUrl } from './api';
import { localStemUri } from './localSplit/paths';
import { anchorBeat } from './beat';
import { audioContext, StemDeck, type Clip } from './engine';
import { markAudio, onLowMemory } from './crashlog';
import { createQueue, RESTART_AFTER, usePlayMode } from './playMode';
import { takeUpNext, useUpNext } from './upNext';
import { claimAudio, registerStop } from './focus';
import { sourceUri } from './files';
import { initPractice, resetBeats, resetLoop, stopPractice, syncPractice } from './practice';
import type { Mix } from './presets';
import { effectiveMix, stripsOf, toolsOf, useStore, type Track } from './store';
import { FFT_LONG, FFT_SHORT, spectrumBars } from './spectrum';
import { eqOf, eqTrim, type EqSettings } from './eq';
import { colorQuery, correctsPitch, playbackRate, type Tools } from './tools';
import { tr } from '@/lib/i18n';

type PlayerState = {
  trackId: string | null;
  playing: boolean;
  position: number; // seconds
  duration: number; // seconds
  /** Set when playback moved on to this track by itself, so an open track screen follows. */
  advancedTo: string | null;
  /** The server is rendering Тон/Эффекты for the stems; the old sound keeps playing meanwhile. */
  rendering: boolean;
  /** The last Тон/Эффекты render did not arrive in time; the dry sound kept playing. */
  fxFailed: boolean;
  /**
   * Why the stems are not playing: the server does not have this track any more ('gone') or does
   * not answer ('offline'). The original file plays instead, so the track screen says why the
   * faders do not split anything. 'stems': the server has them, but the phone could not download
   * or decode them (the original kept playing, so «Бит» still had the voice: user report 2026-12-21).
   */
  problem: 'gone' | 'offline' | 'stems' | null;
  /** 'native': the engine plays, every tool is live. 'expo': Expo Go players (server-side FX). */
  engine: 'native' | 'expo';
  /** The native engine has nothing to play yet (downloading / decoding); the record waits. */
  loading: boolean;
  /** The original plays while the stems are still loading: the faders do nothing yet. */
  stemsPending: boolean;
};

export const usePlayer = create<PlayerState>(() => ({
  trackId: null,
  playing: false,
  position: 0,
  duration: 0,
  advancedTo: null,
  rendering: false,
  fxFailed: false,
  problem: null,
  engine: audioContext() ? 'native' : 'expo',
  loading: false,
  stemsPending: false,
}));

let players: Partial<Record<StemId, AudioPlayer>> = {};
/** The Тон/Эффекты query the current stem players were made with. */
let loadedColor = '';
/** Demo: the original file, used when there are no stems. */
let original: AudioPlayer | null = null;
const all = () => [...Object.values(players), original].filter((p): p is AudioPlayer => !!p);
/** Native engine: the stems (or 'original') of the loaded track on one clock. */
let deck: StemDeck | null = null;
/** The deck plays the stems (true) or the original file (false). */
let deckStems = false;
/** Студия: takes scheduled on the deck's clock (kept across deck reloads). */
let clips: Clip[] = [];
const ORIGINAL = 'original';
let ticker: ReturnType<typeof setInterval> | null = null;
let demoClock: { startedAt: number; offset: number } | null = null;
let modeSet = false;
/** Master gain on top of the mix: the loop dips it around its seam. */
let gain = 1;
/** Студия: the beat's level under the vocals. */
let beatGain = 1;
/** Студия is open: at the end the track stops instead of moving on to the next one. */
let studioOpen = false;

export function setStudioOpen(on: boolean) {
  studioOpen = on;
}

export function setBeatGain(g: number) {
  beatGain = g;
  const t = currentTrack();
  if (t) applyMix(effectiveMix(t));
}

let recordingMode = false;

async function ensureMode() {
  if (modeSet) return;
  modeSet = true;
  await setAudioModeAsync({
    playsInSilentMode: true,
    shouldPlayInBackground: true,
    interruptionMode: 'doNotMix',
    allowsRecording: recordingMode,
    shouldRouteThroughEarpiece: false,
  });
}

/**
 * Студия: let the microphone record while the beat plays (iOS playAndRecord, sound stays on the
 * speaker / headphones), or go back to plain playback when the studio closes.
 */
export async function setRecordingMode(on: boolean) {
  recordingMode = on;
  modeSet = false;
  await ensureMode();
}

function release() {
  deck?.dispose();
  deck = null;
  markAudio('');
  // A new deck starts neutral: let applySound() set its effects again.
  lastSound = '';
  all().forEach((p) => p.remove());
  players = {};
  original = null;
}

/** Load a track's stems (no-op if it is already loaded). */
export function load(track: Track) {
  const s = usePlayer.getState();
  const wantsStems = !track.demo && !track.plain && (!!track.jobId || !!track.localStems) && track.status === 'done';
  // Already loaded, unless it was loaded before its stems were ready, or after they failed.
  const ready = audioContext()
    ? !!deck && deckStems === (wantsStems && !s.problem)
    : !wantsStems || Object.keys(players).length > 0;
  if (s.trackId === track.id && ready) return;
  pause();
  release();
  resetLoop();
  demoClock = null;
  const c = audioContext();
  if (c) {
    deck = new StemDeck(c);
    deck.setClips(clips);
    deckStems = wantsStems;
    markAudio(wantsStems ? tr('плеер: дорожки') : tr('плеер: оригинал'));
    if (wantsStems) {
      const urls: Record<string, string> = {};
      STEM_ORDER.forEach((id) => (urls[id] = localStemUri(track, id) ?? stemUrl(track.jobId!, id)));
      startDeck(deck, urls, track, sourceUri(track), true);
      if (track.jobId) void checkStems(track);
    } else {
      const uri = sourceUri(track);
      if (uri) startDeck(deck, { [ORIGINAL]: uri }, track);
    }
  } else if (wantsStems) {
    loadedColor = colorQuery(toolsOf(track));
    STEM_ORDER.forEach((id) => {
      const local = localStemUri(track, id);
      players[id] = local
        ? createAudioPlayer(local, { updateInterval: 250 })
        : createAudioPlayer({ uri: stemUrl(track.jobId!, id, loadedColor), headers: authHeadersSync() }, { updateInterval: 250 });
    });
    if (track.jobId) void checkStems(track);
  } else {
    const uri = sourceUri(track);
    if (uri) original = createAudioPlayer(uri, { updateInterval: 250 });
  }
  usePlayer.setState({
    trackId: track.id,
    playing: false,
    position: 0,
    duration: track.duration ?? 0,
    advancedTo: null,
    rendering: false,
    fxFailed: false,
    problem: null,
  });
  useStore.getState().setNowPlaying(track.id);
  queue.visit(track.id);
  applyMix(effectiveMix(track));
  applyTempo(toolsOf(track));
  applySound(track);
  lastMix = '';
  lastTempo = '';
  lastSound = '';
}

/**
 * Native engine: decode in the background; play() started meanwhile begins once it is ready.
 * `preview`: the original file, which sounds within a second while the stems still load.
 */
function startDeck(d: StemDeck, urls: Record<string, string>, track: Track, preview?: string | null, stems = false) {
  usePlayer.setState({ loading: true, stemsPending: !!preview });
  d.onEnded = () => finished();
  d.onPlayable = () => {
    if (deck === d) usePlayer.setState({ loading: false });
  };
  d.load(urls, preview).then(
    () => {
      if (deck !== d) return;
      usePlayer.setState({ loading: false, stemsPending: false, duration: d.duration || usePlayer.getState().duration });
      if (track.duration == null || Math.abs(track.duration - d.duration) > 1)
        useStore.getState().updateTrack(track.id, { duration: d.duration });
    },
    () => {
      if (deck !== d) return;
      // The original (preview) keeps playing; say so instead of faders that silently do nothing.
      if (stems) {
        deckStems = false;
        markAudio(tr('плеер: оригинал (дорожки не скачались)'));
      }
      usePlayer.setState({ loading: false, stemsPending: false, ...(stems && !usePlayer.getState().problem ? { problem: 'stems' as const } : {}) });
    },
  );
}

/** «Скачать снова»: load the stems of the open track again after they failed. */
export function retryStems(track: Track) {
  usePlayer.setState({ problem: null });
  deckStems = false;
  load(track);
}

/**
 * The stem players load silently, so ask the server whether it still has the track. If not, play
 * the original file instead and say so: silence with dead faders looked like a broken app.
 */
async function checkStems(track: Track) {
  const state = await jobState(track.jobId!);
  if (state === 'ok' || usePlayer.getState().trackId !== track.id) return;
  const wasPlaying = usePlayer.getState().playing;
  const at = usePlayer.getState().position;
  pause();
  release();
  const uri = sourceUri(track);
  const c = audioContext();
  if (c) {
    deck = new StemDeck(c);
    deck.setClips(clips);
    deckStems = false;
    if (uri) startDeck(deck, { [ORIGINAL]: uri }, track);
    deck.seek(at);
  } else if (uri) original = createAudioPlayer(uri, { updateInterval: 250 });
  usePlayer.setState({ problem: state, position: at });
  const t = currentTrack() ?? track;
  applyMix(effectiveMix(t));
  applyTempo(toolsOf(t));
  applySound(t);
  if (wasPlaying) void play();
}

/**
 * Playback rate from «Темп» (pitch kept when «Сохранять тональность» is on), times «Тон» when it
 * may change the tempo too: then the phone simply plays faster or slower, like a turntable.
 */
export function applyTempo(tools: Tools) {
  const rate = playbackRate(tools);
  const keep = correctsPitch(tools);
  if (deck) {
    deck.setRate(rate);
    // The engine always time-stretches, so the pitch is set on its own: like vinyl (everything
    // moves with the speed), or Тон on top of the kept key.
    const vinyl = !!tools.key && !tools.keepTempo;
    deck.setPitch(vinyl ? 12 * Math.log2(rate) : tools.key + (tools.keepKey ? 0 : 12 * Math.log2(tools.tempo)));
    return;
  }
  all().forEach((p) => {
    p.shouldCorrectPitch = keep;
    p.setPlaybackRate(rate, 'high');
  });
}

let colorTimer: ReturnType<typeof setTimeout> | null = null;
let colorSeq = 0;

/**
 * Тон (tempo kept) and Эффекты are rendered by the server per stem. When they change, load the new
 * stems next to the old ones, and swap at the live position once all four are ready, so the music
 * does not stop while the server works.
 */
function recolor(track: Track) {
  if (deck) return;
  const color = colorQuery(toolsOf(track));
  if (color === loadedColor || track.demo || !track.jobId || !Object.keys(players).length) return;
  if (colorTimer) clearTimeout(colorTimer);
  colorTimer = setTimeout(() => {
    const seq = ++colorSeq;
    loadedColor = color;
    usePlayer.setState({ rendering: true, fxFailed: false });
    const next: Partial<Record<StemId, AudioPlayer>> = {};
    STEM_ORDER.forEach((id) => {
      next[id] = createAudioPlayer({ uri: stemUrl(track.jobId!, id, color), headers: authHeadersSync() }, { updateInterval: 250 });
    });
    const started = Date.now();
    const wait = setInterval(() => {
      const fresh = Object.values(next) as AudioPlayer[];
      const ready = fresh.every((p) => p.isLoaded);
      const stale = seq !== colorSeq || usePlayer.getState().trackId !== track.id;
      if (stale || (!ready && Date.now() - started < 60000)) {
        if (stale) {
          clearInterval(wait);
          fresh.forEach((p) => p.remove());
        }
        return;
      }
      clearInterval(wait);
      if (!ready) {
        // The server did not answer in time: keep the old sound.
        fresh.forEach((p) => p.remove());
        loadedColor = '';
        usePlayer.setState({ rendering: false, fxFailed: true });
        return;
      }
      const wasPlaying = usePlayer.getState().playing;
      const at = livePosition();
      const old = all();
      players = next;
      const t = currentTrack() ?? track;
      applyMix(effectiveMix(t));
      applyTempo(toolsOf(t));
      fresh.forEach((p) => p.seekTo(at));
      if (wasPlaying) fresh.forEach((p) => p.play());
      old.forEach((p) => {
        p.pause();
        p.remove();
      });
      usePlayer.setState({ rendering: false });
      if (wasPlaying) practice(at);
    }, 150);
  }, 500);
}

export function applyMix(mix: Mix) {
  if (deck) {
    STEM_ORDER.forEach((id) => deck!.setGain(id, mix[id] * beatGain));
    deck.setGain(ORIGINAL, Math.max(...STEM_ORDER.map((id) => mix[id])) * beatGain);
    deck.setMaster(gain);
    return;
  }
  STEM_ORDER.forEach((id) => {
    const p = players[id];
    if (p) p.volume = mix[id] * gain * beatGain;
  });
  if (original) original.volume = Math.max(...STEM_ORDER.map((id) => mix[id])) * gain * beatGain;
}

let lastSound = '';

/** Native engine: Эффекты (filter, echo, reverb) and the Пульт strips (EQ, pan), live. */
function applySound(track: Track) {
  if (!deck) return;
  const tools = toolsOf(track);
  const strips = stripsOf(track);
  const eq = eqOf(tools.eq);
  const key = JSON.stringify([tools.fx, tools.normalize, strips, track.bpm, eq, eqBypass]);
  if (key === lastSound) return;
  lastSound = key;
  // Echo on a dotted eighth of the beat, so it lands in time.
  const beat = track.bpm ? 60 / track.bpm : 0.5;
  deck.setFx({
    filter: tools.fx.filter,
    echo: tools.fx.echo,
    reverb: tools.fx.reverb,
    echoTime: beat * 0.75,
    limit: tools.fx.limit,
    normalize: tools.normalize,
  });
  STEM_ORDER.forEach((id) => deck!.setStrip(id, strips[id]));
  deck.setGraphicEq(eq.gains, eq.on && !eqBypass, eqTrim(eq));
}

/** «Сравнить» on the EQ screen: hold to hear the track without the EQ. */
let eqBypass = false;

/**
 * EQ bands while a finger drags them: straight to the engine, the store gets the value on release.
 * Returns false when there is no live engine (Expo Go): the EQ is then heard in the export only.
 */
export function liveEq(trackId: string, eq: EqSettings, bypass = false): boolean {
  eqBypass = bypass;
  if (!deck || usePlayer.getState().trackId !== trackId) return !!deck;
  deck.setGraphicEq(eq.gains, eq.on && !bypass, eqTrim(eq));
  lastSound = '';
  return true;
}

const specLong = new Float32Array(FFT_LONG / 2);
const specShort = new Float32Array(FFT_SHORT / 2);

/** Heights of the live spectrum's bars, 0..1, or null when there is no live engine or nothing plays. */
export function readSpectrum(): number[] | null {
  if (!deck || !deck.loaded || !usePlayer.getState().playing) return null;
  try {
    deck.readSpectrum(specLong, specShort);
  } catch {
    return null;
  }
  return spectrumBars(specLong, specShort, audioContext()?.sampleRate ?? 48000);
}

export type StemReport = { id: StemId; loaded: boolean; duration: number; volume: number; playing: boolean };

/** What the players are really doing, for the «Проверка» screen. */
export function playerReport(): { stems: StemReport[]; original: boolean; color: string } {
  if (deck) {
    const d = deck;
    const mix = currentTrack() ? effectiveMix(currentTrack()!) : null;
    const hasStems = (!!currentTrack()?.jobId || !!currentTrack()?.localStems) && !usePlayer.getState().problem;
    return {
      stems: hasStems
        ? STEM_ORDER.map((id) => ({ id, loaded: d.loaded, duration: d.duration, volume: mix?.[id] ?? 0, playing: d.isPlaying }))
        : [],
      original: !hasStems,
      color: d.failed ? `engine error: ${d.failed}` : 'native engine (live)',
    };
  }
  return {
    stems: STEM_ORDER.filter((id) => players[id]).map((id) => {
      const p = players[id]!;
      return { id, loaded: p.isLoaded, duration: p.duration || 0, volume: p.volume, playing: p.playing };
    }),
    original: !!original,
    color: loadedColor,
  };
}

/**
 * A fader is being dragged: set that stem's volume on the players right away. The store catches up
 * a few times a second and on release, so the sound follows the finger without re-rendering lists.
 */
export function liveVolume(trackId: string, stemId: StemId, value: number) {
  if (usePlayer.getState().trackId !== trackId) return;
  const t = currentTrack();
  if (t) applyMix(effectiveMix({ ...t, mix: { ...t.mix, [stemId]: value } }));
}

function currentTrack() {
  const id = usePlayer.getState().trackId;
  return id ? (useStore.getState().tracks.find((x) => x.id === id) ?? null) : null;
}

/** Where playback is right now (the stored position can be up to 250 ms old). */
export function livePosition() {
  const s = usePlayer.getState();
  if (deck) return deck.position;
  const lead = players.drums ?? all()[0];
  if (lead) return lead.currentTime;
  if (demoClock) {
    const t = currentTrack();
    return demoClock.offset + ((Date.now() - demoClock.startedAt) / 1000) * (t ? playbackRate(toolsOf(t)) : 1);
  }
  return s.position;
}

/** Re-plan the metronome clicks and the loop jump from the live position. */
function practice(pos = livePosition()) {
  const t = currentTrack();
  const s = usePlayer.getState();
  if (!t) return;
  const tools = toolsOf(t);
  syncPractice(pos, playbackRate(tools), s.playing, tools, {
    bpm: t.bpm,
    offset: t.beatOffset ?? 0,
    duration: s.duration || t.duration || 0,
  });
}

initPractice({
  jump: (t) => seek(t),
  setGain: (g) => {
    gain = g;
    const t = currentTrack();
    if (t) applyMix(effectiveMix(t));
  },
});

export async function play() {
  claimAudio('studio');
  // Only chosen so far (the home carousel, or the app was just opened): load it now.
  if (!usePlayer.getState().trackId) {
    const chosen = trackById(useStore.getState().nowPlayingId);
    if (chosen && playable(chosen)) load(chosen);
  }
  await ensureMode();
  const s = usePlayer.getState();
  if (!s.trackId) return;
  useStore.getState().markHeard(s.trackId);
  prepareDeck();
  const list = all();
  if (deck) {
    deck.play(s.position);
  } else if (list.length) {
    list.forEach((p) => p.seekTo(s.position));
    list.forEach((p) => p.play());
  } else {
    // Demo track without audio: keep a clock so the waveform and timer still move.
    demoClock = { startedAt: Date.now(), offset: s.position };
  }
  usePlayer.setState({ playing: true });
  startTicker();
  practice(s.position);
}

/**
 * The DJ console (or low memory) freed the engine's memory: decode the loaded track again, from
 * where it was. Does nothing when the deck is there.
 */
export function prepareDeck() {
  const s = usePlayer.getState();
  if (!s.trackId || !audioContext() || deck) return;
  const t = currentTrack();
  if (!t) return;
  const at = s.position;
  usePlayer.setState({ trackId: null });
  load(t);
  usePlayer.setState({ position: at });
}

export function pause() {
  deck?.pause();
  all().forEach((p) => p.pause());
  demoClock = null;
  usePlayer.setState({ playing: false });
  stopTicker();
  stopPractice();
}

registerStop('studio', () => pause());

/**
 * The DJ console needs the memory for its own decks: pause and drop the decoded stems, keep the
 * track in the mini-player. play() decodes them again.
 */
export function releaseForDj() {
  if (!deck) return;
  pause();
  deck.dispose();
  deck = null;
  markAudio('');
}

// iOS is short of memory: a paused track gives back its decoded stems (play() decodes them again).
onLowMemory(() => {
  if (!usePlayer.getState().playing) releaseForDj();
});

/**
 * Resolves once the loaded track can play its stems (or after `timeoutMs`). The studio waits for it
 * before the microphone starts: decoding four stems while recording starved the recorder and the
 * take had clicks in it (user report, 2026-11-28).
 */
export function whenLoaded(timeoutMs = 20000): Promise<void> {
  const ready = () => {
    const s = usePlayer.getState();
    return !s.loading && !s.stemsPending;
  };
  if (ready()) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(done, timeoutMs);
    const unsub = usePlayer.subscribe(() => {
      if (ready()) done();
    });
    function done() {
      clearTimeout(t);
      unsub();
      resolve();
    }
  });
}

/** Студия (native engine): takes that play on the beat's clock, with their live effects. */
export function setClips(list: Clip[]) {
  clips = list;
  deck?.setClips(list);
}

export function setClipVolume(id: string, volume: number) {
  clips = clips.map((k) => (k.id === id ? { ...k, volume } : k));
  deck?.setClipVolume(id, volume);
}

/** Native engine: the scheduled output latency, for placing a recording on the beat. */
export function outputLatency() {
  const c = audioContext();
  if (!c) return 0;
  const v = (c as unknown as { outputLatency?: number; baseLatency?: number });
  return (v.outputLatency ?? 0) + (v.baseLatency ?? 0);
}

/** The mini-player's cross: stop, let the audio go and hide the pill. The track stays in the library. */
export function closePlayer() {
  pause();
  release();
  resetLoop();
  usePlayer.setState({ trackId: null, playing: false, position: 0, duration: 0, advancedTo: null, rendering: false, fxFailed: false, problem: null, loading: false, stemsPending: false });
  useStore.getState().setNowPlaying(null);
}

/**
 * Put a track into the mini-player without sound (the home carousel stopped on it): what played
 * before stops, and Play starts this one. It is loaded only then, so flipping through covers does
 * not download and decode every track on the way.
 */
export function choose(track: Track) {
  claimAudio('studio');
  if (usePlayer.getState().trackId === track.id) return;
  closePlayer();
  useStore.getState().setNowPlaying(track.id);
}

export function toggle() {
  if (usePlayer.getState().playing) pause();
  else void play();
}

export function seek(seconds: number) {
  const { duration, playing, position: was } = usePlayer.getState();
  const t = Math.max(0, Math.min(seconds, duration || seconds));
  if (t < was) resetBeats();
  deck?.seek(t);
  all().forEach((p) => p.seekTo(t));
  if (demoClock) demoClock = { startedAt: Date.now(), offset: t };
  usePlayer.setState({ position: t });
  anchorBeat(t);
  if (!playing) stopTicker();
  else practice(t);
}

function startTicker() {
  stopTicker();
  ticker = setInterval(() => {
    const s = usePlayer.getState();
    const lead = players.drums ?? all()[0];
    let position = s.position;
    let duration = s.duration;
    if (deck) {
      position = deck.position;
      duration = deck.duration || duration;
    } else if (lead) {
      position = lead.currentTime;
      duration = lead.duration || duration;
      // Demo tracks get their real length from the file.
      if (original && lead.duration && s.trackId) {
        const t = useStore.getState().tracks.find((x) => x.id === s.trackId);
        if (t && Math.abs((t.duration ?? 0) - lead.duration) > 1)
          useStore.getState().updateTrack(t.id, { duration: lead.duration });
      }
    } else if (demoClock) {
      const t = useStore.getState().tracks.find((x) => x.id === s.trackId);
      const rate = t ? playbackRate(toolsOf(t)) : 1;
      position = demoClock.offset + ((Date.now() - demoClock.startedAt) / 1000) * rate;
    }
    checkSleep();
    if (duration && position >= duration - 0.25) {
      finished();
      return;
    }
    usePlayer.setState({ position, duration });
    const cur = useStore.getState().tracks.find((x) => x.id === s.trackId);
    const curTools = cur ? toolsOf(cur) : null;
    anchorBeat(position, curTools ? playbackRate(curTools) : 1);
    if (curTools && (curTools.loop || curTools.metro)) practice(position);
  }, 250);
}

/** The order the studio player walks: the ready tracks as the library lists them. */
const queue = createQueue();
/**
 * Can be played now: split, or a plain track whose split is still running (it plays its own file
 * meanwhile; before, it dropped out of the queue and the player skipped past it).
 */
const playable = (t: Track) => t.status === 'done' || (!!t.plain && (t.status === 'queued' || t.status === 'running'));
const readyIds = () => useStore.getState().tracks.filter(playable).map((t) => t.id);
/** The loaded track, or the one the mini-player shows after a restart (not loaded yet). */
const currentId = () => usePlayer.getState().trackId ?? useStore.getState().nowPlayingId;
const trackById = (id: string | null) => (id ? (useStore.getState().tracks.find((t) => t.id === id) ?? null) : null);

/**
 * Finished: go on to the next ready track in the list, like a queue (user asked, 2026-11-09),
 * following Повтор / Вразброс (2026-12-24).
 */
function finished() {
  const s = usePlayer.getState();
  if (!s.trackId) return;
  // Таймер сна «До конца трека»: stop here, rewound, like Spotify.
  if (useUpNext.getState().sleep?.kind === 'end') {
    setSleepTimer(null);
    seek(0);
    pause();
    return;
  }
  const lined = studioOpen || usePlayMode.getState().repeat === 'one' ? null : takeUpNext(isReady);
  const nextId = studioOpen ? null : (lined ?? queue.next(readyIds(), s.trackId, true));
  seek(0);
  pause();
  if (nextId === s.trackId) {
    // Повтор трека: the same track again from the top.
    void play();
    return;
  }
  const next = trackById(nextId);
  if (next) switchTo(next);
}

function switchTo(next: Track) {
  load(next);
  usePlayer.setState({ advancedTo: next.id });
  void play();
}

/** Next track (swipe, Next on the lock screen or the headphones). */
export function skipNext() {
  const cur = currentId();
  const next = trackById(takeUpNext(isReady) ?? queue.next(readyIds(), cur, false));
  if (!next || next.id === cur) return seek(0);
  pause();
  switchTo(next);
}

const isReady = (id: string) => readyIds().includes(id);

/** Play another track from the list now (a row in «Очередь»). */
export function playTrack(id: string) {
  const t = trackById(id);
  if (!t || !playable(t)) return;
  pause();
  switchTo(t);
}

/**
 * What plays next, for the «Очередь» sheet: the tracks lined up by hand, then the rest of
 * Медиатека after the current one (with Вразброс the order is decided as it goes, so the list is
 * just what is left).
 */
export function upcoming(): { lined: string[]; next: string[]; shuffled: boolean } {
  const ids = readyIds();
  const cur = currentId();
  const lined = useUpNext.getState().items.filter((id) => ids.includes(id));
  const shuffled = usePlayMode.getState().shuffle;
  const i = cur ? ids.indexOf(cur) : -1;
  const rest = shuffled ? ids.filter((id) => id !== cur) : [...ids.slice(i + 1), ...(usePlayMode.getState().repeat === 'all' ? ids.slice(0, Math.max(0, i)) : [])];
  return { lined, next: rest, shuffled };
}

let sleepTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Timers can run late while the phone sleeps: the player's own tick (and coming back to the app)
 * checks the deadline too, so the music stops on time even if the timeout fires late.
 */
function checkSleep() {
  const sl = useUpNext.getState().sleep;
  if (sl?.kind === 'minutes' && Date.now() >= sl.at) {
    setSleepTimer(null);
    pause();
  }
}
AppState.addEventListener('change', (s) => {
  if (s === 'active') checkSleep();
});

/** Таймер сна: pause after `minutes`, at the end of this track ('end'), or turn it off (null). */
export function setSleepTimer(choice: number | 'end' | null) {
  if (sleepTimer) clearTimeout(sleepTimer);
  sleepTimer = null;
  if (choice === null) return useUpNext.setState({ sleep: null });
  if (choice === 'end') return useUpNext.setState({ sleep: { kind: 'end' } });
  const at = Date.now() + choice * 60_000;
  useUpNext.setState({ sleep: { kind: 'minutes', at, minutes: choice } });
  sleepTimer = setTimeout(() => {
    sleepTimer = null;
    useUpNext.setState({ sleep: null });
    pause();
  }, choice * 60_000);
}

/** Previous track, or the start of this one after the first seconds (like every music app). */
export function skipPrev() {
  const cur = currentId();
  if (usePlayer.getState().trackId && livePosition() > RESTART_AFTER) return seek(0);
  const prev = trackById(queue.prev(readyIds(), cur));
  if (!prev || prev.id === cur) return seek(0);
  pause();
  switchTo(prev);
}

function stopTicker() {
  if (ticker) clearInterval(ticker);
  ticker = null;
}

// Keep volumes, tempo, loop and metronome in sync with the store while a track is loaded.
let lastTools = '';
let lastMix = '';
let lastTempo = '';
useStore.subscribe((state) => {
  const id = usePlayer.getState().trackId;
  const t = id ? state.tracks.find((x) => x.id === id) : null;
  if (!t) return;
  // Only touch the native players when something they use changed: the store changes on every
  // slider frame, and re-setting the rate on all four players each time made the app stutter.
  const mix = effectiveMix(t);
  const mixKey = STEM_ORDER.map((s) => mix[s].toFixed(3)).join('|');
  if (mixKey !== lastMix) {
    lastMix = mixKey;
    applyMix(mix);
  }
  const tools = toolsOf(t);
  const tempoKey = `${playbackRate(tools)}|${correctsPitch(tools)}`;
  if (tempoKey !== lastTempo) {
    lastTempo = tempoKey;
    applyTempo(tools);
  }
  recolor(t);
  applySound(t);
  const key = `${playbackRate(tools)}|${tools.loop}|${tools.smoothLoop}|${tools.metro}|${tools.accent}`;
  if (key !== lastTools) {
    lastTools = key;
    if (!tools.loop) resetLoop();
    if (usePlayer.getState().playing) practice();
  }
});

export function formatTime(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
