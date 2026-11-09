import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { StemId } from '@/theme';
import type { JobStatus } from './api';
import { presetById, type Mix, type PresetId } from './presets';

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
  key: string | null;
  duration: number | null;
  error: string | null;
  /** Demo tracks are processed locally with fake progress and have no audio. */
  demo: boolean;
  preset: PresetId | null;
  mix: Mix;
  muted: StemId[];
  solo: StemId[];
};

export type Profile = {
  name: string;
  handle: string;
  bio: string;
  avatarUri: string | null;
  plan: 'free' | 'pro';
};

type State = {
  tracks: Track[];
  profile: Profile;
  /** Track currently loaded in the player (mini-player shows it). */
  nowPlayingId: string | null;
  addTrack: (t: Pick<Track, 'title' | 'sourceName' | 'demo'> & { preset?: PresetId | null }) => Track;
  updateTrack: (id: string, patch: Partial<Track>) => void;
  removeTrack: (id: string) => void;
  setPreset: (id: string, preset: PresetId) => void;
  setStemVolume: (id: string, stemId: StemId, value: number) => void;
  toggleMute: (id: string, stemId: StemId) => void;
  toggleSolo: (id: string, stemId: StemId) => void;
  setNowPlaying: (id: string | null) => void;
  updateProfile: (patch: Partial<Profile>) => void;
};

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

const toggle = (list: StemId[], s: StemId) => (list.includes(s) ? list.filter((x) => x !== s) : [...list, s]);

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      tracks: [],
      profile: { name: '', handle: '', bio: '', avatarUri: null, plan: 'free' },
      nowPlayingId: null,

      addTrack: ({ title, sourceName, demo, preset }) => {
        const p = preset ?? 'beat';
        const now = Date.now();
        const track: Track = {
          id: newId(),
          title,
          sourceName,
          createdAt: now,
          updatedAt: now,
          jobId: null,
          status: 'queued',
          progress: 0,
          stage: 'В очереди',
          stemsReady: [],
          bpm: null,
          key: null,
          duration: null,
          error: null,
          demo,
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

      updateProfile: (patch) => set({ profile: { ...get().profile, ...patch } }),
    }),
    {
      name: 'stembeat-store-v1',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({ tracks: s.tracks, profile: s.profile, nowPlayingId: s.nowPlayingId }),
    },
  ),
);

/** Effective level each stem plays at, after mute and solo. */
export function effectiveMix(t: Pick<Track, 'mix' | 'muted' | 'solo'>): Mix {
  const out = { ...t.mix };
  (Object.keys(out) as StemId[]).forEach((s) => {
    if (t.muted.includes(s) || (t.solo.length > 0 && !t.solo.includes(s))) out[s] = 0;
  });
  return out;
}
