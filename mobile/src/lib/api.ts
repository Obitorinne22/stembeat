// Client for the StemBeat backend (FastAPI + Demucs). See backend/README.md for the endpoints.
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { File } from 'expo-file-system';
import { FileSystemSessionType, FileSystemUploadType, uploadAsync } from 'expo-file-system/legacy';
import { Platform } from 'react-native';

import type { StemId } from '@/theme';

import { ensureServerSession, getCurrentAccessToken } from './auth';
import { supabase } from './supabase';

import { DEFAULT_QUALITY, type SplitQuality } from './quality';
import { tr, trServer } from '@/lib/i18n';

// Where the separation server is.
// - Cloud (Modal, GPU): EXPO_PUBLIC_API_URL. Works anywhere, the PC does not need to be on.
// - «Мой ПК» (development only): start-server.bat on the computer that runs `npx expo start`, port
//   8000, found by itself from Expo's host address. Chosen in «Проверка» and remembered.
// The cloud is the default whenever it is configured.
const devHost = __DEV__ ? Constants.expoConfig?.hostUri?.split(':')[0] : undefined;
export const CLOUD_URL = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '') || null;
export const PC_URL = devHost ? `http://${devHost}:8000` : __DEV__ ? 'http://localhost:8000' : null;

export type ServerKind = 'cloud' | 'pc';
const CHOICE_KEY = 'stembeat.server';
let kind: ServerKind = CLOUD_URL ? 'cloud' : 'pc';

/** The server every request goes to right now. */
export function apiUrl(): string {
  return (kind === 'cloud' ? CLOUD_URL : PC_URL) ?? CLOUD_URL ?? PC_URL ?? 'http://localhost:8000';
}

export function serverKind(): ServerKind {
  return kind === 'cloud' && CLOUD_URL ? 'cloud' : 'pc';
}

/** Current Bearer token for synchronous native media source construction. */
export function authHeadersSync(): Record<string, string> {
  const token = getCurrentAccessToken();
  return token ? { Authorization: 'Bearer ' + token } : {};
}

/** An answer from the server that is not OK, with its HTTP status (404: the server lost the job). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** The server's own (Russian) text, for checks; `message` is in the interface language. */
    readonly raw: string = message,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const SIGN_IN_NEEDED = 'Чтобы разделять треки в облаке, войди в аккаунт: это бесплатно.';

/**
 * Fetch a fresh session before protected API operations; never put access tokens in URLs.
 * A guest gets an anonymous session on first use (Free plan, the server counts its quota).
 */
export async function authHeaders(): Promise<Record<string, string>> {
  if (__DEV__ && serverKind() === 'pc') return authHeadersSync();
  if (!supabase) throw new ApiError(401, tr(SIGN_IN_NEEDED), SIGN_IN_NEEDED);
  const { data } = await supabase.auth.getSession();
  let token = data.session?.access_token ?? getCurrentAccessToken();
  if (!token && (await ensureServerSession()) === 'ok') token = getCurrentAccessToken();
  if (!token) throw new ApiError(401, tr(SIGN_IN_NEEDED), SIGN_IN_NEEDED);
  return { Authorization: 'Bearer ' + token };
}

/** Authenticated wrapper for requests to the processing API. */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = { ...await authHeaders(), ...(init.headers as Record<string, string> | undefined) };
  return fetch(apiUrl() + path, { ...init, headers });
}

/** Both servers exist only in development with the cloud configured: then «Проверка» offers a switch. */
export const canChooseServer = !!CLOUD_URL && !!PC_URL;

export async function chooseServer(next: ServerKind): Promise<void> {
  kind = next;
  await AsyncStorage.setItem(CHOICE_KEY, next).catch(() => {});
}

/** Restores the remembered choice. Call once at start, before the first request. */
export async function loadServerChoice(): Promise<void> {
  if (!canChooseServer) return;
  const saved = await AsyncStorage.getItem(CHOICE_KEY).catch(() => null);
  if (saved === 'cloud' || saved === 'pc') kind = saved;
}

/** What to tell the user when the server does not answer, depending on which one it is. */
export function serverHint(): string {
  return serverKind() === 'cloud'
    ? tr('Проверь интернет на телефоне. Если интернет есть, облачный сервер мог просыпаться: попробуй ещё раз через минуту.')
    : tr('Проверь, что на компьютере открыто окно start-server.bat, а телефон и компьютер в одной Wi-Fi сети.')
}

/** A sleeping cloud server takes a few seconds to wake up; the PC answers at once or not at all. */
const wakeTimeout = () => (serverKind() === 'cloud' ? 25000 : 6000);

export type Probe = { ok: true } | { ok: false; reason: string };

/** Asks the separation server whether it is there, and says in plain words why not. */
export async function serverProbe(timeoutMs = wakeTimeout()): Promise<Probe> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  try {
    const res = await fetch(`${apiUrl()}/health`, { signal: ctrl.signal });
    if (res.ok) return { ok: true };
    return { ok: false, reason: tr('по адресу отвечает другая программа (код {status})', { status: res.status }) };
  } catch (e) {
    if (timedOut) return { ok: false, reason: tr('нет ответа за {0} секунд', { 0: Math.round(timeoutMs / 1000) }) };
    return { ok: false, reason: tr('соединение не установлено ({0})', { 0: (e as Error)?.message ?? tr('неизвестная ошибка') }) };
  } finally {
    clearTimeout(timer);
  }
}

