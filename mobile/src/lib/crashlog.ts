// What went wrong, kept on the phone so the next screenshot of «Проверка» says it.
//
// 1. JS errors outside a screen's drawing (a timer, a gesture, an audio callback) used to close the
//    whole app in the release build: React Native treats an uncaught one as fatal. Now they are
//    written down and the app keeps running (user report, 2026-11-28: «приложение слетает
//    постоянно, приходится перезаходить»).
// 2. A native crash or iOS closing the app for memory cannot be caught. A small note on disk says
//    which screen was open and whether the app was in front; if the next launch finds the app was
//    in front and never went to the background, the previous run ended by itself and that is logged.
// 3. iOS memory warnings are logged and handed to whoever can free memory (the player).
// 4. Freezes (user report, 2026-12-25: the app stopped reacting while a track was being split, the
//    music went on). Three kinds are told apart: the interface thread does not answer a ping from
//    JavaScript (logged at once, JS still runs), JavaScript itself stood still (logged when it runs
//    again; if it never does and the app is closed, the next launch says when it last answered), and
//    a pulled-down screen that should have gone but stayed over everything (see components/pull).
//    A short trail of what happened before (screens, split steps, what the player holds) goes with
//    each note.
import Constants from 'expo-constants';
import { File, Paths } from 'expo-file-system';
import { AppState, Platform } from 'react-native';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { create } from 'zustand';
import { tr } from '@/lib/i18n';

export type CrashEntry = { at: number; kind: 'error' | 'fatal' | 'screen' | 'closed' | 'memory' | 'freeze'; where: string; message: string };

const MAX = 30;

export const useCrashLog = create<{ entries: CrashEntry[] }>(() => ({ entries: [] }));

let logFile: File | null = null;
let sessionFile: File | null = null;
try {
  logFile = new File(Paths.document, 'hella-errors.json');
  sessionFile = new File(Paths.document, 'hella-session.json');
} catch {
  // No file system (web): keep the log in memory only.
}

function readJson<T>(f: File | null): T | null {
  try {
    if (!f?.exists) return null;
    return JSON.parse(f.textSync()) as T;
  } catch {
    return null;
  }
}

function writeJson(f: File | null, v: unknown) {
  try {
    if (!f) return;
    if (!f.exists) f.create({ intermediates: true, overwrite: true });
    f.writeSync(JSON.stringify(v));
  } catch {
    // Disk full or no file system: nothing else to do.
  }
}

let lastKey = '';
let lastAt = 0;
function push(e: CrashEntry) {
  // A timer that throws every frame must not fill the log (and the disk writes) with one error.
  const key = `${e.kind}|${e.message}`;
  if (key === lastKey && e.at - lastAt < 10000) return;
  lastKey = key;
  lastAt = e.at;
  const entries = [e, ...useCrashLog.getState().entries].slice(0, MAX);
  useCrashLog.setState({ entries });
  writeJson(logFile, entries);
}

const text = (e: unknown) => {
  if (e instanceof Error) return `${e.name}: ${e.message}`.slice(0, 400);
  return String(e).slice(0, 400);
};

/** Write an error down (shown on «Проверка»). Never throws. */
export function logError(e: unknown, where = 'app', fatal = false) {
  try {
    push({ at: Date.now(), kind: fatal ? 'fatal' : 'error', where: `${where} · ${session.screen}`, message: text(e) });
  } catch {
    // never let logging break anything
  }
}

/** A screen failed to draw (expo-router's ErrorBoundary). */
export function logScreenError(e: unknown) {
  try {
    push({ at: Date.now(), kind: 'screen', where: session.screen, message: text(e) });
  } catch {
    // ignore
  }
}

export function clearCrashLog() {
  useCrashLog.setState({ entries: [] });
  writeJson(logFile, []);
}

type Session = {
  state: 'active' | 'background';
  screen: string;
  at: number;
  audio: string;
  build: string;
  /** Last time JavaScript was seen running (written every few seconds). */
  beat?: number;
  /** The last steps before now, oldest first. */
  trail?: string[];
};
const session: Session = { state: 'active', screen: '/', at: Date.now(), audio: '', build: '', trail: [] };

const clock = (t: number) => {
  const d = new Date(t);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
};

/** Where the app is, with the trail, for a note. */
const place = (trail = session.trail ?? []) =>
  session.screen + (session.audio ? ` · ${session.audio}` : '') + (trail.length ? `\n${trail.slice(-6).join('\n')}` : '');

/**
 * One step of what the app did (a split started, its status changed, a screen closed). Kept on disk
 * with the session, so a note about a freeze or a crash says what came just before it.
 */
export function note(what: string) {
  try {
    const trail = [...(session.trail ?? []), `${clock(Date.now())} ${what}`.slice(0, 80)].slice(-10);
    session.trail = trail;
    saveSession();
  } catch {
    // ignore
  }
}

/** A freeze seen from inside the app (see 4. above). */
export function logFreeze(message: string) {
  try {
    push({ at: Date.now(), kind: 'freeze', where: place(), message });
  } catch {
    // ignore
  }
}

function saveSession() {
  session.at = Date.now();
  writeJson(sessionFile, session);
}

