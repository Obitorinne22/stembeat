// «В плейлист»: put a Сцена track into my playlists or albums, or start a new one right here.
// Albums take only my own tracks; for someone else's track only playlists are offered.
import { router, useLocalSearchParams } from 'expo-router';
import { Check, Plus, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Field } from '@/components/Form';
import { glass } from '@/components/Glass';
import { useTopInset } from '@/components/useTopInset';
import { IconButton, PillButton } from '@/components/ui';
import {
  createCollection,
  fetchMyCollectionsFor,
  kindLabel,
  setInCollection,
  type Collection,
  type CollectionKind,
} from '@/lib/collections';
import { useAuth } from '@/lib/auth';
import { plural } from '@/lib/format';
import { fetchPost } from '@/lib/scene';
import { GUTTER, spacing, studio, type, themed } from '@/theme';
import { tr } from '@/lib/i18n';

export default function Collect() {
  const { postId } = useLocalSearchParams<{ postId: string }>();
  const top = useTopInset();
  const myId = useAuth((s) => s.user?.id);
  const [mine, setMine] = useState<boolean | null>(null);
  const [list, setList] = useState<{ collection: Collection; has: boolean }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [kind, setKind] = useState<CollectionKind>('playlist');
  const [title, setTitle] = useState('');

  useEffect(() => {
    let live = true;
    Promise.all([fetchMyCollectionsFor(postId), fetchPost(postId)])
      .then(([l, p]) => {
        if (!live) return;
        setList(l);
        setMine(!!p && p.author.id === myId);
      })
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [postId, myId]);

  const shown = (list ?? []).filter((x) => mine || x.collection.kind === 'playlist');

  const toggle = async (c: Collection, has: boolean) => {
    setBusy(c.id);
    try {
      await setInCollection(c.id, postId, !has);
      setList((l) =>
        (l ?? []).map((x) =>
          x.collection.id === c.id
            ? { has: !has, collection: { ...x.collection, itemCount: x.collection.itemCount + (has ? -1 : 1) } }
            : x,
        ),
      );
    } catch (e) {
      Alert.alert(tr('Не получилось'), (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const create = async () => {
    if (!title.trim()) return;
    setBusy('new');
    try {
      const id = await createCollection(kind, title);
      await setInCollection(id, postId, true);
      router.back();
    } catch (e) {
      Alert.alert(tr('Не получилось'), (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: studio.backgroundSheet }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: top + spacing[3], paddingHorizontal: GUTTER, paddingBottom: 48, gap: 12 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={[type.title, { fontSize: 26, lineHeight: 30 }]}>{tr('Добавить в…')}</Text>
          <IconButton label={tr('Закрыть')} onPress={() => router.back()}>
            <X size={18} color={studio.textPrimary} />
          </IconButton>
        </View>

        {error ? <Text style={[type.caption, { textAlign: 'center', marginTop: 24 }]}>{error}</Text> : null}
        {!list && !error ? <Text style={[type.caption, { textAlign: 'center', marginTop: 24 }]}>{tr('Загружаю…')}</Text> : null}

        {shown.map(({ collection: c, has }) => (
          <Pressable
            key={c.id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: has, busy: busy === c.id }}
            accessibilityLabel={`${kindLabel(c.kind)} ${c.title}`}
            disabled={!!busy}
            onPress={() => toggle(c, has)}
            style={[styles.row, has && styles.rowOn]}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={[type.bodyStrong, { fontSize: 15 }]}>
                {c.title}
              </Text>
              <Text style={[type.caption, { fontSize: 12 }]}>
                {kindLabel(c.kind)} · {c.itemCount} {plural(c.itemCount, 'трек', 'трека', 'треков')}
              </Text>
            </View>
            <View style={[styles.box, has && styles.boxOn]}>
              {has ? <Check size={14} color={studio.onPrimary} strokeWidth={3} /> : null}
            </View>
          </Pressable>
        ))}

        {list && !error ? (
          creating ? (
            <View style={styles.newBox}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {(['playlist', 'album'] as const).map((k) => {
                  const on = kind === k;
                  const off = k === 'album' && !mine;
                  return (
                    <Pressable
                      key={k}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on, disabled: off }}
                      onPress={() =>
                        off
                          ? Alert.alert(tr('Альбом только из своих треков'), tr('Чужие треки можно собрать в плейлист.'))
                          : setKind(k)
                      }
                      style={[styles.seg, on && styles.segOn, off && { opacity: 0.4 }]}
                    >
                      <Text style={[type.bodyStrong, { fontSize: 14, color: on ? studio.onPrimary : studio.textPrimary }]}>
                        {kindLabel(k)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Field
                label={tr('Название')}
                value={title}
                onChangeText={setTitle}
                maxLength={80}
                autoFocus
                placeholder={kind === 'album' ? tr('Название альбома') : tr('Например, «Для зала»')}
              />
              <PillButton
                label={busy === 'new' ? tr('Создаю…') : tr('Создать и добавить')}
                variant="solid"
                disabled={!title.trim() || !!busy}
                onPress={create}
              />
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={() => setCreating(true)}
              style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
            >
              <Plus size={18} color={studio.textPrimary} />
              <Text style={[type.bodyStrong, { fontSize: 15, flex: 1 }]}>
                {mine ? tr('Новый плейлист или альбом') : tr('Новый плейлист')}
              </Text>
            </Pressable>
          )
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = themed(() => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: studio.hairline,
  },
  rowOn: { borderColor: studio.textPrimary, backgroundColor: glass.fill },
  box: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: studio.textSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: studio.primary, borderColor: studio.primary },
  newBox: { gap: 12, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: glass.border, backgroundColor: glass.fill },
  seg: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: glass.border,
  },
  segOn: { backgroundColor: studio.primary, borderColor: studio.primary },
}));
