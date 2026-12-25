// «Сохранить»: render the current mix to MP3 or WAV, keep it in Медиатека → Готовые, open the share sheet.
// The same menu leads to «Видео для TikTok» (app/video/[id]): the track screen's top row has no room for one more button.
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActionSheetIOS, Alert, Platform } from 'react-native';

import { renderMix, shareFile, exportUri } from '@/lib/files';
import { requirePro } from '@/lib/pro';
import { useStore, type Track } from '@/lib/store';
import { PillButton } from './ui';
import { tr } from '@/lib/i18n';

type Choice = 'mp3' | 'wav' | 'video';

function askFormat(demo: boolean): Promise<Choice | null> {
  if (demo) return Promise.resolve('mp3');
  return new Promise((resolve) => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: tr('Сохранить микс'),
          options: [tr('MP3 (меньше весит)'), tr('WAV (без сжатия) · Pro'), tr('Видео для TikTok и Reels'), tr('Отмена')],
          cancelButtonIndex: 3,
        },
        (i) => resolve(i === 0 ? 'mp3' : i === 1 ? 'wav' : i === 2 ? 'video' : null),
      );
    } else {
      // Android shows at most three buttons: a tap outside the dialog cancels.
      Alert.alert(
        tr('Сохранить микс'),
        tr('В каком формате?'),
        [
          { text: tr('Видео для TikTok'), onPress: () => resolve('video') },
          { text: 'WAV · Pro', onPress: () => resolve('wav') },
          { text: 'MP3', onPress: () => resolve('mp3') },
        ],
        { cancelable: true, onDismiss: () => resolve(null) },
      );
    }
  });
}

type ButtonProps = { label: string; a11y: string; disabled: boolean; onPress: () => void };

/** A quiet pill by default; `render` draws it in the look of the bar it sits in. */
export function SaveButton({ track, render }: { track: Track; render?: (p: ButtonProps) => ReactNode }) {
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
      Alert.alert(tr('Не удалось сохранить'), (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (render) {
    return render({
      label: busy ? tr('Сохраняю…') : tr('Сохранить'),
      a11y: tr('Сохранить трек в файл'),
      disabled: busy || track.status !== 'done',
      onPress: () => void save(),
    });
  }
  return (
    <PillButton
      label={busy ? tr('Сохраняю…') : tr('Сохранить')}
      variant="outline"
      small
      accessibilityLabel={tr('Сохранить трек в файл')}
      onPress={save}
      disabled={busy || track.status !== 'done'}
    />
  );
}
