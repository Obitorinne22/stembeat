import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { ActionSheetIOS, Alert, Platform } from 'react-native';

import { apiUrl, serverHint, serverKind, serverProbe, SIGN_IN_NEEDED, type UploadFile } from './api';
import { hasServerSession, signOut } from './auth';
import { keepCover, keepSource } from './files';
import { splitPlain, startProcessing, titleFromFile } from './jobs';
import { canSplitLocally, splitOnPhone, type LocalModel } from './localSplit';
import { say } from './notice';
import { logUpload, requirePro, uploadsLeft } from './pro';
import type { PresetId } from './presets';
import { useStore, type Track } from './store';
import { locale, tr } from '@/lib/i18n';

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
  // The cloud needs a session. If it is gone, say so before the file picker opens, so nobody picks
  // a song only to be told afterwards to sign in.
  if (serverKind() === 'cloud' && !(await hasServerSession())) {
    askSignIn();
    return;
  }
  const from = await askSource();
  if (!from) return;
  const file = from === 'gallery' ? await pickVideo() : await pickFile();
  if (!file) return;
  if (file.size && file.size > (file.video ? MAX_VIDEO_BYTES : MAX_BYTES)) {
    Alert.alert(
      file.video ? tr('Видео слишком большое') : tr('Файл слишком большой'),
      file.video
        ? tr('Выбери видео до 200 МБ: обрежь его в «Фото» или возьми кусок покороче.')
        : tr('Загрузи трек до 60 МБ: MP3, M4A или WAV.'),
    );
    return;
  }
  if (file.seconds && file.seconds > MAX_SECONDS) {
    Alert.alert(tr('Слишком длинное видео'), tr('Сейчас можно разделить до 10 минут. Обрежь видео в «Фото» и выбери снова.'));
    return;
  }
  // Without the server nothing is split, and nothing pretends to be (no demo «Готово» any more):
  // the user can check again or come back later.
  for (let probe = await serverProbe(); !probe.ok; probe = await serverProbe()) {
    if ((await askNoServer(probe.reason)) === 'cancel') return;
  }
  const cover = file.video ? await videoCover(file.uri) : undefined;
  const id = await startProcessing({ uri: file.uri, name: file.name, mimeType: file.mimeType }, preset, cover, { serverOk: true });
  logUpload();
  if (open) router.push({ pathname: '/processing/[id]', params: { id } });
  return id;
}

/**
 * «+» (2026-12-25, user: «изначально у нас будет просто плеер»): add the user's own audio or video to
 * Медиатека to listen to, with no server, no limit and no waiting. What plays goes on playing and the
 * new track does not start by itself (user, 2026-12-25): it is in the list, and a line says so.
 */
export async function pickAndImport(): Promise<string | undefined> {
  const from = await askSource('import');
  if (!from) return;
  const file = from === 'gallery' ? await pickVideo() : await pickFile();
  if (!file) return;
  const sourceFile = keepSource(file.uri, file.name);
  if (!sourceFile) {
    Alert.alert(tr('Не получилось добавить'), tr('Файл не сохранился в приложении. Попробуй выбрать его ещё раз.'));
    return;
  }
  const cover = file.video ? await videoCover(file.uri) : undefined;
  const { addTrack, updateTrack } = useStore.getState();
  const track = addTrack({ title: titleFromFile(file.name), sourceName: file.name, demo: false, sourceFile, plain: true });
  if (cover) updateTrack(track.id, { cover });
  say(tr('Добавлено в Медиатеку'));
  return track.id;
}

/**
 * The player's «Разделить на дорожки»: the same checks as an upload to split (Free limit, a session
 * for the cloud, the server answering), then the track goes to the server and the progress opens.
 * Returns false when the user stopped at one of the checks.
 */
export async function splitFromPlayer(track: Track): Promise<boolean> {
  // A build that can split in the phone asks where first (trial, 2026-12-26): in the phone the file
  // stays here; the server is said out loud, since the file then leaves the phone.
  if (canSplitLocally('scnet')) {
    const where = await askWhereToSplit();
    if (!where) return false;
    if (where !== 'server') {
      startLocalSplit(track, where);
      return true;
    }
  }
  if (uploadsLeft() <= 0 && !requirePro('limit')) return false;
  if (serverKind() === 'cloud' && !(await hasServerSession())) {
    askSignIn();
    return false;
  }
  for (let probe = await serverProbe(); !probe.ok; probe = await serverProbe()) {
    if ((await askNoServer(probe.reason)) === 'cancel') return false;
  }
  splitPlain(track.id);
  logUpload();
  router.push({ pathname: '/processing/[id]', params: { id: track.id } });
  return true;
}

