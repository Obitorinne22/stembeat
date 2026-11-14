import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { Alert, Platform } from 'react-native';

import { API_URL, serverProbe } from './api';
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
  // Without the server the track would open as a demo that only looks split (the original plays).
  // Say so plainly instead: the user thought splitting was broken (2026-11-11).
  for (let probe = await serverProbe(); !probe.ok; probe = await serverProbe()) {
    const choice = await askNoServer(probe.reason);
    if (choice === 'cancel') return;
    if (choice === 'demo') break;
  }
  const id = await startProcessing({ uri: file.uri, name: file.name, mimeType: file.mimeType }, preset);
  logUpload();
  router.push({ pathname: '/processing/[id]', params: { id } });
}

function askNoServer(reason: string): Promise<'retry' | 'demo' | 'cancel'> {
  // Alerts do nothing in the web build, so it keeps the old demo behaviour.
  if (Platform.OS === 'web') return Promise.resolve('demo');
  return new Promise((resolve) => {
    Alert.alert(
      'Сервер разделения не найден',
      `Приложение не видит сервер по адресу ${API_URL}: ${reason}. Проверь, что на компьютере открыто окно start-server.bat, а телефон и компьютер в одной Wi-Fi сети. Без сервера трек не разделится на дорожки.`,
      [
        { text: 'Проверить ещё раз', onPress: () => resolve('retry') },
        { text: 'Открыть без разделения', onPress: () => resolve('demo') },
        { text: 'Отмена', style: 'cancel', onPress: () => resolve('cancel') },
      ],
      { cancelable: true, onDismiss: () => resolve('cancel') },
    );
  });
}
