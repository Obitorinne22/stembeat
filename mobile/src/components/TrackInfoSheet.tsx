// «О треке»: cover, title and author before saving or publishing. The author is the user's nickname
// (without «@»); it changes in the profile. The cover shows as a square «box» in the library and
// as a circle in the middle of the record. Nothing is kept until «Готово»; closing with changes asks
// «Сохранить изменения?» (user asked, 2026-11-09).
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { ImagePlus, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/lib/auth';
import { coverUri, dropCover, keepCover } from '@/lib/files';
import { useStore, type Track } from '@/lib/store';
import { dock, GUTTER, spacing, studio, type, themed } from '@/theme';
import { Field } from './Form';
import { glass } from './Glass';
import { DockActions, DockPanel } from './DockPanel';
import { Backdrop } from './Backdrop';
import { Grabber } from './Grabber';
import { PullSheet } from './pull';
import { tr } from '@/lib/i18n';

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
  heading = tr('О треке'),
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
      Alert.alert(tr('Нет доступа к фото'), tr('Разреши доступ к фото в настройках, чтобы добавить обложку.'));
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

  const save = (done: () => void = onClose) => {
    const clean = title.trim();
    if (!clean) return Alert.alert(tr('Название пустое'), tr('Придумай название треку.'));
    if (current.cover && current.cover !== cover) dropCover(current.cover);
    if (onSave) onSave({ title: clean.slice(0, 80), cover });
    else updateTrack(track.id, { title: clean.slice(0, 80), cover });
    done();
  };

  const discard = () => {
    dropPicked(cover);
    onClose();
  };

  const dismiss = () => {
    if (!dirty) return onClose();
    Alert.alert(tr('Сохранить изменения?'), tr('Ты поменял название или обложку трека.'), [
      { text: tr('Не сохранять'), style: 'destructive', onPress: discard },
      { text: tr('Отмена'), style: 'cancel' },
      { text: tr('Сохранить'), onPress: () => save() },
    ]);
  };

  return (
    <PullSheet
      visible={visible}
      behind={<Backdrop still uri={coverUri(track)} seed={track.id} />}
      onClose={onClose}
      ask={dirty ? dismiss : undefined}
      strip={(close) => (
        <View style={styles.strip}>
          <Grabber onClose={dirty ? dismiss : close} />
          <Text style={[type.title, { fontSize: 26, lineHeight: 30, marginTop: 8 }]}>{heading}</Text>
        </View>
      )}
    >
      {(close) => (
        <>
          <View style={{ paddingHorizontal: GUTTER, paddingBottom: spacing[5] }}>
          <View style={{ flexDirection: 'row', gap: spacing[4], alignItems: 'center' }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={preview ? tr('Сменить обложку') : tr('Добавить обложку')}
              onPress={pick}
            >
              {preview ? (
                <Image source={{ uri: preview }} style={styles.cover} contentFit="cover" />
              ) : (
                <View style={[styles.cover, styles.coverEmpty]}>
                  <ImagePlus size={26} color={studio.textPrimary} />
                  <Text style={[type.caption, { fontSize: 11 }]}>{tr('Обложка')}</Text>
                </View>
              )}
            </Pressable>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={type.label}>{tr('Автор')}</Text>
              <Text style={[type.bodyStrong, { fontSize: 17 }]}>{author ?? tr('Гость')}</Text>
              <Text style={[type.caption, { fontSize: 12 }]}>
                {author ? tr('Это твой никнейм, меняется в профиле.') : tr('Войди, чтобы подписывать треки своим ником.')}
              </Text>
            </View>
          </View>

          <View style={{ marginTop: spacing[5] }}>
            <Field
              label={tr('Название')}
              value={title}
              onChangeText={setTitle}
              maxLength={80}
              placeholder={tr('Как назовёшь трек?')}
              returnKeyType="done"
            />
          </View>

          </View>
          <DockPanel>
            <DockActions
              icon={<Trash2 size={20} color={dock.textPrimary} />}
              resetLabel={tr('Убрать обложку')}
              onReset={
                cover
                  ? () => {
                      dropPicked(cover);
                      setCover(undefined);
                    }
                  : undefined
              }
              onDone={() => save(close)}
            />
          </DockPanel>
        </>
      )}
    </PullSheet>
  );
}

const styles = themed(() => StyleSheet.create({
  strip: { paddingTop: 6, paddingHorizontal: GUTTER, paddingBottom: spacing[3] },
  cover: { width: 112, height: 112, borderRadius: 22 },
  coverEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: glass.borderStrong,
    backgroundColor: glass.fill,
  },
}));
