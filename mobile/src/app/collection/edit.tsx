
// New or edited album/playlist (user asked, 2026-11-23): kind, name, description, own cover and
// whether everyone sees it. A new one opens right away so tracks can be added.
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { ImagePlus, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Field } from '@/components/Form';
import { Toggle } from '@/components/Toggle';
import { Glass, glass } from '@/components/Glass';
import { useTopInset } from '@/components/useTopInset';
import { IconButton, PillButton } from '@/components/ui';
import {
  createCollection,
  fetchCollection,
  kindLabel,
  updateCollection,
  type CollectionKind,
} from '@/lib/collections';
import { GUTTER, spacing, studio, type, themed } from '@/theme';
import { CoverDisc } from '@/components/CoverDisc';
import { tr } from '@/lib/i18n';


const KINDS: { id: CollectionKind; sub: string }[] = [
  { id: 'playlist', get sub() { return tr('Любые треки со Сцены'); } },
  { id: 'album', get sub() { return tr('Только твои релизы'); } },
];

export default function EditCollection() {
  const params = useLocalSearchParams<{ id?: string; kind?: CollectionKind }>();
  const id = params.id;
  const top = useTopInset();
  const [kind, setKind] = useState<CollectionKind>(params.kind === 'album' ? 'album' : 'playlist');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  /** Shown cover: a remote URL of the current one or a freshly picked local file. */
  const [shown, setShown] = useState<string | null>(null);
  /** undefined = untouched, null = removed, string = new local file. */
  const [cover, setCover] = useState<string | null | undefined>(undefined);
  const [loading, setLoading] = useState(!!id);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    fetchCollection(id)
      .then((d) => {
        if (!d) return;
        const c = d.collection;
        setKind(c.kind);
        setTitle(c.title);
        setDescription(c.description ?? '');
        setIsPublic(c.isPublic);
        setShown(c.ownCover ? c.coverUrl : null);
      })
      .finally(() => setLoading(false));
  }, [id]);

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
    setCover(res.assets[0].uri);
    setShown(res.assets[0].uri);
  };

  const removeCover = () => {
    setCover(null);
    setShown(null);
  };

  const save = async () => {
    if (!title.trim()) return Alert.alert(tr('Название пустое'), tr('Придумай название {0}.', { 0: kind === 'album' ? tr('альбому') : tr('плейлисту') }));
    setBusy(true);
    try {
      const input = { kind, title, description, isPublic, cover };
      if (id) {
        await updateCollection(id, input);
        router.back();
      } else {
        const newId = await createCollection(input);
        router.replace({ pathname: '/collection/[id]', params: { id: newId, fresh: '1' } });
      }
    } catch (e) {
      Alert.alert(tr('Не получилось'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const noun = kind === 'album' ? tr('альбом') : tr('плейлист');

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: studio.backgroundSheet }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: top + spacing[3], paddingHorizontal: GUTTER, paddingBottom: 48, gap: 16 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={[type.title, { fontSize: 26, lineHeight: 30 }]}>{id ? tr('Изменить {noun}', { noun }) : tr('Новый')}</Text>
          <IconButton label={tr('Закрыть')} onPress={() => router.back()}>
            <X size={18} color={studio.textPrimary} />
          </IconButton>
        </View>

        {!id && (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {KINDS.map((k) => {
              const on = kind === k.id;
              return (
                <Pressable
                  key={k.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => setKind(k.id)}
                  style={[styles.kind, on && styles.kindOn]}
                >
                  <Text style={[type.tab, { fontSize: 16, letterSpacing: 0, color: on ? studio.onPrimary : studio.textPrimary }]}>
                    {kindLabel(k.id)}
                  </Text>
                  <Text style={[type.caption, { fontSize: 12, color: on ? studio.onPrimary : studio.textSecondary }]}>
                    {k.sub}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        <View style={styles.coverRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shown ? tr('Сменить обложку') : tr('Добавить обложку')}
            onPress={pick}
            style={({ pressed }) => [styles.cover, { opacity: pressed ? 0.8 : 1 }]}
          >
            {shown ? (
              <Image source={{ uri: shown }} style={StyleSheet.absoluteFill} contentFit="cover" />
            ) : (
              <>
                <CoverDisc size={120} />
                <View style={styles.coverBadge}>
                  <ImagePlus size={16} color={studio.textPrimary} />
                </View>
              </>
            )}
          </Pressable>
          <View style={{ flex: 1, gap: 8 }}>
            <Text style={type.label}>{tr('Обложка')}</Text>
            <Text style={[type.caption, { fontSize: 12 }]}>
              {shown ? tr('Нажми, чтобы сменить.') : tr('Без своей обложки покажем обложку первого трека.')}
            </Text>
            {shown ? <PillButton small variant="outline" label={tr('Убрать')} onPress={removeCover} /> : null}
          </View>
        </View>

        <Field
          label={tr('Название')}
          value={title}
          onChangeText={setTitle}
          maxLength={80}
          autoFocus={!id}
          editable={!loading}
          placeholder={kind === 'album' ? tr('Название альбома') : tr('Например, «Для зала»')}
        />
        <Field
          label={tr('Описание')}
          optional
          multiline
          value={description}
          onChangeText={setDescription}
          maxLength={300}
          editable={!loading}
          placeholder={tr('Пара слов о подборке')}
        />

        <Glass style={styles.toggle}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[type.bodyStrong, { fontSize: 15 }]}>{tr('Видно всем')}</Text>
            <Text style={[type.caption, { fontSize: 12 }]}>
              {isPublic ? tr('Появится в твоём профиле и в поиске.') : tr('Только для тебя: в Медиатеке.')}
            </Text>
          </View>
          <Toggle value={isPublic} onValueChange={setIsPublic} accessibilityLabel={tr('Видно всем')} />
        </Glass>

        <PillButton
          variant="solid"
          label={busy ? tr('Сохраняю…') : id ? tr('Сохранить') : tr('Создать {noun}', { noun })}
          disabled={busy || loading || !title.trim()}
          onPress={save}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = themed(() => StyleSheet.create({
  kind: {
    flex: 1,
    gap: 4,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: glass.border,
    backgroundColor: glass.fill,
  },
  kindOn: { backgroundColor: studio.primary, borderColor: studio.primary },
  coverRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  cover: {
    width: 120,
    height: 120,
    borderRadius: 22,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: studio.panel,
  },
  coverBadge: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: glass.fillStrong,
  },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18 },
}));
