// Plays the studio's takes in time with the beat (the track's own player, lib/player). One player per
// take; a 100 ms clock starts, stops and re-syncs each take against the beat's live position.
// Good enough to hear the result; the exact mix comes from the server (lib/studio renderStudioMix).
// With the native engine the takes are decoded and scheduled on the beat's own clock instead
// (sample-exact), and EQ / reverb / echo / «Рация» are applied live (TakeSource.fx).
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';

import { decodeCached, nativeAudio, NEUTRAL_CLIP_FX, type Clip, type ClipFx } from './engine';
import { livePosition, setClipVolume, setClips, usePlayer } from './player';

export type TakeSource = {
  id: string;
  uri: string;
  /** Where in the file the used part starts, seconds (0 for a rendered preview, trimStart for the raw take). */
  fileOffset: number;
  /** Where on the beat the used part starts, seconds. */
  at: number;
  /** How long it plays, seconds (rendered previews include the reverb/echo tail). */
  length: number;
  volume: number;
  /** Native engine: effects the phone applies live (the file itself is the raw take). */
  fx?: ClipFx;
};

type Slot = { src: TakeSource; player: AudioPlayer; active: boolean; seekedAt: number };

let slots: Record<string, Slot> = {};
let clock: ReturnType<typeof setInterval> | null = null;

/** Replace the set of takes that play. Players are kept when their file did not change. */
let clipSeq = 0;

export function setTakeSources(list: TakeSource[]) {
  if (nativeAudio()) {
    const seq = ++clipSeq;
    void Promise.all(
      list.map(async (src): Promise<Clip | null> => {
        try {
          const buffer = await decodeCached(src.uri);
          return { id: src.id, buffer, at: src.at, offset: src.fileOffset, length: src.length, volume: src.volume, fx: src.fx ?? NEUTRAL_CLIP_FX };
        } catch {
          return null;
        }
      }),
    ).then((clips) => {
      if (seq === clipSeq) setClips(clips.filter((k): k is Clip => !!k));
    });
    return;
  }
  const next: Record<string, Slot> = {};
  list.forEach((src) => {
    const old = slots[src.id];
    if (old && old.src.uri === src.uri) {
      old.src = src;
      old.player.volume = src.volume;
      next[src.id] = old;
    } else {
      const player = createAudioPlayer(src.uri, { updateInterval: 500 });
      player.volume = src.volume;
      next[src.id] = { src, player, active: false, seekedAt: 0 };
    }
  });
  Object.entries(slots).forEach(([id, s]) => {
    if (next[id] !== s) {
      s.player.pause();
      s.player.remove();
    }
  });
  slots = next;
  if (!clock) clock = setInterval(tick, 100);
}

/** Live volume while a take's fader is dragged. */
export function setTakeVolume(id: string, volume: number) {
  if (nativeAudio()) return setClipVolume(id, volume);
  const s = slots[id];
  if (s) s.player.volume = volume;
}

function tick() {
  const playing = usePlayer.getState().playing;
  const pos = playing ? livePosition() : 0;
  Object.values(slots).forEach((s) => {
    const rel = pos - s.src.at;
    const inside = playing && rel >= 0 && rel < s.src.length;
    if (!inside) {
      if (s.active) {
        s.player.pause();
        s.active = false;
      }
      return;
    }
    const want = s.src.fileOffset + rel;
    if (!s.active) {
      s.player.seekTo(want);
      s.player.play();
      s.active = true;
      s.seekedAt = Date.now();
    } else if (Date.now() - s.seekedAt > 800 && Math.abs(s.player.currentTime - want) > 0.15) {
      // Drifted (or the beat was seeked): put the take back in time.
      s.player.seekTo(want);
      s.seekedAt = Date.now();
    }
  });
}

/** The studio closed: stop and free every take player. */
export function releaseTakes() {
  clipSeq++;
  if (nativeAudio()) setClips([]);
  if (clock) clearInterval(clock);
  clock = null;
  Object.values(slots).forEach((s) => {
    s.player.pause();
    s.player.remove();
  });
  slots = {};
}
