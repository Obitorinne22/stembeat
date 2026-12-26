import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { StemId } from '@/theme';
import type { JobStatus } from './api';
import type { StudioTake, VocalFx, VocalPresetId } from './studio';
import type { LyricLine } from './lyrics';
import { presetById, type Mix, type PresetId } from './presets';
import { DEFAULT_QUALITY, type SplitQuality } from './quality';
import { DEFAULT_STRIP, DEFAULT_TOOLS, type StripMap, type Tools } from './tools';
import { tr } from '@/lib/i18n';

export type Track = {
  id: string;
  title: string;
  sourceName: string;
  createdAt: number;
  updatedAt: number;
  jobId: string | null;
  status: JobStatus;
  progress: number;
  stage: string;
  stemsReady: StemId[];
  bpm: number | null;
  /** First beat in seconds (mod one beat). Missing on older tracks: treated as 0. */
  beatOffset?: number | null;
  key: string | null;
  duration: number | null;
  error: string | null;
  /** Demo tracks are processed locally with fake progress; they play the original file. */
  demo: boolean;
  /** File name of the user's original, kept in the app's documents (see lib/files). */
  sourceFile?: string;
  /** Cover image file name in the app's documents (see lib/files). Square in lists, a circle on the record. */
  cover?: string;
  /** Liked tracks show in Медиатека → Понравившиеся. */
  liked?: boolean;
  /** Saved mixes (MP3/WAV), newest first. Shown in Медиатека → Готовые. */
  exports?: TrackExport[];
  preset: PresetId | null;
  mix: Mix;
  muted: StemId[];
  solo: StemId[];
  /** Optional so tracks saved by older builds still load; read through toolsOf / stripsOf. */
  tools?: Tools;
  strips?: StripMap;
  /** Студия: vocal takes recorded over this track, in recording order. */
  takes?: StudioTake[];
  /** Студия: level of the beat under the vocals (0..1), on top of the track's own mix. */
  studioBeat?: number;
  /** Студия: the voice the next take starts with (the last settings used). */
  voice?: { preset: VocalPresetId | null; fx: VocalFx };
  /** Студия: the key «Автотюн» snaps to, chosen by hand; absent = the track's own. */
  voiceKey?: string | null;
  /** Студия: «Текст песни», a line each; recognised lines carry when they are sung (lib/lyrics). */
  lyrics?: LyricLine[];
  /** An open beat taken from «Сцена»: whose it is. A track published over it credits that post. */
  basedOn?: BeatCredit;
  /**
   * Added to Медиатека to listen to, not split yet (2026-12-25, user: «изначально будет просто
   * плеер»). It plays its own file; the player's «Разделить на дорожки» sends it to the server and
   * clears this flag. Absent on tracks from older builds, which were all split on upload.
   */
  plain?: boolean;
  /** Why the last «Разделить на дорожки» did not work, shown softly in the player. */
  splitError?: string | null;
  /**
   * Split in the phone itself (trial, 2026-12-26), not on the server: the stems are WAV files in
   * the app's documents (lib/localSplit). No jobId then, so server features (export, video, FX
   * rendered on the server) do not reach these stems yet.
   */
  localStems?: { model: string; accel: string; seconds: number; step: number; at: number };
};

/** A track with stems on the server: the mixer, studio, DJ decks and publishing need one. */
export const isSplit = (t: Pick<Track, 'status' | 'plain' | 'demo'>) => t.status === 'done' && !t.plain && !t.demo;

export type BeatCredit = { postId: string; author: string; title: string };

export type TrackExport = {
  file: string;
  /** m4a / mp4: a recorded DJ set's sound and its screen video. */
  format: 'mp3' | 'wav' | 'm4a' | 'mp4';
  at: number;
  label: string;
  /** Own name and cover of the saved file (Медиатека → Готовые); the track's are used when missing. */
  title?: string;
  cover?: string;
  /** Set once this file is on «Сцена»: the post id, so the app shows «На Сцене» and opens the post. */
  postId?: string;
};

