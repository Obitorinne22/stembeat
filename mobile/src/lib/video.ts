// «Видео для TikTok / Reels»: the server draws a vertical 1080x1920 clip of the spinning record to the
// user's current mix (title, cover, BPM, StemBeat mark), the phone downloads it and opens the share
// sheet, where iOS offers «Сохранить видео», TikTok, Instagram, Telegram…
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { STEM_ORDER } from '@/theme';
import { apiFetch, errorText } from './api';
import { useAuth } from './auth';
import { isPro } from './pro';
import { coverUri, safeName } from './files';
import { presetById } from './presets';
import { effectiveMix, toolsOf, type Track } from './store';
import { exportFx } from './tools';
import { tr } from '@/lib/i18n';

export const VIDEO_LENGTHS = [15, 30, 60] as const;
export type VideoLength = (typeof VIDEO_LENGTHS)[number];

export type VideoJob = { id: string; status: 'queued' | 'running' | 'done' | 'failed'; progress: number; error: string | null };

const mimeOf = (uri: string) => (/\.png$/i.test(uri) ? 'image/png' : /\.webp$/i.test(uri) ? 'image/webp' : 'image/jpeg');

/** Multipart body by hand: Expo's fetch refuses React Native's { uri } form parts (see api.postFile). */
async function multipart(fields: Record<string, string>, file?: { field: string; uri: string; name: string; type: string }) {
  if (Platform.OS === 'web') {
    const body = new FormData();
    Object.entries(fields).forEach(([k, v]) => body.append(k, v));
    if (file) body.append(file.field, await (await fetch(file.uri)).blob(), file.name);
    return { body, headers: {} as Record<string, string> };
  }
  const boundary = `----StemBeat${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  for (const [k, v] of Object.entries(fields)) {
    chunks.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  if (file) {
    chunks.push(
      enc.encode(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`,
      ),
    );
    chunks.push(await new File(file.uri).bytes());
    chunks.push(enc.encode('\r\n'));
  }
  chunks.push(enc.encode(`--${boundary}--\r\n`));
  const body = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    body.set(c, at);
    at += c.length;
  }
  return { body, headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` } };
}

/** Starts the render on the server. `start` is in seconds of the track. */
export async function startVideo(t: Track, opts: { start: number; length: VideoLength }): Promise<VideoJob> {
  if (t.demo || !t.jobId) throw new Error(tr('Видео собирается на сервере: сначала раздели трек.'));
  const mix = effectiveMix(t);
  const options = {
    volumes: Object.fromEntries(STEM_ORDER.map((s) => [s, mix[s]])),
    fx: exportFx(toolsOf(t)),
    start: Math.max(0, opts.start),
    length: opts.length,
    title: t.title,
    label: t.preset ? presetById(t.preset).label : tr('Свой микс'),
    author: useAuth.getState().profile?.username ?? null,
    // Free videos carry the HELLA SOUND mark; Pro ones go clean.
    wordmark: !isPro(),
  };
  const fields = { options: JSON.stringify(options) };
  const cover = coverUri(t);
  let req;
  try {
    req = await multipart(fields, cover ? { field: 'cover', uri: cover, name: 'cover', type: mimeOf(cover) } : undefined);
  } catch {
    req = await multipart(fields); // the cover could not be read: the video shows the stem label instead
  }
  const res = await apiFetch(`/jobs/${t.jobId}/video`, { method: 'POST', headers: req.headers, body: req.body as BodyInit });
  if (!res.ok) throw new Error(await errorText(res));
  return res.json();
}

export async function videoStatus(id: string): Promise<VideoJob> {
  const res = await apiFetch(`/videos/${id}`);
  if (!res.ok) throw new Error(await errorText(res));
  return res.json();
}

/** Downloads the finished video next to the app's other temporary files. Returns its uri. */
export async function downloadVideo(id: string, t: Track): Promise<string> {
  const res = await apiFetch(`/videos/${id}.mp4`);
  if (!res.ok) throw new Error(await errorText(res));
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (Platform.OS === 'web') return URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }));
  const folder = new Directory(Paths.cache, 'videos');
  if (!folder.exists) folder.create({ intermediates: true });
  // Only the newest few stay: a minute of video is ~15 MB.
  const old = folder.list().filter((f): f is File => f instanceof File);
  old.slice(0, Math.max(0, old.length - 3)).forEach((f) => {
    try {
      f.delete();
    } catch {
      // still open in the share sheet: deleted next time
    }
  });
  const file = new File(folder, `${safeName(t.title)} Hella Sound ${Date.now().toString(36)}.mp4`);
  await file.write(bytes);
  return file.uri;
}

/** Share sheet: «Сохранить видео», TikTok, Instagram, Telegram… */
export async function shareVideo(uri: string) {
  if (!(await Sharing.isAvailableAsync())) throw new Error(tr('На этом устройстве нельзя поделиться файлом'));
  await Sharing.shareAsync(uri, { mimeType: 'video/mp4', UTI: 'public.mpeg-4', dialogTitle: tr('Видео для TikTok и Reels') });
}
