// Building blocks for «Сцена»: cover, post card, author row, filter chips.
// Cards are glass laid over a blurred copy of the cover (or a plain panel without one). Hella Sound:
// no colored blobs, covers without a picture are xerox halftones with the mask.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Heart, ListMusic, Lock, Pause, Play } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import Animated, { Easing, interpolate, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

import { kindLabel, type Collection } from '@/lib/collections';
import { plural, timeAgo } from '@/lib/format';
import { clock, setLiked, type Author, type Post } from '@/lib/scene';
import { patchScenePost, playPost, useScenePlayer } from '@/lib/scenePlayer';
import { GUTTER, stem, studio, type, font } from '@/theme';
import { Glass, glass } from './Glass';
import { Halftone, halftoneFor } from './Halftone';
import { Mask } from './Mask';
import { Avatar } from './ui';
import { tr } from '@/lib/i18n';

/**
 * A post's cover, or (without a picture) a xerox halftone with the mini mask, picked from the post's
 * id so each one keeps its own look (Hella Sound, 2026-11-26).
 */
export function PostCover({
  post,
  size,
  radius = 14,
}: {
  post: Pick<Post, 'coverUrl'> & { id?: string; title?: string };
  size: number;
  radius?: number;
}) {
  return post.coverUrl ? (
    <Image source={{ uri: post.coverUrl }} style={{ width: size, height: size, borderRadius: radius }} contentFit="cover" transition={200} />
  ) : (
    <XeroxCover seed={post.id ?? post.title ?? ''} size={size} radius={radius} />
  );
}

export function XeroxCover({ seed, size, radius = 14 }: { seed: string; size: number; radius?: number }) {
  // The paper mask needs an ink halftone behind it: on the light one it cannot be seen.
  const picked = halftoneFor(seed);
  const kind = picked === 'paper' ? 'ink' : picked;
  return (
    <Halftone
      kind={kind}
      width={size}
      height={size}
      scale={size < 80 ? 0.8 : 1}
      style={{ borderRadius: Math.min(radius, size / 2), alignItems: 'center', justifyContent: 'center' }}
    >
      {size >= 40 ? <Mask width={size * 0.5} cable={false} grain={size >= 120} /> : null}
    </Halftone>
  );
}

export function Chips<T extends string>({
  options,
  value,
  onChange,
  bleed = true,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  /** Scroll out at the phone's edges (default) or, beside something like an avatar, at the right edge only. */
  bleed?: boolean;
}) {
  return (
    // Bleeds to the screen edges so chips scroll out at the phone's edge, not at the page margin.
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={bleed ? { marginHorizontal: -GUTTER } : null}
      contentContainerStyle={{ gap: 8, paddingHorizontal: bleed ? GUTTER : 0, paddingRight: GUTTER }}
    >
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable
            key={o.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.id)}
            style={[styles.chip, on && styles.chipOn]}
          >
            <Text style={[type.bodyStrong, { fontSize: 13, color: on ? studio.onPrimary : studio.textPrimary }]}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function Tag({ label, color }: { label: string; color?: string }) {
  return (
    <View style={[styles.tag, color ? { borderColor: `${color}88` } : null]}>
      <Text style={[styles.tagText, color ? { color } : null]}>{label}</Text>
    </View>
  );
}

export function AuthorRow({ author, right }: { author: Author; right?: React.ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr('Профиль {username}', { username: author.username })}
      onPress={() => router.push({ pathname: '/artist/[username]', params: { username: author.username } })}
      style={({ pressed }) => [styles.authorRow, pressed && { opacity: 0.7 }]}
    >
      <Avatar uri={author.avatarUrl} name={author.firstName} diameter={44} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={[type.bodyStrong, { fontSize: 15 }]}>
          {author.username}
        </Text>
        <Text numberOfLines={1} style={[type.caption, { fontSize: 12 }]}>
          {author.firstName}
        </Text>
      </View>
      {right}
    </Pressable>
  );
}

