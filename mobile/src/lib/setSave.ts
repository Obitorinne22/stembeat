// A recorded DJ set lands in Медиатека: a track whose source is the set's sound, with the sound and
// the screen video as saved files (Готовые). From there it can go to «Сцена» as a DJ-сет with its
// tracklist, or the video can be shared to TikTok / Reels.
import { File } from 'expo-file-system';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import type { SetRecording } from '../../modules/set-recorder';
import { dir, exportUri, shareFile } from './files';
import { clock, tracklistText, type TracklistItem } from './scene';
import { useStore, type TrackExport } from './store';
import { tr } from '@/lib/i18n';

export type SetTrackItem = { title: string; at: number };

const pad = (n: number) => String(n).padStart(2, '0');
export function setTitle(at: number) {
  const d = new Date(at);
  return tr('DJ-сет {0}.{1}, {2}:{3}', { 0: pad(d.getDate()), 1: pad(d.getMonth() + 1), 2: pad(d.getHours()), 3: pad(d.getMinutes()) });
}

/** «Artist - Title» lines with timestamps for the publish screen. */
export function setTracklist(items: SetTrackItem[]): string {
  const list: TracklistItem[] = items.map((t) => {
    const [artist, ...rest] = t.title.split(' - ');
    return rest.length ? { at: t.at, artist: artist.trim(), title: rest.join(' - ').trim() } : { at: t.at, artist: '', title: t.title };
  });
  return tracklistText(list);
}

function move(uri: string, folder: 'sources' | 'exports', name: string): string | null {
  try {
    const from = new File(uri);
    if (!from.exists) return null;
    const to = new File(dir(folder), name);
    from.copySync(to);
    try {
      from.delete();
    } catch {
      // A temporary file: the system clears it anyway.
    }
    return to.name;
  } catch {
    return null;
  }
}

export type SavedSet = { trackId: string; audio: TrackExport | null; video: TrackExport | null; tracklist: string };

export function saveSet(rec: SetRecording, startedAt: number, items: SetTrackItem[]): SavedSet | null {
  const title = setTitle(startedAt);
  const stamp = startedAt.toString(36);
  const store = useStore.getState();
  // The sound is the track's source (it plays in the Studio player); a copy is the saved file.
  const sourceFile = rec.audio ? move(rec.audio, 'sources', `set-${stamp}.m4a`) : null;
  if (!sourceFile && !rec.video) return null;
  const track = store.addTrack({ title, sourceName: `${title}.m4a`, demo: true, sourceFile: sourceFile ?? undefined });
  store.updateTrack(track.id, {
    status: 'done',
    progress: 1,
    stage: tr('Готово'),
    duration: rec.duration || null,
  });

  let audio: TrackExport | null = null;
  if (sourceFile) {
    try {
      const copy = new File(dir('exports'), `${title.replace(/[:,]/g, '')} ${stamp}.m4a`);
      new File(dir('sources'), sourceFile).copySync(copy);
      audio = { file: copy.name, format: 'm4a', at: Date.now(), label: tr('DJ-сет') };
    } catch {
      audio = null;
    }
  }
  const videoFile = rec.video ? move(rec.video, 'exports', `${title.replace(/[:,]/g, '')} ${stamp}.mp4`) : null;
  const video: TrackExport | null = videoFile ? { file: videoFile, format: 'mp4', at: Date.now(), label: tr('DJ-сет · видео') } : null;
  // Newest first in Готовые: the video above the sound.
  if (audio) store.addExport(track.id, audio);
  if (video) store.addExport(track.id, video);
  return { trackId: track.id, audio, video, tracklist: setTracklist(items) };
}

/** What to do with the set right after «Стоп». */
export function offerSet(s: SavedSet, length: number) {
  const buttons: { text: string; onPress?: () => void; style?: 'cancel' }[] = [];
  if (s.video) {
    const v = s.video;
    buttons.push({
      text: tr('Видео в TikTok / Reels'),
      onPress: () => {
        const uri = exportUri(v);
        if (uri) void shareFile(uri, 'mp4').catch(() => {});
      },
    });
  }
  if (s.audio) {
    const a = s.audio;
    buttons.push({
      text: tr('Выложить на Сцену'),
      onPress: () =>
        router.replace({ pathname: '/publish/[id]', params: { id: s.trackId, file: a.file, kind: 'set', tracklist: s.tracklist } }),
    });
  }
  buttons.push({ text: tr('Готово'), style: 'cancel' });
  Alert.alert(
    tr('Сет сохранён'),
    tr('{0}{1}. Он в Медиатеке → Готовые: оттуда можно выложить на Сцену или поделиться.', { 0: clock(length), 1: s.audio ? '' : tr(', без звука') }),
    buttons,
  );
}