/** Where the track is: a file (audio or video, from «Файлы») or a video from the photo gallery. */
function askSource(kind: 'split' | 'import' = 'split'): Promise<Source | null> {
  if (Platform.OS === 'web') return Promise.resolve('files');
  const files = tr('Аудио или видео из «Файлов»');
  const gallery = tr('Видео из галереи');
  const message =
    kind === 'import'
      ? tr('Трек появится в Медиатеке. Из видео возьмём только звук')
      : tr('Из видео возьмём только звук и разделим его на дорожки');
  return new Promise((resolve) => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: tr('Откуда взять трек?'),
          message,
          options: [files, gallery, tr('Отмена')],
          cancelButtonIndex: 2,
        },
        (i) => resolve(i === 0 ? 'files' : i === 1 ? 'gallery' : null),
      );
      return;
    }
    Alert.alert(
      tr('Откуда взять трек?'),
      message,
      [
        { text: files, onPress: () => resolve('files') },
        { text: gallery, onPress: () => resolve('gallery') },
        { text: tr('Отмена'), style: 'cancel', onPress: () => resolve(null) },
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
  const name = a.fileName && VIDEO_EXT.test(a.fileName) ? a.fileName : tr('Видео {0}{ext}', { 0: new Date().toLocaleDateString(locale()), ext });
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

function askSignIn() {
  if (Platform.OS === 'web') return;
  Alert.alert(tr('Нужен аккаунт'), tr(SIGN_IN_NEEDED), [
    { text: tr('Войти'), onPress: () => void signOut() },
    { text: tr('Отмена'), style: 'cancel' },
  ]);
}

function askNoServer(reason: string): Promise<'retry' | 'cancel'> {
  // Alerts do nothing in the web build: stop rather than loop.
  if (Platform.OS === 'web') return Promise.resolve('cancel');
  return new Promise((resolve) => {
    Alert.alert(
      tr('Сервер не отвечает'),
      __DEV__
        ? tr('Адрес {0}: {reason}. {2}', { 0: apiUrl(), reason, 2: serverHint() })
        : tr('Сейчас не получается разделить трек. Проверь интернет и попробуй ещё раз через минуту.'),
      [
        { text: tr('Проверить ещё раз'), onPress: () => resolve('retry') },
        { text: tr('Отмена'), style: 'cancel', onPress: () => resolve('cancel') },
      ],
      { cancelable: true, onDismiss: () => resolve('cancel') },
    );
  });
}

type Where = LocalModel | 'server';

/** «Где разделить?»: in the phone (fast or best) or on the server, which takes the file. */
function askWhereToSplit(): Promise<Where | null> {
  const opts: { label: string; value: Where }[] = [
    { label: tr('В телефоне · быстро'), value: 'scnet' },
    ...(canSplitLocally('scnet-large') ? [{ label: tr('В телефоне · качество'), value: 'scnet-large' as const }] : []),
    { label: tr('На сервере'), value: 'server' },
  ];
  const title = tr('Где разделить?');
  const message = tr('В телефоне файл никуда не уходит. На сервере быстрее на слабом телефоне, но файл отправится туда');
  return new Promise((resolve) => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { title, message, options: [...opts.map((o) => o.label), tr('Отмена')], cancelButtonIndex: opts.length },
        (i) => resolve(i < opts.length ? opts[i].value : null),
      );
      return;
    }
    Alert.alert(title, message, [
      ...opts.map((o) => ({ text: o.label, onPress: () => resolve(o.value) })),
      { text: tr('Отмена'), style: 'cancel' as const, onPress: () => resolve(null) },
    ], { cancelable: true, onDismiss: () => resolve(null) });
  });
}

/** Splits in the phone; the progress screen follows it, and the time it took is said at the end. */
function startLocalSplit(track: Track, model: LocalModel) {
  router.push({ pathname: '/processing/[id]', params: { id: track.id } });
  void splitOnPhone(track.id, { model }).then((r) => {
    if (!r) return;
    Alert.alert(
      tr('Разделено в телефоне'),
      tr('За {0} (трек {1}). Файл никуда не отправлялся.', { 0: spoken(r.seconds), 1: spoken(r.duration) }),
    );
  });
}

const spoken = (sec: number) => {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m ? tr('{0} мин {1} с', { 0: m, 1: s }) : tr('{0} с', { 0: s });
};