/** Like with an instant local update; rolls back and explains if it fails (e.g. a guest). */
export async function toggleLike(post: Post, onChange: (p: Post) => void) {
  const next = { ...post, liked: !post.liked, likeCount: Math.max(0, post.likeCount + (post.liked ? -1 : 1)) };
  onChange(next);
  patchScenePost(post.id, { liked: next.liked, likeCount: next.likeCount });
  try {
    await setLiked(post.id, next.liked);
  } catch (e) {
    onChange(post);
    patchScenePost(post.id, { liked: post.liked, likeCount: post.likeCount });
    Alert.alert(tr('Лайк не сохранён'), (e as Error).message);
  }
}

export function PostCard({
  post,
  queue,
  onChange,
  onLongPress,
}: {
  post: Post;
  queue: Post[];
  onChange: (p: Post) => void;
  onLongPress?: () => void;
}) {
  const current = useScenePlayer((s) => s.post?.id === post.id);
  const playing = useScenePlayer((s) => s.post?.id === post.id && s.playing);
  const meta = [
    post.genre,
    post.bpm ? `${post.bpm} BPM` : null,
    post.kind === 'set' && post.tracklist.length ? tr('{length} треков', { length: post.tracklist.length }) : null,
    clock(post.duration),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${post.title}, ${post.author.username}`}
      onPress={() => router.push({ pathname: '/post/[id]', params: { id: post.id } })}
      onLongPress={onLongPress}
      style={({ pressed }) => [{ transform: [{ scale: pressed ? 0.98 : 1 }] }]}
    >
      <View style={styles.cardWrap}>
        {/* Light behind the glass: the cover, blown up and blurred. */}
        {post.coverUrl ? (
          <Image source={{ uri: post.coverUrl }} style={styles.cardBg} contentFit="cover" transition={200} blurRadius={40} />
        ) : (
          <View style={[styles.cardBg, { backgroundColor: studio.panel }]} />
        )}
        <Glass dark={!!post.coverUrl} style={styles.card} glow={current}>
          <View style={styles.cardHead}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tr('Автор {username}', { username: post.author.username })}
              hitSlop={6}
              onPress={() => router.push({ pathname: '/artist/[username]', params: { username: post.author.username } })}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}
            >
              <Avatar uri={post.author.avatarUrl} name={post.author.firstName} diameter={24} />
              <Text numberOfLines={1} style={[type.bodyStrong, { fontSize: 13, flexShrink: 1 }]}>
                {post.author.username}
              </Text>
            </Pressable>
            {post.kind === 'set' ? <Tag label={tr('сет')} color={stem.bass} /> : null}
            {post.openStems ? <Tag label={tr('стемы')} color={studio.textPrimary} /> : null}
            <Text style={[type.caption, { fontSize: 12, marginLeft: 'auto' }]}>{timeAgo(Date.parse(post.createdAt))}</Text>
          </View>

          <View style={styles.cardBody}>
            <PostCover post={post} size={64} />
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text numberOfLines={2} style={[type.bodyStrong, { fontSize: 16, lineHeight: 20 }]}>
                {post.title}
              </Text>
              <Text numberOfLines={1} style={[type.mono, { fontSize: 12 }]}>
                {meta}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={playing ? tr('Пауза') : tr('Играть')}
              onPress={() => playPost(post, queue)}
              hitSlop={6}
              style={styles.play}
            >
              {playing ? (
                <Pause size={18} color={studio.onPrimary} fill={studio.onPrimary} />
              ) : (
                <Play size={18} color={studio.onPrimary} fill={studio.onPrimary} />
              )}
            </Pressable>
          </View>

          <View style={styles.cardActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={post.liked ? tr('Убрать лайк') : tr('Нравится')}
              onPress={() => toggleLike(post, onChange)}
              hitSlop={8}
              style={styles.action}
            >
              <Heart
                size={17}
                color={post.liked ? stem.vocals : studio.textSecondary}
                fill={post.liked ? stem.vocals : 'transparent'}
              />
              <Text style={[type.num, { fontSize: 13, color: studio.textSecondary }]}>{post.likeCount}</Text>
            </Pressable>
            {post.kind === 'set' && post.tracklist.length ? (
              <View style={styles.action}>
                <ListMusic size={16} color={studio.textSecondary} />
                <Text style={[type.caption, { fontSize: 12 }]}>{tr('треклист')}</Text>
              </View>
            ) : null}
          </View>
        </Glass>
      </View>
    </Pressable>
  );
}

/** Album or playlist tile: square cover (first track's), title, kind · author · count. */
export function CollectionCard({ item, width }: { item: Collection; width: number }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${kindLabel(item.kind)} ${item.title}, ${item.author.username}`}
      onPress={() => router.push({ pathname: '/collection/[id]', params: { id: item.id } })}
      style={({ pressed }) => [{ width, gap: 6, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
    >
      <View style={[styles.cTile, { width, height: width }]}>
        {item.coverUrl ? (
          <Image source={{ uri: item.coverUrl }} style={{ width, height: width }} contentFit="cover" transition={200} />
        ) : (
          <XeroxCover seed={item.id} size={width} radius={0} />
        )}
        <View style={styles.cKind}>
          <Text style={styles.tagText}>{item.kind === 'album' ? tr('Альбом') : tr('Плейлист')}</Text>
        </View>
        {!item.isPublic ? (
          <View style={styles.cLock} accessibilityLabel={tr('Видно только тебе')}>
            <Lock size={12} color={studio.textPrimary} />
          </View>
        ) : null}
      </View>
      <Text numberOfLines={1} style={[type.bodyStrong, { fontSize: 15 }]}>
        {item.title}
      </Text>
      <Text numberOfLines={1} style={[type.caption, { fontSize: 12 }]}>
        {item.author.username} · {item.itemCount} {plural(item.itemCount, 'трек', 'трека', 'треков')}
      </Text>
    </Pressable>
  );
}

export function EmptyState({ title, sub, action }: { title: string; sub: string; action?: React.ReactNode }) {
  return (
    <View style={{ alignItems: 'center', gap: 10, paddingVertical: 48, paddingHorizontal: 24 }}>
      <Mask width={84} cable={false} />
      <Text style={[type.title, { fontSize: 22, lineHeight: 26, textAlign: 'center', marginTop: 8 }]}>{title}</Text>
      <Text style={[type.caption, { textAlign: 'center' }]}>{sub}</Text>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: glass.border,
    backgroundColor: glass.fill,
  },
  chipOn: { backgroundColor: studio.primary, borderColor: studio.primary },
  tag: { borderWidth: 1, borderColor: glass.borderStrong, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  tagText: { ...font.bold, fontSize: 11, letterSpacing: 0, color: studio.textPrimary },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  cTile: {
    borderRadius: 18,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: glass.fill,
    borderWidth: 1,
    borderColor: glass.border,
  },
  cKind: {
    position: 'absolute',
    left: 8,
    top: 8,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
    backgroundColor: glass.fillStrong,
  },
  cLock: {
    position: 'absolute',
    right: 8,
    top: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: glass.fillStrong,
  },
  cardWrap: { borderRadius: 22, overflow: 'hidden' },
  cardBg: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, transform: [{ scale: 1.4 }], opacity: 0.55, overflow: 'hidden' },
  card: { borderRadius: 22, padding: 14, gap: 10 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardBody: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardActions: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  play: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: studio.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

// ---------------------------------------------------------------------------------------------
// 2026-12-24 reference pieces: big heavy section titles, underline tabs, round artist bubbles and
// flat track rows (cover, title, author, heart, length; the playing one on a raised plate).
// ---------------------------------------------------------------------------------------------

/** Heavy section title, like «Артисты» / «Треки» in the reference. */
export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <View style={rs.sectionRow}>
      <Text accessibilityRole="header" style={rs.sectionTitle}>
        {children}
      </Text>
      {action}
    </View>
  );
}

type TabOption<T extends string> = {
  id: T;
  label: string;
  /** Drawn instead of the label (the label stays for screen readers). */
  icon?: (color: string) => React.ReactNode;
  count?: number;
};

/**
 * Text tabs spread evenly over the full width, with a line exactly as wide as the open one. Labels are
 * never squeezed: when they do not fit (big counts) the row scrolls. `at` is the page position of a
 * pager in pages (0…n-1), so the line follows the finger; without it the line glides on tap.
 */
export function UnderlineTabs<T extends string>({
  options,
  value,
  onChange,
  at,
  compact,
}: {
  options: TabOption<T>[];
  value: T;
  onChange: (v: T) => void;
  at?: SharedValue<number>;
  /** Smaller type for five and more tabs. */
  compact?: boolean;
}) {
  const index = Math.max(0, options.findIndex((o) => o.id === value));
  const [lay, setLay] = useState<{ x: number; w: number }[]>(() => options.map(() => ({ x: 0, w: 0 })));
  const scroller = useRef<ScrollViewInstance>(null);
  const width = useRef(0);
  const own = useSharedValue(index);
  const first = lay[index];
  useEffect(() => {
    own.set(withTiming(index, { duration: 220, easing: Easing.out(Easing.cubic) }));
    if (first.w && width.current) scroller.current?.scrollTo({ x: Math.max(0, first.x + first.w / 2 - width.current / 2), animated: true });
  }, [index, own, first]);

  // A 100 pt line, moved and scaled: transforms only (never `width`, see reveal.ts).
  const line = useAnimatedStyle(() => {
    const p = at ? at.value : own.value;
    const steps = lay.map((_, i) => i);
    const w = interpolate(p, steps, lay.map((l) => l.w), 'clamp');
    const x = interpolate(p, steps, lay.map((l) => l.x), 'clamp');
    return { transform: [{ translateX: x + w / 2 - 50 }, { scaleX: w / 100 }] };
  });

  return (
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      onLayout={(e) => (width.current = e.nativeEvent.layout.width)}
      contentContainerStyle={[rs.tabs, compact && { gap: 11 }]}
      style={rs.tabsWrap}
    >
      {options.map((o, i) => {
        const on = o.id === value;
        const color = on ? studio.textStrong : studio.textMuted;
        return (
          <Pressable
            key={o.id}
            accessibilityRole="tab"
            accessibilityLabel={o.count === undefined ? o.label : `${o.label}, ${o.count}`}
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.id)}
            hitSlop={{ left: 8, right: 8 }}
            onLayout={(e) => {
              const { x, width: w } = e.nativeEvent.layout;
              setLay((prev) => (prev[i]?.x === x && prev[i]?.w === w ? prev : options.map((_, j) => (j === i ? { x, w } : (prev[j] ?? { x: 0, w: 0 })))));
            }}
            style={rs.tab}
          >
            {o.icon ? o.icon(color) : <Text style={[rs.tabText, compact && { fontSize: 14.5 }, { color }]}>{o.label}</Text>}
            {o.count ? <Text style={rs.tabCount}>{o.count}</Text> : null}
          </Pressable>
        );
      })}
      <Animated.View pointerEvents="none" style={[rs.tabLine, line]} />
    </ScrollView>
  );
}

