// Поиск (2026-12-24 reference): a round field, text tabs Всё · Треки · Артисты · Альбомы, artists as
// round photos in a row, tracks as flat rows with a heart and the length, albums as tiles.
import { Search as SearchIcon, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/AppHeader';
import { ArtistBubble, CollectionCard, EmptyState, PostRow, SectionTitle, UnderlineTabs } from '@/components/Scene';
import { BOTTOM_SPACE } from '@/components/TabBar';
import { searchCollections, type Collection } from '@/lib/collections';
import { shownPost } from '@/lib/features';
import { search, sceneAvailable, type Author, type Post } from '@/lib/scene';
import { GUTTER, spacing, studio, type, font, themed } from '@/theme';
import { tr } from '@/lib/i18n';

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
        <AppHeader title={tr('Поиск')} />
        <View style={styles.field}>
          <SearchIcon size={18} color={studio.textSecondary} />
          <TextInput
            accessibilityLabel={tr('Поиск')}
            value={q}
            onChangeText={setQ}
            placeholder={tr('Артисты, треки, альбомы')}
            placeholderTextColor={studio.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={[styles.input, { outlineStyle: 'none' } as object]}
          />
          {q ? (
            <Pressable accessibilityRole="button" accessibilityLabel={tr('Очистить')} hitSlop={8} onPress={() => setQ('')}>
              <X size={18} color={studio.textSecondary} />
            </Pressable>
          ) : null}
        </View>
        <UnderlineTabs
          options={[
            { id: 'all', label: tr('Всё') },
            { id: 'tracks', label: tr('Треки') },
            { id: 'people', label: tr('Артисты') },
            { id: 'collections', label: tr('Альбомы') },
          ]}
          value={filter}
          onChange={setFilter}
        />

        {error ? <Text style={[type.caption, { textAlign: 'center' }]}>{error}</Text> : null}
        {!sceneAvailable() ? (
          <Text style={[type.caption, { textAlign: 'center', marginTop: 24 }]}>
            {tr('Поиск работает, когда приложение подключено к серверу.')}
          </Text>
        ) : q.trim().length < 2 ? (
          <EmptyState title={tr('Кого ищем?')} sub={tr('Напиши хотя бы две буквы: ник автора, название трека, альбома или плейлиста.')} />
        ) : res && !showPeople && !showPosts && !showCols ? (
          <Text style={[type.caption, { textAlign: 'center', marginTop: 24 }]}>{tr('Ничего не нашлось по «')}{q.trim()}».</Text>
        ) : null}

        {showPeople && (
          <View style={{ marginTop: 6 }}>
            <SectionTitle>{tr('Артисты')}</SectionTitle>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginHorizontal: -GUTTER }}
              contentContainerStyle={{ paddingHorizontal: GUTTER, gap: 14 }}
            >
              {res!.people.map((a) => (
                <ArtistBubble key={a.id} author={a} />
              ))}
            </ScrollView>
          </View>
        )}
        {showPosts && (
          <View style={{ marginTop: 6 }}>
            <SectionTitle>{tr('Треки')}</SectionTitle>
            <View style={{ marginHorizontal: -8, gap: 2 }}>
              {res!.posts.map((p) => (
                <PostRow key={p.id} post={p} queue={res!.posts} onChange={replace} />
              ))}
            </View>
          </View>
        )}
        {showCols && (
          <View style={{ marginTop: 6 }}>
            <SectionTitle>{tr('Альбомы и плейлисты')}</SectionTitle>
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

const styles = themed(() => StyleSheet.create({
  field: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 52, borderRadius: 26, paddingHorizontal: 18, backgroundColor: studio.glass, borderWidth: StyleSheet.hairlineWidth, borderColor: studio.glassEdge },
  input: { flex: 1, color: studio.textPrimary, ...font.regular, fontSize: 17 },
}));
