// «Сохранить»: render the current mix to MP3 or WAV, keep it in Медиатека → Готовые, open the share sheet.
import { useState } from 'react';
import { ActionSheetIOS, Alert, Platform } from 'react-native';

import { renderMix, shareFile, exportUri } from '@/lib/files';
import { requirePro } from '@/lib/pro';
import { useStore, type Track } from '@/lib/store';
import { PillButton } from './ui';

function askFormat(demo: boolean): Promise<'mp3' | 'wav' | null> {
  if (demo) return Promise.resolve('mp3');
  return new Promise((resolve) => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: 'Сохранить микс', options: ['MP3 (меньше весит)', 'WAV (без сжатия) · Pro', 'Отмена'], cancelButtonIndex: 2 },
        (i) => resolve(i === 0 ? 'mp3' : i === 1 ? 'wav' : null),
      );
    } else {
      Alert.alert('Сохранить микс', 'В каком формате?', [
        { text: 'Отмена', style: 'cancel', onPress: () => resolve(null) },
        { text: 'WAV · Pro', onPress: () => resolve('wav') },
        { text: 'MP3', onPress: () => resolve('mp3') },
      ]);
    }
  });
}

export function SaveButton({ track }: { track: Track }) {
  const [busy, setBusy] = useState(false);
  const addExport = useStore((s) => s.addExport);

  const save = async () => {
    const format = await askFormat(track.demo);
    if (!format) return;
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