/** True when the separation server answers. Without it new tracks run as a demo. */
export async function serverAvailable(timeoutMs = wakeTimeout()): Promise<boolean> {
  return (await serverProbe(timeoutMs)).ok;
}

export type JobStatus = 'queued' | 'running' | 'done' | 'failed';

export type JobInfo = {
  id: string;
  status: JobStatus;
  progress: number; // 0..1
  stage: string; // human-readable, Russian
  stems_ready: StemId[];
  bpm: number | null;
  /** First beat, seconds into the track (mod one beat), for the metronome, loop and glow. */
  beat_offset?: number | null;
  key: string | null;
  duration: number | null; // seconds
  error: string | null;
  /** How it was split (older servers do not say). */
  quality?: SplitQuality;
};

export type UploadFile = { uri: string; name: string; mimeType?: string | null };

export async function createJob(file: UploadFile, quality: SplitQuality = DEFAULT_QUALITY): Promise<JobInfo> {
  // A PC server that was not restarted since the update ignores the field and splits as before.
  const res = await postFile('/jobs', file, { quality });
  if (!res.ok) throw await apiError(res);
  return res.json();
}

/** Uploads one local file as multipart field `file`, plus plain text `fields`. */
export async function postFile(path: string, file: UploadFile, fields: Record<string, string> = {}): Promise<Response> {
  const type = file.mimeType ?? 'audio/mpeg';
  if (Platform.OS === 'web') {
    const body = new FormData();
    for (const [k, v] of Object.entries(fields)) body.append(k, v);
    body.append('file', { uri: file.uri, name: file.name, type } as unknown as Blob);
    return fetch(apiUrl() + path, { method: 'POST', body, headers: await authHeaders() });
  }
  // Native upload straight from the file: the bytes never enter JavaScript, so a long WAV or a
  // video cannot run the app out of memory (a crash on upload showed as a black screen, 2026-11-25).
  try {
    const res = await uploadAsync(`${apiUrl()}${path}`, file.uri, {
      httpMethod: 'POST',
      uploadType: FileSystemUploadType.MULTIPART,
      fieldName: 'file',
      mimeType: type,
      parameters: fields,
      headers: await authHeaders(),
      sessionType: FileSystemSessionType.FOREGROUND,
    });
    return new Response(res.body, { status: res.status, headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    // Not available: build the body in JavaScript as before, but only for small files. A big one
    // copied into JavaScript twice ran the phone out of memory and closed the app.
    const size = (() => {
      try {
        return new File(file.uri).size ?? 0;
      } catch {
        return 0;
      }
    })();
    if (size > 25 * 1024 * 1024) throw new Error(tr('Не удалось отправить файл: {0}', { 0: (e as Error)?.message ?? tr('ошибка загрузки') }));
  }
  // Expo's fetch refuses React Native's { uri } form parts ("Unsupported FormDataPart
  // implementation"), so the multipart body is built here from the file's bytes.
  const boundary = `----StemBeat${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  const bytes = await new File(file.uri).bytes();
  const enc = new TextEncoder();
  const name = encodeURIComponent(file.name.replace(/[\\/]/g, '_'));
  const parts = Object.entries(fields)
    .map(([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)
    .join('');
  const head = enc.encode(
    `${parts}--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`,
  );
  const tail = enc.encode(`\r\n--${boundary}--\r\n`);
  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head, 0);
  body.set(bytes, head.length);
  body.set(tail, head.length + bytes.length);
  return fetch(`${apiUrl()}${path}`, {
    method: 'POST',
    headers: { ...(await authHeaders()), 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    body,
  });
}

export async function getJob(id: string): Promise<JobInfo> {
  const res = await apiFetch(`/jobs/${id}`);
  if (!res.ok) throw await apiError(res);
  return res.json();
}

/** Whether the server still has a split track: 'gone' when it answers that it does not. */
export async function jobState(id: string, timeoutMs = serverKind() === 'cloud' ? 20000 : 4000): Promise<'ok' | 'gone' | 'offline'> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await apiFetch(`/jobs/${id}`, { signal: ctrl.signal });
    return res.ok ? 'ok' : res.status === 404 ? 'gone' : 'offline';
  } catch {
    return 'offline';
  } finally {
    clearTimeout(timer);
  }
}

export async function cancelJob(id: string): Promise<void> {
  const res = await apiFetch(`/jobs/${id}`, { method: 'DELETE' });
  if (!res.ok) throw await apiError(res);
}

/** A stem as the server has it, or rendered with Тон/Эффекты when `color` is set (see colorQuery). */
export function stemUrl(jobId: string, stemId: StemId, color = '') {
  return `${apiUrl()}/jobs/${jobId}/stems/${stemId}.mp3${color ? `?${color}` : ''}`;
}

async function apiError(res: Response) {
  const raw = await errorText(res.clone(), true);
  return new ApiError(res.status, trServer(raw), raw);
}

/** The server's message in the interface language; `raw` keeps the server's own (Russian) text for checks. */
export async function errorText(res: Response, raw = false) {
  try {
    const data = await res.json();
    return typeof data?.detail === 'string' ? (raw ? data.detail : trServer(data.detail)) : tr('Ошибка сервера ({status})', { status: res.status });
  } catch {
    return tr('Ошибка сервера ({status})', { status: res.status });
  }
}