/** Round artist photo with a thin ring and the nickname under it. */
export function ArtistBubble({ author, size = 92 }: { author: Author; size?: number }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr('Профиль {username}', { username: author.username })}
      onPress={() => router.push({ pathname: '/artist/[username]', params: { username: author.username } })}
      style={({ pressed }) => [{ width: size + 8, alignItems: 'center', gap: 8 }, pressed && { opacity: 0.7 }]}
    >
      <View style={[rs.bubbleRing, { width: size + 8, height: size + 8, borderRadius: (size + 8) / 2 }]}>
        <Avatar uri={author.avatarUrl} name={author.firstName || author.username} diameter={size} />
      </View>
      <Text numberOfLines={2} style={rs.bubbleName}>
        {author.username}
      </Text>
    </Pressable>
  );
}

/**
 * A track of «Сцена» as a flat row: tap plays / pauses it, the arrow opens its page (beat, stems,
 * «Записать на этот бит»), holding it does the same.
 */
export function PostRow({
  post,
  queue,
  onChange,
  onLongPress,
}: {
  post: Post;
  queue: Post[];
  onChange: (p: Post) => void;
  onLongPress?: () => void;
}) {
  const current = useScenePlayer((s) => s.post?.id === post.id);
  const playing = useScenePlayer((s) => s.post?.id === post.id && s.playing);
  const open = () => router.push({ pathname: '/post/[id]', params: { id: post.id } });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${post.title}, ${post.author.username}${playing ? tr(', играет') : ''}`}
      accessibilityHint={tr('Нажми, чтобы слушать. Удерживай, чтобы открыть трек')}
      onPress={() => playPost(post, queue)}
      onLongPress={onLongPress ?? open}
      style={({ pressed }) => [rs.row, current && rs.rowOn, pressed && { opacity: 0.75 }]}
    >
      <View>
        <PostCover post={post} size={54} radius={12} />
        {playing ? (
          <View style={rs.veil}>
            <Pause size={20} color="#FFFFFF" fill="#FFFFFF" />
          </View>
        ) : null}
      </View>
      <Pressable onPress={open} style={{ flex: 1, minWidth: 0, gap: 2 }} accessibilityRole="link" accessibilityLabel={tr('Открыть {title}', { title: post.title })}>
        <Text numberOfLines={1} style={rs.rowTitle}>
          {post.title}
        </Text>
        <Text numberOfLines={1} style={rs.rowSub}>
          {post.author.username}
          {post.kind === 'set' ? tr(' · сет') : post.openStems ? tr(' · стемы') : ''}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={post.liked ? tr('Убрать лайк') : tr('Нравится')}
        onPress={() => toggleLike(post, onChange)}
        hitSlop={8}
      >
        <Heart
          size={22}
          strokeWidth={1.9}
          color={studio.textStrong}
          fill={post.liked ? studio.textStrong : 'transparent'}
        />
      </Pressable>
      <Text style={rs.rowTime}>{post.duration ? clock(post.duration) : '—'}</Text>
    </Pressable>
  );
}

const rs = StyleSheet.create({
  sectionRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 12 },
  sectionTitle: { ...font.heavy, fontSize: 28, letterSpacing: -0.8, color: studio.textStrong },
  tabsWrap: { flexGrow: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: studio.hairline },
  tabs: { flexGrow: 1, justifyContent: 'space-between', gap: 20 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 44 },
  tabText: { ...font.semibold, fontSize: 17, letterSpacing: -0.3 },
  tabCount: { ...font.medium, fontSize: 12, color: studio.textMuted, fontVariant: ['tabular-nums'] },
  tabLine: { position: 'absolute', left: 0, bottom: 0, width: 100, height: 2.5, borderRadius: 2, backgroundColor: studio.textStrong },
  bubbleRing: { borderWidth: 1.5, borderColor: studio.outline, alignItems: 'center', justifyContent: 'center' },
  bubbleName: { ...font.semibold, fontSize: 14, color: studio.textPrimary, textAlign: 'center' },
  row: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, borderRadius: 18 },
  rowOn: { backgroundColor: studio.panelRaised },
  veil: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: { ...font.bold, fontSize: 17, letterSpacing: -0.3, color: studio.textStrong },
  rowSub: { ...font.regular, fontSize: 14, color: studio.textSecondary },
  rowTime: { ...font.semibold, fontSize: 15, minWidth: 40, textAlign: 'right', color: studio.textSecondary, fontVariant: ['tabular-nums'] },
});
