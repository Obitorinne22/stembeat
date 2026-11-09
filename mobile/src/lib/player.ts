// Plays the 4 stems of one track together. One player per stem, started and seeked together;
// volumes follow the mix (after mute/solo). Good enough for the MVP; sample-accurate sync and
// tempo/pitch need a native engine later (react-native-audio-api), see README «Дальше».
// Without the server (demo) there are no stems: the user's original file plays instead, and its
// volume follows the loudest stem so «all off» is silence.
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { create } from 'zustand';

import { STEM_ORDER, type StemId } from '@/theme';
import { stemUrl } from './api';
import { anchorBeat } from './beat';
import { claimAudio, registerStop } from './focus';
import { sourceUri } from './files';
import type { Mix } from './presets';
import { effectiveMix, toolsOf, useStore, type Track } from './store';

type PlayerState = {
  trackId: string | null;
  playing: boolean;
  position: number; // seconds
  duration: number; // seconds
  /** Set when playback moved on to this track by itself, so an open track screen follows. */
  advancedTo: string | null;
};

export const usePlayer = create<PlayerState>(() => ({
  trackId: null,
  playing: false,
  position: 0,
  duration: 0,
  advancedTo: null,
}));

let players: Partial<Record<StemId, AudioPlayer>> = {};
/** Demo: the original file, used when there are no stems. */
let original: AudioPlayer | null = null;
const all = () => [...Object.values(players), original].filter((p): p is AudioPlayer => !!p);
let ticker: ReturnType<typeof setInterval> | null = null;
let demoClock: { startedAt: number; offset: number } | null = null;
let modeSet = false;

async function ensureMode() {
  if (modeSet) return;
  modeSet = true;
  await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' });
}

function release() {
  all().forEach((p) => p.remove());
  players = {};
  original = null;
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
  } else {
    const uri = sourceUri(track);
    if (uri) original = createAudioPlayer(uri, { updateInterval: 250 });
  }
  usePlayer.setState({ trackId: track.id, playing: false, position: 0, duration: track.duration ?? 0, advancedTo: null });
  useStore.getState().setNowPlaying(track.id);
  applyMix(effectiveMix(track));
  const tools = toolsOf(track);
  applyTempo(tools.tempo, tools.keepKey);
}

/** Playback rate from the «Темп» tool; pitch stays when «Сохранять тональность» is on. */
export function applyTempo(rate: number, keepKey: boolean) {
  all().forEach((p) => {
    p.shouldCorrectPitch = keepKey;
    p.setPlaybackRate(rate, 'high');
  });
}

export function applyMix(mix: Mix) {
  STEM_ORDER.forEach((id) => {
    const p = players[id];
    if (p) p.volume = mix[id];
  });
  if (original) original.volume = Math.max(...STEM_ORDER.map((id) => mix[id]));
}

export async function play() {
  claimAudio('studio');
  await ensureMode();
  const s = usePlayer.getState();
  if (!s.trackId) return;
  const list = all();
  if (list.length) {
    list.forEach((p) => p.seekTo(s.position));
    list.forEach((p) => p.play());
  } else {
    // Demo track without audio: keep a clock so the waveform and timer still move.
    demoClock = { startedAt: Date.now(), offset: s.position };
  }
  usePlayer.setState({ playing: true });
  startTicker();
}

export function pause() {
  all().forEach((p) => p.pause());
  demoClock = null;
  usePlayer.setState({ playing: false });
  stopTicker();
}

registerStop('studio', () => pause());

export function toggle() {
  if (usePlayer.getState().playing) pause();
  else void play();
}

export function seek(seconds: number) {
  const { duration, playing } = usePlayer.getState();
  const t = Math.max(0, Math.min(seconds, duration || seconds));
  all().forEach((p) => p.seekTo(t));
  if (demoClock) demoClock = { startedAt: Date.now(), offset: t };
  usePlayer.setState({ position: t });
  anchorBeat(t);
  if (!playing) stopTicker();
}

function startTicker() {
  stopTicker();
  ticker = setInterval(() => {
    const s = usePlayer.getState();
    const lead = players.drums ?? all()[0];
    let position = s.position;
    let duration = s.duration;
    if (lead) {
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
      const rate = t ? toolsOf(t).tempo : 1;
      position = demoClock.offset + ((Date.now() - demoClock.startedAt) / 1000) * rate;
    }
    if (duration && position >= duration - 0.25) {
      // Finished: go on to the next ready track in the list, like a queue (user asked, 2026-11-09).
      const next = nextTrack(s.trackId);
      seek(0);
      pause();
      if (next) {
        load(next);
        usePlayer.setState({ advancedTo: next.id });
        void play();
      }
      return;
    }
    usePlayer.setState({ position, duration });
    const cur = useStore.getState().tracks.find((x) => x.id === s.trackId);
    anchorBeat(position, cur ? toolsOf(cur).tempo : 1);
  }, 250);
}

/** The next ready track after this one in the library order (wraps to none at the end). */
function nextTrack(id: string | null): Track | null {
  const list = useStore.getState().tracks.filter((t) => t.status === 'done');
  const i = list.findIndex((t) => t.id === id);
  return i >= 0 && i + 1 < list.length ? list[i + 1] : null;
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
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
