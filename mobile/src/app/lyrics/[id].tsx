// «Текст песни»: write or paste the verse, a line per row. Saved as you type; lines that keep their
// words keep the time recognition gave them (lib/lyrics linesFromText). A form with typed text, so it
// closes with an X (the grabber would fight the text field's scrolling).
import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { ClipboardPaste, Eraser, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';

import { useTopInset } from '@/components/useTopInset';
import { IconButton } from '@/components/ui';
import { isSynced, linesFromText, lyricsText } from '@/lib/lyrics';
import { useStore } from '@/lib/store';
import { font, GUTTER, spacing, studio, type } from '@/theme';

export default function LyricsEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const track = useStore((s) => s.tracks.find((t) => t.id === id));
  const updateTrack = useStore((s) => s.updateTrack);
  const top = useTopInset();
  const [text, setText] = useState(() => lyricsText(track?.lyrics));
  const latest = useRef(text);

  const save = (value: string) => {
    const t = useStore.getState().tracks.find((x) => x.id === id);
    if (!t) return;
    const lines = linesFromText(value, t.lyrics);
    updateTrack(t.id, { lyrics: lines.length ? lines : undefined });
  };
  // Saved a moment after typing stops, and on the way out.
  useEffect(() => {
    latest.current = text;
    const timer = setTimeout(() => save(text), 600);
    return () => clearTimeout(timer);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => save(latest.current), []); // eslint-disable-line react-hooks/exhaustive-deps

  const paste = async () => {
    const clip = (await Clipboard.getStringAsync().catch(() => '')).trim();
    if (!clip) return Alert.alert('Буфер пуст', 'Скопируй текст в заметках или в чате и нажми ещё раз.');
    setText((t) => (t.trim() ? `${t.replace(/\s+$/, '')}\n\n${clip}` : clip));
  };
  const clear = () =>
    Alert.alert('Стереть весь текст?', undefined, [
      { text: 'Отмена', style: 'cancel' },
      { text: 'Стереть', style: 'destructive', onPress: () => setText('') },
    ]);

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: studio.backgroundSheet }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.head, { paddingTop: top + spacing[3] }]}>
        <View style={{ flex: 1 }}>
          <Text style={[type.title, { fontSize: 26, lineHeight: 30 }]}>Текст песни</Text>
          <Text numberOfLines={1} style={type.caption}>
            {track?.title ?? ''}
          </Text>
        </View>
        <IconButton label="Вставить из буфера" onPress={paste}>
          <ClipboardPaste size={18} color={studio.textPrimary} />
        </IconButton>
        <IconButton label="Стереть текст" onPress={clear} disabled={!text}>
          <Eraser size={18} color={studio.textPrimary} />
        </IconButton>
        <IconButton label="Готово" onPress={() => router.back()}>
          <X size={18} color={studio.textPrimary} />
        </IconButton>
      </View>
      {isSynced(track?.lyrics) ? (
        <Text style={styles.note}>Строки из распознавания идут в такт с песней. Исправленная строка остаётся на своём месте.</Text>
      ) : null}
      <TextInput
        value={text}
        onChangeText={setText}
        multiline
        autoFocus={!text}
        placeholder={'Первая строка куплета\nВторая строка…'}
        placeholderTextColor={studio.textMuted}
        selectionColor={studio.textStrong}
        textAlignVertical="top"
        autoCapitalize="sentences"
        accessibilityLabel="Текст песни"
        style={styles.input}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], paddingHorizontal: GUTTER, paddingBottom: spacing[3] },
  note: { ...font.regular, fontSize: 12, lineHeight: 17, color: studio.textSecondary, paddingHorizontal: GUTTER, paddingBottom: spacing[2] },
  input: {
    ...font.semibold,
    flex: 1,
    paddingHorizontal: GUTTER,
    paddingTop: spacing[2],
    paddingBottom: 40,
    fontSize: 20,
    lineHeight: 28,
    color: studio.textStrong,
  },
});
