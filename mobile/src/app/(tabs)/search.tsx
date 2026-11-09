// Поиск: one field for nicknames and tracks (albums and playlists come later).
import { Search as SearchIcon, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/AppHeader';
import { Glass } from '@/components/Glass';
import { AuthorRow, Chips, PostCard } from '@/components/Scene';
import { BOTTOM_SPACE } from '@/components/TabBar';
import { SectionLabel } from '@/components/ui';
import { search, sceneAvailable, type Author, type Post } from '@/lib/scene';
import { brandFont, GUTTER, spacing, studio, type } from '@/theme';

type Filter = 'all' | 'tracks' | 'people';

export default function SearchScreen() {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [found, setRes] = useState<{ q: string; people: Author[]; posts: Post[] } | null>(null);
  // Results belong to the query they were found for; a shorter or changed query hides them.
  const res = found && found.q === q.trim() ? found : null;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sceneAvailable() || q.trim().length < 2) return;
    let live = true;
    const t = setTimeout(async () => {
      try {
        const r = await search(q);
        if (live) {
          setRes({ q: q.trim(), ...r });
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

  const showPeople = filter !== 'tracks' && !!res?.people.length;
  const showPosts = filter !== 'people' && !!res?.posts.length;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1 }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: GUTTER, paddingTop: spacing[2], paddingBottom: BOTTOM_SPACE, gap: 14 }}
      >
        <AppHeader title="Поиск" />
        <Glass strong glow style={styles.field}>
          <SearchIcon size={18} color={studio.textSecondary} />
          <TextInput
            accessibilityLabel="Поиск"
            value={q}
            onChangeText={setQ}
            placeholder="Ники и треки"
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
          <Text style={[type.caption, { textAlign: 'center', marginTop: 24 }]}>
            Напиши хотя бы две буквы: ник автора или название трека.
          </Text>
        ) : res && !showPeople && !showPosts ? (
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
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  field: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, borderRadius: 24, paddingHorizontal: 16 },
  input: { flex: 1, color: studio.textPrimary, fontFamily: brandFont.regular, fontSize: 16 },
});
