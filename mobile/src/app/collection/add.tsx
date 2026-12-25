// «Добавить треки» into an album or playlist: my releases, tracks I liked, or a Сцена search.
// Each row toggles in place; an album offers only my own releases (the database checks it too).
import { router, useLocalSearchParams } from 'expo-router';
import { Check, Plus, X } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { glass } from '@/components/Glass';
import { Chips, EmptyState, PostCover } from '@/components/Scene';
import { useTopInset } from '@/components/useTopInset';
import { IconButton } from '@/components/ui';
import {
  fetchCollection,
  fetchCollectionPostIds,
  fetchLikedPosts,
  fetchMyPosts,
  setInCollection,
  type Collection,
} from '@/lib/collections';
import { clock, search, type Post } from '@/lib/scene';
import { GUTTER, spacing, studio, type, font, themed } from '@/theme';
import { tr } from '@/lib/i18n';

type Source = 'mine' | 'liked' | 'search';

export default function AddTracks() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const top = useTopInset();
  const [col, setCol] = useState<Collection | null>(null);
  const [has, setHas] = useState<Set<string>>(new Set());
  const [source, setSource] = useState<Source>('mine');
  const [lists, setLists] = useState<Record<Source, Post[] | null>>({ mine: null, liked: null, search: [] });
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    fetchCollection(id)
      .then((d) => d && setCol(d.collection))
      .catch(() => {});
    fetchCollectionPostIds(id).then(setHas).catch(() => {});
    fetchMyPosts()
      .then((p) => setLists((l) => ({ ...l, mine: p })))
      .catch((e) => setError((e as Error).message));
  }, [id]);

  useEffect(() => {
    if (source === 'liked' && lists.liked == null) {
      fetchLikedPosts()
        .then((p) => setLists((l) => ({ ...l, liked: p })))
        .catch((e) => setError((e as Error).message));
    }
  }, [source, lists.liked]);

  useEffect(() => {
    if (source !== 'search') return;
    const text = q.trim();
    const t = setTimeout(() => {
      if (text.length < 2) return setLists((l) => ({ ...l, search: [] }));
      search(text)
        .then((r) => setLists((l) => ({ ...l, search: r.posts })))
        .catch(() => {});
    }, 300);
    return () => clearTimeout(t);
  }, [q, source]);

  const album = col?.kind === 'album';
  const sources = useMemo(
    () =>
      album
        ? [{ id: 'mine' as const, label: tr('Мои релизы') }]
        : [
            { id: 'mine' as const, label: tr('Мои релизы') },
            { id: 'liked' as const, label: tr('Понравились') },
            { id: 'search' as const, label: tr('Поиск') },
          ],
    [album],
  );

  const toggle = async (p: Post) => {
    const on = !has.has(p.id);
    setBusy(p.id);
    try {
      await setInCollection(id, p.id, on);
      setHas((s) => {
        const n = new Set(s);
        if (on) n.add(p.id);
        else n.delete(p.id);
        return n;
      });
    } catch (e) {
      Alert.alert(tr('Не получилось'), (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const items = lists[source];
  const added = has.size;

  const empty =
    error && source !== 'search' ? (
      <EmptyState title={tr('Не загрузилось')} sub={error} />
    ) : items == null ? (
      <Text style={[type.caption, { textAlign: 'center', paddingVertical: 40 }]}>{tr('Загружаю…')}</Text>
    ) : source === 'mine' ? (
      <EmptyState title={tr('Пока нет релизов')} sub={tr('Открой свой трек в Студии и нажми «Выложить», он появится здесь.')} />
    ) : source === 'liked' ? (
      <EmptyState title={tr('Пока пусто')} sub={tr('Ставь ♥ трекам на Сцене, и они появятся здесь.')} />
    ) : (
      <Text style={[type.caption, { textAlign: 'center', paddingVertical: 40 }]}>
        {q.trim().length < 2 ? tr('Набери название трека или ник автора.') : tr('Ничего не нашлось.')}
      </Text>
    );

  return (
    <View style={{ flex: 1, backgroundColor: studio.backgroundSheet }}>
      <FlatList
        data={items ?? []}
        keyExtractor={(p) => p.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: top + spacing[3], paddingHorizontal: GUTTER, paddingBottom: 48, gap: 8 }}
        ListHeaderComponent={
          <View style={{ gap: 14, marginBottom: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[type.title, { fontSize: 26, lineHeight: 30 }]}>{tr('Добавить треки')}</Text>
                <Text numberOfLines={1} style={[type.caption, { fontSize: 12 }]}>
                  {col ? tr('в «{title}» · добавлено {added}', { title: col.title, added }) : ' '}
                </Text>
              </View>
              <IconButton label={tr('Готово')} onPress={() => router.back()}>
                <X size={18} color={studio.textPrimary} />
              </IconButton>
            </View>
            <Chips options={sources} value={source} onChange={setSource} />
            {source === 'search' ? (
              <TextInput
                value={q}
                onChangeText={setQ}
                autoFocus
                placeholder={tr('Трек или автор')}
                placeholderTextColor={studio.textMuted}
                accessibilityLabel={tr('Поиск по Сцене')}
                style={styles.search}
              />
            ) : null}
          </View>
        }
        ListEmptyComponent={empty}
        renderItem={({ item }) => {
          const on = has.has(item.id);
          return (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, busy: busy === item.id }}
              accessibilityLabel={`${item.title}, ${item.author.username}`}
              disabled={busy === item.id}
              onPress={() => toggle(item)}
              style={({ pressed }) => [styles.row, on && styles.rowOn, { opacity: pressed ? 0.75 : 1 }]}
            >
              <PostCover post={item} size={48} radius={12} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text numberOfLines={1} style={[type.bodyStrong, { fontSize: 15 }]}>
                  {item.title}
                </Text>
                <Text numberOfLines={1} style={[type.caption, { fontSize: 12 }]}>
                  {[item.author.username, item.duration ? clock(item.duration) : null].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <View style={[styles.box, on && styles.boxOn]}>
                {on ? (
                  <Check size={16} color={studio.onPrimary} strokeWidth={3} />
                ) : (
                  <Plus size={16} color={studio.textPrimary} />
                )}
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  search: {
    borderWidth: 1,
    borderColor: studio.outline,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: studio.textPrimary,
    ...font.regular,
    fontSize: 15,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: studio.hairline,
  },
  rowOn: { borderColor: glass.borderStrong, backgroundColor: glass.fill },
  box: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: glass.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: studio.primary, borderColor: studio.primary },
}));
