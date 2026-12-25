// The system's «now playing» for whatever plays (user asked, 2026-12-24): the lock screen and
// Control Center on iPhone, the media notification on Android, and the buttons on headphones,
// AirPods, car stereos and Bluetooth speakers (they send the same play / pause / next / previous
// commands). Built on react-native-audio-api's PlaybackNotificationManager, so it works in the
// Hella Sound build; Expo Go has no engine and simply shows nothing.
//
// Both players are served: the studio player (your tracks) and the Сцена player (published
// tracks). Commands go to whichever owns the speaker now (lib/focus.ts).
import { Asset } from 'expo-asset';
import { Platform } from 'react-native';

import { artColor } from './artColor';
import { postSeed } from './artSeed';
import { nativeAudio } from './engine';
import { coverUri } from './files';
import { logError } from './crashlog';
import { useAudioFocus } from './focus';
import { livePosition, pause, play, seek, skipNext, skipPrev, usePlayer } from './player';
import { presetById } from './presets';
import { pauseScene, resumeScene, seekScene, skipScene, skipSceneBack, useScenePlayer } from './scenePlayer';
import { toolsOf, useStore } from './store';
import { playbackRate } from './tools';
import { tr } from '@/lib/i18n';

type Info = {
  title: string;
  artist: string;
  album: string;
  artwork?: string;
  duration: number;
  elapsedTime: number;
  speed: number;
  state: 'playing' | 'paused';
};

/** Our logo on each art colour, as picture files: the artwork of what has no cover of its own. */
const LOGO_ART: Record<string, number> = {
  burgundy: require('../../assets/art/burgundy.png'),
  forest: require('../../assets/art/forest.png'),
  navy: require('../../assets/art/navy.png'),
  cocoa: require('../../assets/art/cocoa.png'),
  violet: require('../../assets/art/violet.png'),
  petrol: require('../../assets/art/petrol.png'),
  plum: require('../../assets/art/plum.png'),
  olive: require('../../assets/art/olive.png'),
};
const logoFiles: Record<string, string | undefined> = {};
let onLogoReady = () => {};

/** The system wants a file, so a packed picture is unpacked the first time its colour plays. */
function logoArt(seed: string): string | undefined {
  const { id } = artColor(seed);
  if (!(id in logoFiles)) {
    logoFiles[id] = undefined;
    Asset.fromModule(LOGO_ART[id])
      .downloadAsync()
      .then((a) => {
        logoFiles[id] = a.localUri ?? undefined;
        onLogoReady();
      })
      .catch((e) => {
        delete logoFiles[id];
        logError(e, 'nowPlaying logo');
      });
  }
  return logoFiles[id];
}

/** What plays now, or null when both players are closed. */
function current(): Info | null {
  const owner = useAudioFocus.getState().owner;
  const sc = useScenePlayer.getState();
  if (owner === 'scene' && sc.post) {
    const p = sc.post;
    return {
      title: p.title,
      artist: p.author.username,
      album: 'Hella Sound',
      artwork: p.coverUrl || logoArt(postSeed(p.id)),
      duration: sc.duration || p.duration || 0,
      elapsedTime: sc.position,
      speed: 1,
      state: sc.playing ? 'playing' : 'paused',
    };
  }
  const pl = usePlayer.getState();
  const t = pl.trackId ? useStore.getState().tracks.find((x) => x.id === pl.trackId) : null;
  if (!t) return null;
  return {
    title: t.title,
    artist: t.preset ? presetById(t.preset).label : tr('Свой микс'),
    album: 'Hella Sound',
    artwork: coverUri(t) ?? logoArt(t.id),
    duration: pl.duration || t.duration || 0,
    elapsedTime: pl.trackId ? livePosition() : 0,
    speed: playbackRate(toolsOf(t)),
    state: pl.playing ? 'playing' : 'paused',
  };
}

const isScene = () => useAudioFocus.getState().owner === 'scene' && !!useScenePlayer.getState().post;