type State = {
  tracks: Track[];
  /** Subscription tier; RevenueCat will own this later. */
  plan: 'free' | 'pro';
  /** Pro given outside the store (staff account, the test switch): a store check does not take it away. */
  planManual?: boolean;
  /** How new tracks are split (lib/quality). */
  splitQuality: SplitQuality;
  setSplitQuality: (q: SplitQuality) => void;
  /**
   * Студия: Apple's voice processing (echo cancellation) while recording with the beat on the phone's
   * speaker. Off by default: it takes the beat out of the microphone but makes the voice sound like a
   * phone call (user report 2026-12-24: «на диктофон Apple шикарно, в приложении ужасно»).
   */
  echoCancel?: boolean;
  setEchoCancel: (on: boolean) => void;
  /** When each upload started (ms), for the Free daily limit. Deleting a track does not refund it. */
  uploads: number[];
  /** Sources («limit», «wav», …) where «Хочу Pro» was already sent, so the button says «Записали». */
  proInterest?: string[];
  /** Track currently loaded in the player (mini-player shows it). */
  nowPlayingId: string | null;
  /** Ids of the tracks last listened to, newest first («Недавно слушали»). */
  heard: string[];
  markHeard: (id: string) => void;
  addTrack: (t: Pick<Track, 'title' | 'sourceName' | 'demo' | 'sourceFile' | 'plain'> & { preset?: PresetId | null }) => Track;
  updateTrack: (id: string, patch: Partial<Track>) => void;
  removeTrack: (id: string) => void;
  setPreset: (id: string, preset: PresetId) => void;
  setStemVolume: (id: string, stemId: StemId, value: number) => void;
  toggleMute: (id: string, stemId: StemId) => void;
  toggleSolo: (id: string, stemId: StemId) => void;
  setNowPlaying: (id: string | null) => void;
  setTools: (id: string, patch: Partial<Tools>) => void;
  setStrip: (id: string, stemId: StemId, patch: Partial<StripMap[StemId]>) => void;
  resetConsole: (id: string) => void;
  addExport: (id: string, e: TrackExport) => void;
  updateExport: (id: string, file: string, patch: Partial<TrackExport>) => void;
  addTake: (id: string, take: StudioTake) => void;
  updateTake: (id: string, takeId: string, patch: Partial<StudioTake>) => void;
  removeTake: (id: string, takeId: string) => void;
};

let pending: { key: string; value: string } | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
const debouncedStorage = {
  getItem: (key: string) => AsyncStorage.getItem(key),
  setItem: (key: string, value: string) => {
    pending = { key, value };
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
      if (pending) void AsyncStorage.setItem(pending.key, pending.value);
      pending = null;
    }, 400);
  },
  removeItem: (key: string) => AsyncStorage.removeItem(key),
};

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

