// «О треке»: cover, title and author before saving or publishing. The author is the user's nickname
// (without «@»); it changes in the profile. The cover shows as a square «box» in the library and
// as a circle in the middle of the record. Nothing is kept until «Готово»; closing with changes asks
// «Сохранить изменения?» (user asked, 2026-11-09).
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { ImagePlus } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Animated, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/lib/auth';
import { coverUri, dropCover, keepCover } from '@/lib/files';
import { useStore, type Track } from '@/lib/store';
import { GUTTER, spacing, studio, type } from '@/theme';
import { Field } from './Form';
import { glass } from './Glass';
import { PillButton } from './ui';
import { useDragToClose } from './useDragToClose';

export function trackAuthor(): string | null {
  return useAuth.getState().profile?.username ?? null;
}

type Info = { title: string; cover?: string };

export function TrackInfoSheet({
  track,
  visible,
  onClose,
  value,
  onSave,
  heading = 'О треке',
}: {
  track: Track;
  visible: boolean;
  onClose: () => void;
  /** Edit something else than the track itself (a saved mix in «Готовые»): its name and cover… */
  value?: Info;
  /** …and where to put the result. Without these the sheet edits the track. */
  onSave?: (v: Info) => void;
  heading?: string;
}) {
  const current: Info = value ?? { title: track.title, cover: track.cover };
  const insets = useSafeAreaInsets();
  const updateTrack = useStore((s) => s.updateTrack);
  const author = useAuth((s) => s.profile?.username ?? null);
  const [title, setTitle] = useState(current.title);
  const [cover, setCover] = useState<string | undefined>(current.cover);
  const dirty = title.trim() !== current.title || cover !== current.cover;
  // A cover picked in this sheet and not saved is a stray file: remove it.
  const dropPicked = (name: string | undefined) => {
    if (name && name !== current.cover) dropCover(name);
  };
  const preview = coverUri({ cover });

  const pick = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Нет доступа к фото', 'Разреши доступ к фото в настройках, чтобы добавить обложку.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });
    if (res.canceled || !res.assets[0]) return;
    const name = keepCover(res.assets[0].uri);
    if (name) {
      dropPicked(cover);
      setCover(name);
    }
  };

  const save = () => {
    const clean = title.trim();
    if (!clean) return Alert.alert('Название пустое', 'Придумай название треку.');
    if (current.cover && current.cover !== cover) dropCover(current.cover);
    if (onSave) onSave({ title: clean.slice(0, 80), cover });
    else updateTrack(track.id, { title: clean.slice(0, 80), cover });
    onClose();
  };

  const discard = () => {
    dropPicked(cover);
    onClose();
  };

  const dismiss = () => {
    if (!dirty) return onClose();
    Alert.alert('Сохранить изменения?', 'Ты поменял название или обложку трека.', [
      { text: 'Не сохранять', style: 'destructive', onPress: discard },
      { text: 'Отмена', style: 'cancel' },
      { text: 'Сохранить', onPress: save },
    ]);
  };
  const drag = useDragToClose(dismiss);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={dismiss}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable accessibilityLabel="Закрыть" style={{ flex: 1 }} onPress={dismiss} />
        <Animated.View
          accessibilityViewIsModal
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing[6]) }, drag.style]}
        >
          <View {...drag.handlers} style={{ paddingBottom: spacing[3] }}>
            <View style={styles.handle} />
            <Text style={[type.title, { fontSize: 26, lineHeight: 30, marginTop: 14 }]}>{heading}</Text>
          </View>

          <View style={{ flexDirection: 'row', gap: spacing[4], alignItems: 'center' }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={preview ? 'Сменить обложку' : 'Добавить обложку'}
              onPress={pick}
            >
              {preview ? (
                <Image source={{ uri: preview }} style={styles.cover} contentFit="cover" />
              ) : (
                <View style={[styles.cover, styles.coverEmpty]}>
                  <ImagePlus size={26} color={studio.textPrimary} />
                  <Text style={[type.caption, { fontSize: 11 }]}>Обложка</Text>
                </View>
              )}
            </Pressable>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={type.label}>Автор</Text>
              <Text style={[type.bodyStrong, { fontSize: 17 }]}>{author ?? 'Гость'}</Text>
              <Text style={[type.caption, { fontSize: 12 }]}>
                {author ? 'Это твой никнейм, меняется в профиле.' : 'Войди, чтобы подписывать треки своим ником.'}
              </Text>
            </View>
          </View>

          <View style={{ marginTop: spacing[5] }}>
            <Field
              label="Название"
              value={title}
              onChangeText={setTitle}
              maxLength={80}
              placeholder="Как назовёшь трек?"
              returnKeyType="done"
            />
          </View>

          <View style={{ flexDirection: 'row', gap: spacing[2], marginTop: 18 }}>
            {cover ? (
              <PillButton label="Убрать обложку" variant="outline" onPress={() => {
                  dropPicked(cover);
                  setCover(undefined);
                }} style={{ flex: 1 }} />
            ) : null}
            <PillButton label="Готово" onPress={save} style={{ flex: 1 }} />
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0A0A0AB3' },
  sheet: {
    backgroundColor: studio.backgroundSheet,
    borderTopWidth: 1,
    borderTopColor: '#FFFFFF1F',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 10,
    paddingHorizontal: GUTTER,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#FFFFFF40', marginTop: 2 },
  cover: { width: 112, height: 112, borderRadius: 14 },
  coverEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: glass.borderStrong,
    backgroundColor: glass.fill,
  },
});