const commands = {
  play: () => (isScene() ? resumeScene() : void play()),
  pause: () => (isScene() ? pauseScene() : pause()),
  next: () => (isScene() ? skipScene() : skipNext()),
  prev: () => (isScene() ? skipSceneBack() : skipPrev()),
  seek: (s: number) => (isScene() ? seekScene(s) : seek(s)),
};

let started = false;
let shown = false;
let controlsSet = false;
let lastKey = '';
/** For spotting seeks: where the system thinks playback is, extrapolated from the last update. */
let sent = { pos: 0, at: 0, speed: 1, playing: false };
let queue: Promise<void> = Promise.resolve();

/** Start once at app launch (root layout). Does nothing in Expo Go and on the web. */
export function startNowPlaying() {
  if (started) return;
  started = true;
  const api = nativeAudio();
  if (!api) return;
  const n = api.PlaybackNotificationManager;
  const on = (name: Parameters<typeof n.addEventListener>[0], fn: (e: { value?: number }) => void) =>
    n.addEventListener(name, fn as never);
  try {
    on('playbackNotificationPlay', () => commands.play());
    on('playbackNotificationPause', () => commands.pause());
    on('playbackNotificationStop', () => commands.pause());
    on('playbackNotificationNextTrack', () => commands.next());
    on('playbackNotificationPreviousTrack', () => commands.prev());
    on('playbackNotificationSeekTo', (e) => {
      if (typeof e.value === 'number') commands.seek(e.value);
    });
    // Headphones pulled out or the Bluetooth device went away: pause, like every music app,
    // instead of carrying on through the phone's speaker.
    api.AudioManager.addSystemEventListener('routeChange', (e) => {
      if (e.reason === 'OldDeviceUnavailable' && current()?.state === 'playing') commands.pause();
    });
  } catch (e) {
    logError(e, 'nowPlaying listeners');
  }

  const sync = () => {
    queue = queue.then(update).catch((e) => logError(e, 'nowPlaying'));
  };
  onLogoReady = sync;
  usePlayer.subscribe(sync);
  useScenePlayer.subscribe(sync);
  useAudioFocus.subscribe(sync);
  // Title or cover edited while it plays.
  useStore.subscribe((s, prev) => {
    if (s.tracks !== prev.tracks && usePlayer.getState().trackId) sync();
  });
}

async function update() {
  const api = nativeAudio();
  if (!api) return;
  const n = api.PlaybackNotificationManager;
  const info = current();
  if (!info) {
    if (shown) {
      shown = false;
      lastKey = '';
      await n.hide();
    }
    return;
  }
  const { elapsedTime, ...rest } = info;
  const key = JSON.stringify(rest);
  const now = Date.now();
  const expected = sent.pos + (sent.playing ? ((now - sent.at) / 1000) * sent.speed : 0);
  const jumped = Math.abs(elapsedTime - expected) > 1.5;
  if (key === lastKey && !jumped) return;

  if (!shown && Platform.OS === 'android') await askAndroidPermission(api);
  lastKey = key;
  sent = { pos: elapsedTime, at: now, speed: info.speed, playing: info.state === 'playing' };
  await n.show({ ...info, elapsedTime });
  shown = true;
  if (!controlsSet) {
    controlsSet = true;
    // Next / previous instead of ±15 s: on iPhone the lock screen shows one pair or the other,
    // and headphones' double / triple press mean next / previous.
    await n.enableControl('skipForward', false);
    await n.enableControl('skipBackward', false);
    await n.enableControl('play', true);
    await n.enableControl('pause', true);
    await n.enableControl('nextTrack', true);
    await n.enableControl('previousTrack', true);
    await n.enableControl('seekTo', true);
  }
}

let asked = false;

/** Android 13+: the media notification needs the notifications permission; ask once. */
async function askAndroidPermission(api: NonNullable<ReturnType<typeof nativeAudio>>) {
  if (asked) return;
  asked = true;
  try {
    const status = await api.AudioManager.checkNotificationPermissions();
    if (status !== 'Granted') await api.AudioManager.requestNotificationPermissions();
  } catch (e) {
    logError(e, 'nowPlaying permission');
  }
}
