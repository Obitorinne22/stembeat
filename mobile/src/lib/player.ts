// Plays the 4 stems of one track together. One player per stem, started and seeked together;
// volumes follow the mix (after mute/solo). Good enough for the MVP; sample-accurate sync and
// tempo/pitch need a native engine later (react-native-audio-api), see README «Дальше».
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { create } from 'zustand';

import { STEM_ORDER, type StemId } from '@/theme';
import { stemUrl } from './api';
import type { Mix } from './presets';
import { effectiveMix, toolsOf, useStore, type Track } from './store';

type PlayerState = {
  trackId: string | null;
  playing: boolean;
  position: number; // seconds
  duration: number; // seconds
};

export const usePlayer = create<PlayerState>(() => ({ trackId: null, playing: false, position: 0, duration: 0 }));

let players: Partial<Record<StemId, AudioPlayer>> = {};
let ticker: ReturnType<typeof setInterval> | null = null;
let demoClock: { startedAt: number; offset: number } | null = null;
let modeSet = false;

async function ensureMode() {
  if (modeSet) return;
  modeSet = true;
  await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' });
}

function release() {
  Object.values(players).forEach((p) => p?.remove());
  players = {};
}

/** Load a track's stems (no-op if it is already loaded). */
export function load(track: Track) {
  const s = usePlayer.getState();
  if (s.trackId === track.id) return;
  pause();
  release();
  demoClock = null;
  if (!track.demo && track.jobId && track.status === 'done') {
    STEM_ORDER.forEach((id) => {
      players[id] = createAudioPlayer(stemUrl(track.jobId!, id), { updateInterval: 250 });
    });
  }
  usePlayer.setState({ trackId: track.id, playing: false, position: 0, duration: track.duration ?? 0 });
  useStore.getState().setNowPlaying(track.id);
  applyMix(effectiveMix(track));
  const tools = toolsOf(track);
  applyTempo(tools.tempo, tools.keepKey);
}

/** Playback rate from the «Темп» tool; pitch stays when «Сохранять тональность» is on. */
export function applyTempo(rate: number, keepKey: boolean) {
  STEM_ORDER.forEach((id) => {
    const p = players[id];
    if (!p) return;
    p.shouldCorrectPitch = keepKey;
    p.setPlaybackRate(rate, 'high');
  });
}

export function applyMix(mix: Mix) {
  STEM_ORDER.forEach((id) => {
    const p = players[id];
    if (p) p.volume = mix[id];
  });
}

export async function play() {
  await ensureMode();
  const s = usePlayer.getState();
  if (!s.trackId) return;
  const list = Object.values(players);
  if (list.length) {
    list.forEach((p) => p?.seekTo(s.position));
    list.forEach((p) => p?.play());
  } else {
    // Demo track without audio: keep a clock so the waveform and timer still move.
    demoClock = { startedAt: Date.now(), offset: s.position };
  }
  usePlayer.setState({ playing: true });
  startTicker();
}

export function pause() {
  Object.values(players).forEach((p) => p?.pause());
  demoClock = null;
  usePlayer.setState({ playing: false });
  stopTicker();
}

export function toggle() {
  if (usePlayer.getState().playing) pause();
  else void play();
}

export function seek(seconds: number) {
  const { duration, playing } = usePlayer.getState();
  const t = Math.max(0, Math.min(seconds, duration || seconds));
  Object.values(players).forEach((p) => p?.seekTo(t));
  if (demoClock) demoClock = { startedAt: Date.now(), offset: t };
  usePlayer.setState({ position: t });
  if (!playing) stopTicker();
}

function startTicker() {
  stopTicker();
  ticker = setInterval(() => {
    const s = usePlayer.getState();
    const lead = players.drums ?? Object.values(players)[0];
    let position = s.position;
    let duration = s.duration;
    if (lead) {
      position = lead.currentTime;
      duration = lead.duration || duration;
    } else if (demoClock) {
      const t = useStore.getState().tracks.find((x) => x.id === s.trackId);
      const rate = t ? toolsOf(t).tempo : 1;
      position = demoClock.offset + ((Date.now() - demoClock.startedAt) / 1000) * rate;
    }
    if (duration && position >= duration) {
      position = 0;
      seek(0);
      pause();
    }
    usePlayer.setState({ position, duration });
  }, 250);
}

function stopTicker() {
  if (ticker) clearInterval(ticker);
  ticker = null;
}

// Keep volumes in sync with the store while a track is loaded.
useStore.subscribe((state) => {
  const id = usePlayer.getState().trackId;
  const t = id ? state.tracks.find((x) => x.id === id) : null;
  if (!t) return;
  applyMix(effectiveMix(t));
  const tools = toolsOf(t);
  applyTempo(tools.tempo, tools.keepKey);
});

export function formatTime(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
