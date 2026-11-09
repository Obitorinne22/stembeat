import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { startProcessing } from './jobs';
import { logUpload, requirePro, uploadsLeft } from './pro';
import type { PresetId } from './presets';

const MAX_BYTES = 60 * 1024 * 1024; // ~6 min of WAV; MP3/M4A are far smaller.

/** «+» and the goal cards: pick the user's own audio file, start splitting, open the progress screen. */
export async function pickAndProcess(preset: PresetId | null = null) {
  // Free: a few new tracks a week; the Pro screen explains when the next free one comes.
  if (uploadsLeft() <= 0 && !requirePro('limit')) return;
  const res = await DocumentPicker.getDocumentAsync({
    type: ['audio/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (res.canceled || !res.assets?.[0]) return;
  const file = res.assets[0];
  if (file.size && file.size > MAX_BYTES) {
    Alert.alert('Файл слишком большой', 'Загрузи трек до 60 МБ: MP3, M4A или WAV.');
    return;
  }
  const id = await startProcessing({ uri: file.uri, name: file.name, mimeType: file.mimeType }, preset);
  logUpload();
  router.push({ pathname: '/processing/[id]', params: { id } });
}
