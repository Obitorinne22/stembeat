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
import Constants from 'expo-constants';
import { File, Paths } from 'expo-file-system';
import { AppState, Platform } from 'react-native';
import { create } from 'zustand';
import { tr } from '@/lib/i18n';

export type CrashEntry = { at: number; kind: 'error' | 'fatal' | 'screen' | 'closed' | 'memory'; where: string; message: string };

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

type Session = { state: 'active' | 'background'; screen: string; at: number; audio: string; build: string };
const session: Session = { state: 'active', screen: '/', at: Date.now(), audio: '', build: '' };

function saveSession() {
  session.at = Date.now();
  writeJson(sessionFile, session);
}

/** The open screen, for the notes (root layout calls it on every route change). */
export function markScreen(path: string) {
  if (session.screen === path) return;
  session.screen = path;
  saveSession();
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
    push({
      at: prev.at,
      kind: 'closed',
      where: prev.screen + (prev.audio ? ` · ${prev.audio}` : ''),
      message: tr('Приложение закрылось само (вылет или iOS освободил память)'),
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
