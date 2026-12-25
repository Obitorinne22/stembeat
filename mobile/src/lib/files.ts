// Local files: the user's original track (so demo tracks can play) and saved mixes (export).
// Only file names are stored in the track: the app's documents folder path can change between launches.
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { STEM_ORDER } from '@/theme';
import { apiFetch } from './api';
import { useAuth } from './auth';
import { presetById } from './presets';
import { effectiveMix, toolsOf, type Track, type TrackExport } from './store';
import { exportFx } from './tools';
import { tr, trServer } from '@/lib/i18n';

export const dir = (name: 'sources' | 'exports' | 'covers' | 'takes') => {
  const d = new Directory(Paths.document, name);
  if (!d.exists) d.create({ intermediates: true });
  return d;
};

const extOf = (name: string) => (/\.[a-z0-9]{2,5}$/i.exec(name)?.[0] ?? '.mp3').toLowerCase();

/** Copy the picked file into the app so it survives cache cleanup. Returns the stored file name. */
export function keepSource(uri: string, originalName: string): string | undefined {
  try {
    const name = `${Date.now().toString(36)}${extOf(originalName)}`;
    new File(uri).copySync(new File(dir('sources'), name));
    return name;
  } catch {
    return undefined;
  }
}

export function sourceUri(t: Pick<Track, 'sourceFile'>): string | null {
  if (!t.sourceFile) return null;
  const f = new File(Paths.document, 'sources', t.sourceFile);
  return f.exists ? f.uri : null;
}

/** Copy a picked cover into the app. Returns the stored file name. */
export function keepCover(uri: string): string | undefined {
  try {
    const name = `${Date.now().toString(36)}.jpg`;
    new File(uri).copySync(new File(dir('covers'), name));
    return name;
  } catch {
    return undefined;
  }
}

/** Delete a stored cover file (a replaced cover, or a picked one the user did not keep). */
export function dropCover(name: string | undefined) {
  if (!name) return;
  try {
    const f = new File(Paths.document, 'covers', name);
    if (f.exists) f.delete();
  } catch {
    // Already gone.
  }
}

export function coverUri(t: Pick<Track, 'cover'>): string | null {
  if (!t.cover) return null;
  try {
    const f = new File(Paths.document, 'covers', t.cover);
    return f.exists ? f.uri : null;
  } catch {
    return null;
  }
}

export function exportUri(e: TrackExport): string | null {
  try {
    const f = new File(Paths.document, 'exports', e.file);
    return f.exists ? f.uri : null;
  } catch {
    return null;
  }
}

export function deleteTrackFiles(t: Track) {
  const files = [
    t.sourceFile ? new File(Paths.document, 'sources', t.sourceFile) : null,
    t.cover ? new File(Paths.document, 'covers', t.cover) : null,
    ...(t.exports ?? []).map((e) => new File(Paths.document, 'exports', e.file)),
    ...(t.takes ?? []).map((k) => new File(Paths.document, 'takes', k.file)),
  ];
  files.forEach((f) => {
    try {
      if (f?.exists) f.delete();
    } catch {
      // Already gone.
    }
  });
}

export const safeName = (s: string) =>
  s
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .trim()
    .slice(0, 60) || 'Hella Sound';

/**
 * Render the current mix to a file. With the server: the stems are mixed there at the user's volumes.
 * Demo (no server): the original file is saved as is.
 */
export async function renderMix(t: Track, format: 'mp3' | 'wav'): Promise<TrackExport> {
  const label = t.preset ? presetById(t.preset).label : tr('Свой микс');
  const author = useAuth.getState().profile?.username;
  const base = `${author ? `${safeName(author)} - ` : ''}${safeName(t.title)} (${label})`;

  if (t.demo || !t.jobId) {
    const src = sourceUri(t);
    if (!src) throw new Error(tr('Исходный файл не найден на телефоне'));
    const ext = extOf(t.sourceName).slice(1);
    const file = new File(dir('exports'), `${base} ${Date.now().toString(36)}.${ext}`);
    new File(src).copySync(file);
    return { file: file.name, format: ext === 'wav' ? 'wav' : 'mp3', at: Date.now(), label: tr('Оригинал') };
  }

  const mix = effectiveMix(t);
  const volumes = Object.fromEntries(STEM_ORDER.map((s) => [s, mix[s]]));
  const res = await apiFetch(`/jobs/${t.jobId}/mix`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ volumes, format, fx: exportFx(toolsOf(t)) }),
  });
  if (!res.ok) {
    let msg = tr('Ошибка сервера ({status})', { status: res.status });
    try {
      const data = await res.json();
      if (typeof data?.detail === 'string') msg = trServer(data.detail);
    } catch {
      // keep the generic message
    }
    throw new Error(msg);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  const file = new File(dir('exports'), `${base} ${Date.now().toString(36)}.${format}`);
  await file.write(bytes);
  return { file: file.name, format, at: Date.now(), label };
}

const SHARE: Record<TrackExport['format'], { mimeType: string; UTI: string; title: string }> = {
  mp3: { mimeType: 'audio/mpeg', UTI: 'public.mp3', get title() { return tr('Сохранить трек'); } },
  wav: { mimeType: 'audio/wav', UTI: 'com.microsoft.waveform-audio', get title() { return tr('Сохранить трек'); } },
  m4a: { mimeType: 'audio/mp4', UTI: 'public.mpeg-4-audio', get title() { return tr('Сохранить сет'); } },
  mp4: { mimeType: 'video/mp4', UTI: 'public.mpeg-4', get title() { return tr('Поделиться видео'); } },
};

/** Open the system share sheet: «Сохранить в Файлы», AirDrop, Telegram, TikTok… */
export async function shareFile(uri: string, format: TrackExport['format']) {
  if (!(await Sharing.isAvailableAsync())) throw new Error(tr('На этом устройстве нельзя поделиться файлом'));
  const k = SHARE[format] ?? SHARE.mp3;
  await Sharing.shareAsync(uri, { mimeType: k.mimeType, UTI: k.UTI, dialogTitle: k.title });
}
