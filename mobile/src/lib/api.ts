// Client for the StemBeat backend (FastAPI + Demucs). See backend/README.md for the endpoints.
import Constants from 'expo-constants';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import type { StemId } from '@/theme';

// EXPO_PUBLIC_API_URL wins. In development the server is looked for on the same computer that runs
// `npx expo start` (port 8000), so starting the backend there is enough: no settings to edit.
const devHost = __DEV__ ? Constants.expoConfig?.hostUri?.split(':')[0] : undefined;
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? (devHost ? `http://${devHost}:8000` : 'http://localhost:8000');

export type Probe = { ok: true } | { ok: false; reason: string };

/** Asks the separation server whether it is there, and says in plain words why not. */
export async function serverProbe(timeoutMs = 6000): Promise<Probe> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  try {
    const res = await fetch(`${API_URL}/health`, { signal: ctrl.signal });
    if (res.ok) return { ok: true };
    return { ok: false, reason: `по адресу отвечает другая программа (код ${res.status})` };
  } catch (e) {
    if (timedOut) return { ok: false, reason: `нет ответа за ${Math.round(timeoutMs / 1000)} секунд` };
    return { ok: false, reason: `соединение не установлено (${(e as Error)?.message ?? 'неизвестная ошибка'})` };
  } finally {
    clearTimeout(timer);
  }
}

/** True when the separation server answers. Without it new tracks run as a demo. */
export async function serverAvailable(timeoutMs = 6000): Promise<boolean> {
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
};

export type UploadFile = { uri: string; name: string; mimeType?: string | null };

export async function createJob(file: UploadFile): Promise<JobInfo> {
  const res = await postFile('/jobs', file);
  if (!res.ok) throw new Error(await errorText(res));
  return res.json();
}

/** Uploads one local file as multipart field `file`. */
export async function postFile(path: string, file: UploadFile): Promise<Response> {
  const type = file.mimeType ?? 'audio/mpeg';
  if (Platform.OS === 'web') {
    const body = new FormData();
    body.append('file', { uri: file.uri, name: file.name, type } as unknown as Blob);
    return fetch(`${API_URL}${path}`, { method: 'POST', body });
  }
  // Expo's fetch refuses React Native's { uri } form parts ("Unsupported FormDataPart
  // implementation"), so the multipart body is built here from the file's bytes.
  const boundary = `----StemBeat${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  const bytes = await new File(file.uri).bytes();
  const enc = new TextEncoder();
  const name = encodeURIComponent(file.name.replace(/[\\/]/g, '_'));
  const head = enc.encode(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`,
  );
  const tail = enc.encode(`\r\n--${boundary}--\r\n`);
  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head, 0);
  body.set(bytes, head.length);
  body.set(tail, head.length + bytes.length);
  return fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    body,
  });
}

export async function getJob(id: string): Promise<JobInfo> {
  const res = await fetch(`${API_URL}/jobs/${id}`);
  if (!res.ok) throw new Error(await errorText(res));
  return res.json();
}

/** Whether the server still has a split track: 'gone' when it answers that it does not. */
export async function jobState(id: string, timeoutMs = 4000): Promise<'ok' | 'gone' | 'offline'> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_URL}/jobs/${id}`, { signal: ctrl.signal });
    return res.ok ? 'ok' : 'gone';
  } catch {
    return 'offline';
  } finally {
    clearTimeout(timer);
  }
}

export async function cancelJob(id: string): Promise<void> {
  await fetch(`${API_URL}/jobs/${id}`, { method: 'DELETE' });
}

/** A stem as the server has it, or rendered with Тон/Эффекты when `color` is set (see colorQuery). */
export function stemUrl(jobId: string, stemId: StemId, color = '') {
  return `${API_URL}/jobs/${jobId}/stems/${stemId}.mp3${color ? `?${color}` : ''}`;
}

export async function errorText(res: Response) {
  try {
    const data = await res.json();
    return typeof data?.detail === 'string' ? data.detail : `Ошибка сервера (${res.status})`;
  } catch {
    return `Ошибка сервера (${res.status})`;
  }
}