/** The open screen, for the notes (root layout calls it on every route change). */
export function markScreen(path: string) {
  if (session.screen === path) return;
  session.screen = path;
  note(`→ ${path}`);
}

/** What the audio engine holds right now (e.g. «плеер: 4 дорожки», «DJ: A+B»). */
export function markAudio(what: string) {
  if (session.audio === what) return;
  session.audio = what;
  saveSession();
}

const memoryListeners = new Set<() => void>();
/** Called on an iOS memory warning: drop what is not needed right now. */
export function onLowMemory(fn: () => void) {
  memoryListeners.add(fn);
  return () => memoryListeners.delete(fn);
}

let installed = false;
const startedAt = Date.now();

/** Once, before anything else runs (root layout module scope). */
export function installCrashGuards() {
  if (installed) return;
  installed = true;
  useCrashLog.setState({ entries: readJson<CrashEntry[]>(logFile) ?? [] });

  // The previous run: still in front when it was last seen = it closed by itself.
  const prev = readJson<Session>(sessionFile);
  if (prev && prev.state === 'active') {
    // When JavaScript last answered: after a freeze this is when it stood still, not when it closed.
    const stuck = prev.beat ?? null;
    push({
      at: prev.at,
      kind: 'closed',
      where: prev.screen + (prev.audio ? ` · ${prev.audio}` : '') + (prev.trail?.length ? `\n${prev.trail.slice(-6).join('\n')}` : ''),
      message:
        tr('Приложение закрылось само (вылет или iOS освободил память)') +
        (stuck ? ` · ${tr('последний отклик в {0}', { 0: clock(stuck) })}` : ''),
    });
  }
  session.build = String(Constants.expoConfig?.version ?? '');
  saveSession();

  AppState.addEventListener('change', (s) => {
    const next = s === 'active' ? 'active' : 'background';
    if (next === session.state) return;
    session.state = next;
    saveSession();
  });
  if (Platform.OS !== 'web') {
    AppState.addEventListener('memoryWarning', () => {
      push({ at: Date.now(), kind: 'memory', where: session.screen + (session.audio ? ` · ${session.audio}` : ''), message: tr('iOS: мало памяти') });
      memoryListeners.forEach((fn) => {
        try {
          fn();
        } catch (e) {
          logError(e, 'memory cleanup');
        }
      });
    });
  }

  if (Platform.OS !== 'web') watchFreezes();

  // Uncaught JS errors: write down, and in the release build keep the app open instead of closing.
  const g = globalThis as unknown as {
    ErrorUtils?: { getGlobalHandler(): (e: unknown, fatal?: boolean) => void; setGlobalHandler(h: (e: unknown, fatal?: boolean) => void): void };
  };
  const eu = g.ErrorUtils;
  if (eu) {
    const original = eu.getGlobalHandler();
    eu.setGlobalHandler((e, fatal) => {
      logError(e, 'uncaught', !!fatal);
      // In the first seconds the app may not have drawn at all: a crash then is better than a
      // frozen black screen, and the next launch shows the note.
      if (__DEV__ || (fatal && Date.now() - startedAt < 4000)) original(e, fatal);
    });
  }
}

const BEAT_MS = 1000;
const STALL_MS = 2500;
const UI_LATE_MS = 3000;

let uiPingAt = 0;
let uiSeq = 0;
let uiAnswered = 0;
let uiStuckSince = 0;

function uiPong(seq: number) {
  uiAnswered = seq;
  if (uiStuckSince) {
    logFreeze(tr('Интерфейс снова отвечает, не отвечал {0} с', { 0: Math.round((Date.now() - uiStuckSince) / 1000) }));
    uiStuckSince = 0;
  }
}

function pingUi() {
  const seq = ++uiSeq;
  uiPingAt = Date.now();
  try {
    scheduleOnUI((s: number) => {
      'worklet';
      scheduleOnRN(uiPong, s);
    }, seq);
  } catch {
    // No worklets runtime (tests): nothing to watch.
  }
}

/**
 * Freeze watch (4. above). Runs only while the app is in front: timers stop in the background and a
 * gap from that is not a freeze.
 */
function watchFreezes() {
  let last = Date.now();
  let lastSaved = 0;
  setInterval(() => {
    const now = Date.now();
    const gap = now - last;
    last = now;
    if (AppState.currentState !== 'active') {
      uiStuckSince = 0;
      uiAnswered = uiSeq;
      return;
    }
    if (gap > STALL_MS) logFreeze(tr('Приложение не отвечало {0} с', { 0: Math.round(gap / 1000) }));
    // The interface thread: did it answer the last ping?
    if (uiAnswered < uiSeq && now - uiPingAt > UI_LATE_MS) {
      if (!uiStuckSince) {
        uiStuckSince = uiPingAt;
        logFreeze(tr('Интерфейс не отвечает с {0}', { 0: clock(uiPingAt) }));
      }
    } else if (uiAnswered >= uiSeq && now - uiPingAt >= 2000) {
      pingUi();
    }
    if (now - lastSaved > 5000) {
      lastSaved = now;
      session.beat = now;
      saveSession();
    }
  }, BEAT_MS);
  AppState.addEventListener('change', (s) => {
    if (s === 'active') last = Date.now();
  });
}
