// «Сохранить»: render the current mix to MP3 or WAV, keep it in Медиатека → Готовые, open the share sheet.
// The same menu leads to «Видео для TikTok» (app/video/[id]): the track screen's top row has no room for one more button.
import { router } from 'expo-router';
import { useState } from 'react';
import { ActionSheetIOS, Alert, Platform } from 'react-native';

import { renderMix, shareFile, exportUri } from '@/lib/files';
import { requirePro } from '@/lib/pro';
import { useStore, type Track } from '@/lib/store';
import { PillButton } from './ui';

type Choice = 'mp3' | 'wav' | 'video';

function askFormat(demo: boolean): Promise<Choice | null> {
  if (demo) return Promise.resolve('mp3');
  return new Promise((resolve) => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: 'Сохранить микс',
          options: ['MP3 (меньше весит)', 'WAV (без сжатия) · Pro', 'Видео для TikTok и Reels', 'Отмена'],
          cancelButtonIndex: 3,
        },
        (i) => resolve(i === 0 ? 'mp3' : i === 1 ? 'wav' : i === 2 ? 'video' : null),
      );
    } else {
      // Android shows at most three buttons: a tap outside the dialog cancels.
      Alert.alert(
        'Сохранить микс',
        'В каком формате?',
        [
          { text: 'Видео для TikTok', onPress: () => resolve('video') },
          { text: 'WAV · Pro', onPress: () => resolve('wav') },
          { text: 'MP3', onPress: () => resolve('mp3') },
        ],
        { cancelable: true, onDismiss: () => resolve(null) },
      );
    }
  });
}

export function SaveButton({ track }: { track: Track }) {
  const [busy, setBusy] = useState(false);
  const addExport = useStore((s) => s.addExport);

  const save = async () => {
    const format = await askFormat(track.demo);
    if (!format) return;
    if (format === 'video') return router.push({ pathname: '/video/[id]', params: { id: track.id } });
    if (format === 'wav' && !requirePro('wav')) return;
    setBusy(true);
    try {
      const e = await renderMix(track, format);
      addExport(track.id, e);
      const uri = exportUri(e);
      if (uri) await shareFile(uri, e.format);
    } catch (err) {
      Alert.alert('Не удалось сохранить', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PillButton
      label={busy ? 'Сохраняю…' : 'Сохранить'}
      variant="outline"
      small
      accessibilityLabel="Сохранить трек в файл"
      onPress={save}
      disabled={busy || track.status !== 'done'}
    />
  );
}
