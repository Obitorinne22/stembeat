// Plays published tracks from Сцена: one stream at a time, a queue from the list it was started in
// (feed, search, profile), auto-advance to the next one like the studio player.
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { create } from 'zustand';

import { anchorBeat } from './beat';
import { claimAudio, registerStop } from './focus';
import { createQueue, RESTART_AFTER } from './playMode';
import { countPlay, type Post } from './scene';

/** Повтор / Вразброс over the list a post was started from. */
const walker = createQueue();

type State = {
  post: Post | null;
  queue: Post[];
  playing: boolean;
  position: number;
  duration: number;
};

export const useScenePlayer = create<State>(() => ({ post: null, queue: [], playing: false, position: 0, duration: 0 }));

let player: AudioPlayer | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;
/** The post whose listen was already reported for the current load (one count per start). */
let counted: string | null = null;

function stopTicker() {
  if (ticker) clearInterval(ticker);
  ticker = null;
}

export function pauseScene() {
  player?.pause();
  stopTicker();
  useScenePlayer.setState({ playing: false });
}
registerStop('scene', pauseScene);

/** The mini-player's cross: stop and hide the pill. */
export function closeScene() {
  pauseScene();
  player?.remove();
  player = null;
  useScenePlayer.setState({ post: null, queue: [], position: 0, duration: 0 });
}

/** Start a post; `queue` is the list it was tapped in, so playback continues down that list. */
export async function playPost(post: Post, queue?: Post[]) {
  const s = useScenePlayer.getState();
  if (s.post?.id === post.id && player) {
    if (s.playing) return pauseScene();
    return resume();
  }
  stopTicker();
  player?.remove();
  player = createAudioPlayer(post.audioUrl, { updateInterval: 250 });
  counted = null;
  walker.visit(post.id);
  useScenePlayer.setState({
    post,
    queue: queue ?? s.queue,
    playing: false,
    position: 0,
    duration: post.duration ?? 0,
  });
  await resume();
}

async function resume() {
  if (!player) return;
  claimAudio('scene');
  await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' });
  player.play();
  useScenePlayer.setState({ playing: true });
  stopTicker();
  ticker = setInterval(() => {
    if (!player) return;
    const duration = player.duration || useScenePlayer.getState().duration;
    const position = player.currentTime;
    if (duration && position >= duration - 0.3) {
      const { post, queue: list } = useScenePlayer.getState();
      const nextId = walker.next(list.map((p) => p.id), post?.id ?? null, true);
      pauseScene();
      player.seekTo(0);
      counted = null;
      useScenePlayer.setState({ position: 0 });
      if (nextId === post?.id) void resume();
      else {
        const next = list.find((p) => p.id === nextId);
        if (next) void playPost(next);
      }
      return;
    }
    useScenePlayer.setState({ position, duration });
    anchorBeat(position);
    // A listen counts after 30 s (or half of a shorter track), like the big streaming apps.
    const current = useScenePlayer.getState().post;
    if (current && counted !== current.id && position >= Math.min(30, duration ? duration / 2 : 30)) {
      counted = current.id;
      void countPlay(current.id);
    }
  }, 250);
}

export function toggleScene() {
  const s = useScenePlayer.getState();
  if (!s.post) return;
  if (s.playing) pauseScene();
  else void resume();
}

export function seekScene(seconds: number) {
  const { duration } = useScenePlayer.getState();
  const t = Math.max(0, Math.min(seconds, duration || seconds));
  player?.seekTo(t);
  useScenePlayer.setState({ position: t });
}

/** Keep a post's like state in sync when it changes elsewhere (feed ↔ player screen). */
export function patchScenePost(id: string, patch: Partial<Post>) {
  const s = useScenePlayer.getState();
  useScenePlayer.setState({
    post: s.post?.id === id ? { ...s.post, ...patch } : s.post,
    queue: s.queue.map((p) => (p.id === id ? { ...p, ...patch } : p)),
  });
}

/** Next post in the list it was started from (swipe, lock screen, headphones). */
export function skipScene() {
  const { post, queue: list } = useScenePlayer.getState();
  const nextId = walker.next(list.map((p) => p.id), post?.id ?? null, false);
  const next = list.find((p) => p.id === nextId);
  if (!next || next.id === post?.id) return seekScene(0);
  void playPost(next);
}

/** Previous post, or the start of this one after the first seconds. */
export function skipSceneBack() {
  const { post, queue: list } = useScenePlayer.getState();
  if ((player?.currentTime ?? 0) > RESTART_AFTER) return seekScene(0);
  const prevId = walker.prev(list.map((p) => p.id), post?.id ?? null);
  const prev = list.find((p) => p.id === prevId);
  if (!prev || prev.id === post?.id) return seekScene(0);
  void playPost(prev);
}

/** Play after pause, from the lock screen / headphones (no toggling: they say which one they mean). */
export function resumeScene() {
  if (!useScenePlayer.getState().playing) void resume();
}
