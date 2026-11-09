// Client for the StemBeat backend (FastAPI + Demucs). See backend/README.md for the endpoints.
import type { StemId } from '@/theme';

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8000';

export type JobStatus = 'queued' | 'running' | 'done' | 'failed';

export type JobInfo = {
  id: string;
  status: JobStatus;
  progress: number; // 0..1
  stage: string; // human-readable, Russian
  stems_ready: StemId[];
  bpm: number | null;
  key: string | null;
  duration: number | null; // seconds
  error: string | null;
};

export type UploadFile = { uri: string; name: string; mimeType?: string | null };

export async function createJob(file: UploadFile): Promise<JobInfo> {
  const body = new FormData();
  // React Native's FormData accepts { uri, name, type } objects for files.
  body.append('file', { uri: file.uri, name: file.name, type: file.mimeType ?? 'audio/mpeg' } as unknown as Blob);
  const res = await fetch(`${API_URL}/jobs`, { method: 'POST', body });
  if (!res.ok) throw new Error(await errorText(res));
  return res.json();
}

export async function getJob(id: string): Promise<JobInfo> {
  const res = await fetch(`${API_URL}/jobs/${id}`);
  if (!res.ok) throw new Error(await errorText(res));
  return res.json();
}

export async function cancelJob(id: string): Promise<void> {
  await fetch(`${API_URL}/jobs/${id}`, { method: 'DELETE' });
}

export function stemUrl(jobId: string, stemId: StemId) {
  return `${API_URL}/jobs/${jobId}/stems/${stemId}.mp3`;
}

async function errorText(res: Response) {
  try {
    const data = await res.json();
    return typeof data?.detail === 'string' ? data.detail : `Ошибка сервера (${res.status})`;
  } catch {
    return `Ошибка сервера (${res.status})`;
  }
}
