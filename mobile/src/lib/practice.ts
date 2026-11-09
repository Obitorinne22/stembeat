// Луп and Метроном on top of the stem players (they worked only as saved settings before).
// The player reports its media position a few times a second (sync); from that we schedule the
// next click and the loop's jump back with timers, so both land on the track's beat grid
// (bpm + first beat from the server). Tempo is respected: one beat is 60/bpm seconds of the
// track, which takes 60/bpm/rate seconds of real time.
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';

import type { Tools } from './tools';

type Hooks = {
  /** Jump all players to this media time (keeps playing). */
  jump: (t: number) => void;
  /** Master gain 0..1 on top of the mix, for the loop's soft seam. */
  setGain: (g: number) => void;
};

type Grid = { bpm: number | null; offset: number; duration: number };

const BEATS_PER_BAR = 4;
const LOOP_BARS = [0, 4, 8, 16] as const;

let hooks: Hooks | null = null;
let hi: AudioPlayer | null = null;
let lo: AudioPlayer | null = null;

let metroTimer: ReturnType<typeof setTimeout> | null = null;
let loopTimers: ReturnType<typeof setTimeout>[] = [];
let lastBeat = -1;
/** Media time where the current loop starts; null when off or not anchored yet. */
let loopStart: number | null = null;
let loopKey = '';
/** Loop length in media seconds (0 when off). */
let currentLen = 0;

export function initPractice(h: Hooks) {
  hooks = h;
}

function clicks() {
  if (!hi) hi = createAudioPlayer(require('../../assets/sounds/click-accent.wav'));
  if (!lo) lo = createAudioPlayer(require('../../assets/sounds/click.wav'));
  return { hi, lo };
}

function tick(accent: boolean) {
  const { hi: a, lo: b } = clicks();
  const p = accent ? a : b;
  p.seekTo(0);
  p.play();
}

function clearMetro() {
  if (metroTimer) clearTimeout(metroTimer);
  metroTimer = null;
}

function clearLoop() {
  loopTimers.forEach(clearTimeout);
  loopTimers = [];
}

/** Stop everything (pause, track change). The loop keeps its place for when play resumes. */
export function stopPractice() {
  clearMetro();
  clearLoop();
  hooks?.setGain(1);
}

/** Forget the loop's place (new track, loop switched off). */
export function resetLoop() {
  loopStart = null;
  loopKey = '';
}

/** Current loop region for the UI, in media seconds. */
export function loopRegion(): { start: number; end: number } | null {
  return loopStart === null || !currentLen ? null : { start: loopStart, end: loopStart + currentLen };
}

/**
 * Called by the player with the current media position whenever it knows it: every report while
 * playing, after play, seek and settings changes.
 */
export function syncPractice(pos: number, rate: number, playing: boolean, tools: Tools, grid: Grid) {
  clearMetro();
  clearLoop();
  if (!playing) return;
  const bpm = grid.bpm && grid.bpm > 40 ? grid.bpm : null;
  const beat = 60 / (bpm ?? 120);
  const offset = grid.offset % beat;
  const r = rate > 0 ? rate : 1;

  // Метроном: the next beat on the grid, then every beat until the next report replaces the chain.
  if (tools.metro && bpm) {
    const n = Math.ceil((pos - offset) / beat - 0.02);
    // Just past a beat we have not clicked yet (late report): click now rather than skip it.
    const prev = n - 1;
    if (prev > lastBeat && pos - (offset + prev * beat) < 0.03) {
      lastBeat = prev;
      tick(tools.accent && ((prev % BEATS_PER_BAR) + BEATS_PER_BAR) % BEATS_PER_BAR === 0);
    }
    const chain = (k: number, delay: number) => {
      metroTimer = setTimeout(
        () => {
          if (k > lastBeat) {
            lastBeat = k;
            tick(tools.accent && ((k % BEATS_PER_BAR) + BEATS_PER_BAR) % BEATS_PER_BAR === 0);
          }
          chain(k + 1, (beat / r) * 1000);
        },
        Math.max(0, delay),
      );
    };
    chain(n, ((offset + n * beat - pos) / r) * 1000);
  }

  // Луп: N bars from the bar the playhead was in when the loop was switched on (or after a seek
  // outside it). At the end, jump back; «Плавный переход» dips the volume around the seam.
  const bars = LOOP_BARS[tools.loop];
  if (!bars) {
    resetLoop();
    currentLen = 0;
    return;
  }
  const bar = beat * BEATS_PER_BAR;
  const len = Math.min(bars * bar, Math.max(bar, grid.duration - 0.5));
  currentLen = len;
  const key = `${bars}:${bpm}:${offset}`;
  if (loopStart === null || key !== loopKey || pos < loopStart - 0.05 || pos > loopStart + len + 0.3) {
    loopKey = key;
    loopStart = Math.max(0, offset + Math.floor((pos - offset) / bar) * bar);
  }
  const start = loopStart;
  const end = Math.min(start + len, grid.duration > 0 ? grid.duration - 0.3 : start + len);
  const ms = ((end - pos) / r) * 1000;
  const at = (delay: number, fn: () => void) => loopTimers.push(setTimeout(fn, Math.max(0, delay)));
  if (tools.smoothLoop) {
    at(ms - 90, () => hooks?.setGain(0.55));
    at(ms - 45, () => hooks?.setGain(0.2));
  }
  at(ms, () => {
    lastBeat = -1;
    hooks?.jump(start);
    if (tools.smoothLoop) {
      hooks?.setGain(0.45);
      setTimeout(() => hooks?.setGain(0.8), 40);
      setTimeout(() => hooks?.setGain(1), 90);
    }
  });
}

/** After a jump or seek backwards the beat counter must restart, or clicks would be skipped. */
export function resetBeats() {
  lastBeat = -1;
}