const toggle = (list: StemId[], s: StemId) => (list.includes(s) ? list.filter((x) => x !== s) : [...list, s]);

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      tracks: [],
      plan: 'free',
      splitQuality: DEFAULT_QUALITY,
      setSplitQuality: (splitQuality) => set({ splitQuality }),
      echoCancel: false,
      setEchoCancel: (echoCancel) => set({ echoCancel }),
      uploads: [],
      nowPlayingId: null,
      heard: [],
      markHeard: (id) => {
        if (get().heard[0] !== id) set({ heard: [id, ...get().heard.filter((x) => x !== id)].slice(0, 30) });
      },

      addTrack: ({ title, sourceName, demo, preset, sourceFile, plain }) => {
        const p = plain ? 'original' : (preset ?? 'beat');
        const now = Date.now();
        const track: Track = {
          id: newId(),
          title,
          sourceName,
          createdAt: now,
          updatedAt: now,
          jobId: null,
          // A plain track is ready to play at once: there is nothing to wait for.
          status: plain ? 'done' : 'queued',
          progress: plain ? 1 : 0,
          stage: plain ? '' : tr('В очереди'),
          stemsReady: [],
          bpm: null,
          key: null,
          duration: null,
          error: null,
          demo,
          sourceFile,
          ...(plain ? { plain: true } : {}),
          preset: p,
          mix: { ...presetById(p).mix },
          muted: [],
          solo: [],
        };
        set({ tracks: [track, ...get().tracks] });
        return track;
      },

      updateTrack: (id, patch) =>
        set({ tracks: get().tracks.map((t) => (t.id === id ? { ...t, ...patch, updatedAt: Date.now() } : t)) }),

      removeTrack: (id) =>
        set({
          tracks: get().tracks.filter((t) => t.id !== id),
          nowPlayingId: get().nowPlayingId === id ? null : get().nowPlayingId,
        }),

      setPreset: (id, preset) =>
        get().updateTrack(id, { preset, mix: { ...presetById(preset).mix }, muted: [], solo: [] }),

      setStemVolume: (id, stemId, value) => {
        const t = get().tracks.find((x) => x.id === id);
        if (!t) return;
        get().updateTrack(id, { mix: { ...t.mix, [stemId]: value }, preset: null });
      },

      toggleMute: (id, stemId) => {
        const t = get().tracks.find((x) => x.id === id);
        if (t) get().updateTrack(id, { muted: toggle(t.muted, stemId) });
      },

      toggleSolo: (id, stemId) => {
        const t = get().tracks.find((x) => x.id === id);
        if (t) get().updateTrack(id, { solo: toggle(t.solo, stemId) });
      },

      setNowPlaying: (id) => set({ nowPlayingId: id }),

      setTools: (id, patch) => {
        const t = get().tracks.find((x) => x.id === id);
        if (t) get().updateTrack(id, { tools: { ...toolsOf(t), ...patch } });
      },

      setStrip: (id, stemId, patch) => {
        const t = get().tracks.find((x) => x.id === id);
        if (!t) return;
        const strips = stripsOf(t);
        get().updateTrack(id, { strips: { ...strips, [stemId]: { ...strips[stemId], ...patch } } });
      },

      resetConsole: (id) => {
        const t = get().tracks.find((x) => x.id === id);
        if (!t) return;
        const p = t.preset ?? 'original';
        get().updateTrack(id, { mix: { ...presetById(p).mix }, preset: p, muted: [], solo: [], strips: undefined });
      },

      addExport: (id, e) => {
        const t = get().tracks.find((x) => x.id === id);
        if (t) get().updateTrack(id, { exports: [e, ...(t.exports ?? [])] });
      },

      updateExport: (id, file, patch) => {
        const t = get().tracks.find((x) => x.id === id);
        if (t) get().updateTrack(id, { exports: (t.exports ?? []).map((e) => (e.file === file ? { ...e, ...patch } : e)) });
      },

      addTake: (id, take) => {
        const t = get().tracks.find((x) => x.id === id);
        if (t) get().updateTrack(id, { takes: [...(t.takes ?? []), take] });
      },

      updateTake: (id, takeId, patch) => {
        const t = get().tracks.find((x) => x.id === id);
        if (t) get().updateTrack(id, { takes: (t.takes ?? []).map((k) => (k.id === takeId ? { ...k, ...patch } : k)) });
      },

      removeTake: (id, takeId) => {
        const t = get().tracks.find((x) => x.id === id);
        if (t) get().updateTrack(id, { takes: (t.takes ?? []).filter((k) => k.id !== takeId) });
      },
    }),
    {
      name: 'stembeat-store-v1',
      // Faders write many times a second; batch the disk writes so dragging stays smooth.
      storage: createJSONStorage(() => debouncedStorage),
      partialize: (s) => ({
        tracks: s.tracks,
        plan: s.plan,
        planManual: s.planManual,
        uploads: s.uploads,
        proInterest: s.proInterest,
        nowPlayingId: s.nowPlayingId,
        heard: s.heard,
        splitQuality: s.splitQuality,
        echoCancel: s.echoCancel,
      }),
    },
  ),
);

/** The last tracks listened to; until there are enough, the newest ones fill the list. */
export function recentTracks(tracks: Track[], heard: string[], n = 10): Track[] {
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const first = heard.map((id) => byId.get(id)).filter((t): t is Track => !!t);
  const seen = new Set(first.map((t) => t.id));
  return [...first, ...tracks.filter((t) => !seen.has(t.id))].slice(0, n);
}

/** Effective level each stem plays at, after mute and solo. */
export function effectiveMix(t: Pick<Track, 'mix' | 'muted' | 'solo'>): Mix {
  const out = { ...t.mix };
  (Object.keys(out) as StemId[]).forEach((s) => {
    if (t.muted.includes(s) || (t.solo.length > 0 && !t.solo.includes(s))) out[s] = 0;
  });
  return out;
}

export const toolsOf = (t: Pick<Track, 'tools'>): Tools => ({ ...DEFAULT_TOOLS, ...t.tools });

export const stripsOf = (t: Pick<Track, 'strips'>): StripMap => ({
  vocals: { ...DEFAULT_STRIP, ...t.strips?.vocals },
  drums: { ...DEFAULT_STRIP, ...t.strips?.drums },
  bass: { ...DEFAULT_STRIP, ...t.strips?.bass },
  other: { ...DEFAULT_STRIP, ...t.strips?.other },
});
