// Поиск: one field for nicknames, tracks, albums and playlists.
import { Search as SearchIcon, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/AppHeader';
import { Glass } from '@/components/Glass';
import { AuthorRow, Chips, CollectionCard, EmptyState, PostCard } from '@/components/Scene';
import { BOTTOM_SPACE } from '@/components/TabBar';
import { SectionLabel } from '@/components/ui';
import { searchCollections, type Collection } from '@/lib/collections';
import { shownPost } from '@/lib/features';
import { search, sceneAvailable, type Author, type Post } from '@/lib/scene';
import { brandFont, GUTTER, spacing, studio, type } from '@/theme';

type Filter = 'all' | 'tracks' | 'people' | 'collections';

export default function SearchScreen() {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [found, setRes] = useState<{ q: string; people: Author[]; posts: Post[]; cols: Collection[] } | null>(null);
  // Results belong to the query they were found for; a shorter or changed query hides them.
  const res = found && found.q === q.trim() ? found : null;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sceneAvailable() || q.trim().length < 2) return;
    let live = true;
    const t = setTimeout(async () => {
      try {
        const [r, cols] = await Promise.all([search(q), searchCollections(q)]);
        if (live) {
          setRes({ q: q.trim(), people: r.people, posts: r.posts.filter(shownPost), cols });
          setError(null);
        }
      } catch (e) {
        if (live) setError((e as Error).message);
      }
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);

  const replace = (p: Post) =>
    setRes((r) => (r ? { ...r, posts: r.posts.map((x) => (x.id === p.id ? p : x)) } : r));

  const showPeople = (filter === 'all' || filter === 'people') && !!res?.people.length;
  const showPosts = (filter === 'all' || filter === 'tracks') && !!res?.posts.length;
  const showCols = (filter === 'all' || filter === 'collections') && !!res?.cols.length;
  const { width } = useWindowDimensions();
  const tile = (width - GUTTER * 2 - 12) / 2;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1 }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: GUTTER, paddingTop: spacing[2], paddingBottom: BOTTOM_SPACE, gap: 14 }}
      >
        <AppHeader title="Поиск" />
        <Glass strong style={styles.field}>
          <SearchIcon size={18} color={studio.textSecondary} />
          <TextInput
            accessibilityLabel="Поиск"
            value={q}
            onChangeText={setQ}
            placeholder="Ники, треки, альбомы"
            placeholderTextColor={studio.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={styles.input}
          />
          {q ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Очистить" hitSlop={8} onPress={() => setQ('')}>
              <X size={18} color={studio.textSecondary} />
            </Pressable>
          ) : null}
        </Glass>
        <Chips
          options={[
            { id: 'all', label: 'Всё' },
            { id: 'tracks', label: 'Треки' },
            { id: 'people', label: 'Ники' },
            { id: 'collections', label: 'Альбомы и плейлисты' },
          ]}
          value={filter}
          onChange={setFilter}
        />

        {error ? <Text style={[type.caption, { textAlign: 'center' }]}>{error}</Text> : null}
        {!sceneAvailable() ? (
          <Text style={[type.caption, { textAlign: 'center', marginTop: 24 }]}>
            Поиск работает, когда приложение подключено к серверу.
          </Text>
        ) : q.trim().length < 2 ? (
          <EmptyState title="Кого ищем?" sub="Напиши хотя бы две буквы: ник автора, название трека, альбома или плейлиста." />
        ) : res && !showPeople && !showPosts && !showCols ? (
          <Text style={[type.caption, { textAlign: 'center', marginTop: 24 }]}>Ничего не нашлось по «{q.trim()}».</Text>
        ) : null}

        {showPeople && (
          <View>
            <SectionLabel>Ники</SectionLabel>
            {res!.people.map((a) => (
              <AuthorRow key={a.id} author={a} />
            ))}
          </View>
        )}
        {showPosts && (
          <View style={{ gap: 12 }}>
            <SectionLabel>Треки</SectionLabel>
            {res!.posts.map((p) => (
              <PostCard key={p.id} post={p} queue={res!.posts} onChange={replace} />
            ))}
          </View>
        )}
        {showCols && (
          <View style={{ gap: 12 }}>
            <SectionLabel>Альбомы и плейлисты</SectionLabel>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, rowGap: 18 }}>
              {res!.cols.map((c) => (
                <CollectionCard key={c.id} item={c} width={tile} />
              ))}
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  field: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, borderRadius: 24, paddingHorizontal: 16 },
  input: { flex: 1, color: studio.textPrimary, fontFamily: brandFont.regular, fontSize: 16 },
});
