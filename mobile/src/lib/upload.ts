import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { ActionSheetIOS, Alert, Platform } from 'react-native';

import { apiUrl, serverHint, serverProbe, type UploadFile } from './api';
import { keepCover } from './files';
import { startProcessing } from './jobs';
import { logUpload, requirePro, uploadsLeft } from './pro';
import type { PresetId } from './presets';

const MAX_BYTES = 60 * 1024 * 1024; // ~6 min of WAV; MP3/M4A are far smaller.
// A video also carries the picture; only its sound is split (the server takes it out with ffmpeg).
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const MAX_SECONDS = 10 * 60; // the server's limit
const VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv|3gp|avi)$/i;

type Picked = UploadFile & { size?: number | null; video: boolean; seconds?: number | null };
type Source = 'files' | 'gallery';

/**
 * «+» and the goal cards: pick the user's own track (an audio file or a video), split it, open the
 * progress screen. `open: false` (the DJ console) stays on the current screen and returns the new
 * track's id instead.
 */
export async function pickAndProcess(preset: PresetId | null = null, { open = true }: { open?: boolean } = {}): Promise<string | undefined> {
  // Free: a few new tracks a week; the Pro screen explains when the next free one comes.
  if (uploadsLeft() <= 0 && !requirePro('limit')) return;
  const from = await askSource();
  if (!from) return;
  const file = from === 'gallery' ? await pickVideo() : await pickFile();
  if (!file) return;
  if (file.size && file.size > (file.video ? MAX_VIDEO_BYTES : MAX_BYTES)) {
    Alert.alert(
      file.video ? 'Видео слишком большое' : 'Файл слишком большой',
      file.video
        ? 'Выбери видео до 200 МБ: обрежь его в «Фото» или возьми кусок покороче.'
        : 'Загрузи трек до 60 МБ: MP3, M4A или WAV.',
    );
    return;
  }
  if (file.seconds && file.seconds > MAX_SECONDS) {
    Alert.alert('Слишком длинное видео', 'Сейчас можно разделить до 10 минут. Обрежь видео в «Фото» и выбери снова.');
    return;
  }
  // Without the server the track would open as a demo that only looks split (the original plays).
  // Say so plainly instead: the user thought splitting was broken (2026-11-11).
  let serverOk = false;
  for (let probe = await serverProbe(); ; probe = await serverProbe()) {
    if (probe.ok) {
      serverOk = true;
      break;
    }
    const choice = await askNoServer(probe.reason);
    if (choice === 'cancel') return;
    if (choice === 'demo') break;
  }
  const cover = file.video ? await videoCover(file.uri) : undefined;
  const id = await startProcessing({ uri: file.uri, name: file.name, mimeType: file.mimeType }, preset, cover, { serverOk, demo: !serverOk });
  logUpload();
  if (open) router.push({ pathname: '/processing/[id]', params: { id } });
  return id;
}

/** Where the track is: a file (audio or video, from «Файлы») or a video from the photo gallery. */
function askSource(): Promise<Source | null> {
  if (Platform.OS === 'web') return Promise.resolve('files');
  const files = 'Аудио или видео из «Файлов»';
  const gallery = 'Видео из галереи';
  return new Promise((resolve) => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: 'Откуда взять трек?',
          message: 'Из видео возьмём только звук и разделим его на дорожки',
          options: [files, gallery, 'Отмена'],
          cancelButtonIndex: 2,
        },
        (i) => resolve(i === 0 ? 'files' : i === 1 ? 'gallery' : null),
      );
      return;
    }
    Alert.alert(
      'Откуда взять трек?',
      'Из видео возьмём только звук и разделим его на дорожки',
      [
        { text: files, onPress: () => resolve('files') },
        { text: gallery, onPress: () => resolve('gallery') },
        { text: 'Отмена', style: 'cancel', onPress: () => resolve(null) },
      ],
      { cancelable: true, onDismiss: () => resolve(null) },
    );
  });
}

async function pickFile(): Promise<Picked | null> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ['audio/*', 'video/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  const f = res.canceled ? null : res.assets?.[0];
  if (!f) return null;
  const video = !!f.mimeType?.startsWith('video/') || VIDEO_EXT.test(f.name);
  return { uri: f.uri, name: f.name, mimeType: f.mimeType, size: f.size, video };
}

async function pickVideo(): Promise<Picked | null> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['videos'],
    allowsEditing: false,
    // iOS re-encodes the clip to 640×480: the sound stays stereo AAC, the file gets several times
    // smaller, so the upload to the server is quick and fits in the phone's memory.
    videoExportPreset: ImagePicker.VideoExportPreset.H264_640x480,
  });
  const a = res.canceled ? null : res.assets?.[0];
  if (!a) return null;
  const ext = /\.[a-z0-9]{2,4}$/i.exec(a.uri)?.[0] ?? '.mp4';
  const name = a.fileName && VIDEO_EXT.test(a.fileName) ? a.fileName : `Видео ${new Date().toLocaleDateString('ru-RU')}${ext}`;
  return {
    uri: a.uri,
    name: VIDEO_EXT.test(name) ? name : `${name.replace(/\.[^.]+$/, '')}${ext}`,
    mimeType: a.mimeType ?? (ext.toLowerCase() === '.mov' ? 'video/quicktime' : 'video/mp4'),
    size: a.fileSize,
    video: true,
    seconds: a.duration ? a.duration / 1000 : null,
  };
}

/** A frame from the video becomes the track's cover (vinyl label, library). */
async function videoCover(uri: string): Promise<string | undefined> {
  if (Platform.OS === 'web') return undefined;
  try {
    const { uri: frame } = await VideoThumbnails.getThumbnailAsync(uri, { time: 1000, quality: 0.8 });
    return keepCover(frame);
  } catch {
    return undefined;
  }
}

function askNoServer(reason: string): Promise<'retry' | 'demo' | 'cancel'> {
  // Alerts do nothing in the web build, so it keeps the old demo behaviour.
  if (Platform.OS === 'web') return Promise.resolve('demo');
  return new Promise((resolve) => {
    Alert.alert(
      'Сервер разделения не найден',
      `Приложение не видит сервер по адресу ${apiUrl()}: ${reason}. ${serverHint()} Без сервера трек не разделится на дорожки.`,
      [
        { text: 'Проверить ещё раз', onPress: () => resolve('retry') },
        { text: 'Открыть без разделения', onPress: () => resolve('demo') },
        { text: 'Отмена', style: 'cancel', onPress: () => resolve('cancel') },
      ],
      { cancelable: true, onDismiss: () => resolve('cancel') },
    );
  });
}
