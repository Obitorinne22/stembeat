// «Недавно слушали» (2026-12-24 reference): a dark panel that drops from the top over the home
// carousel. Rows of cover, title, subtitle, heart and length; the playing track sits on a raised
// plate with a pause glyph over its cover. Rows come in pages of four that are flipped sideways.
// Tap the dim area below, the grabber, or drag the panel up to close. Transforms only.
import { Image } from 'expo-image';
import { Heart, Pause } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { coverUri } from '@/lib/files';
import { formatTime, load, play, toggle, usePlayer } from '@/lib/player';
import { presetById } from '@/lib/presets';
import { useStore, type Track } from '@/lib/store';
import { font, spacing, studio } from '@/theme';
import { CoverDisc } from './CoverDisc';

const PER_PAGE = 4;
const ROW_H = 72;

export function RecentPanel({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick?: (t: Track) => void;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const tracks = useStore((s) => s.tracks);
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  const [y] = useState(() => new Animated.Value(open ? 1 : 0));

  useEffect(() => {
    Animated.timing(y, {
      toValue: open ? 1 : 0,
      duration: open ? 360 : 240,
      easing: open ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !open) setMounted(false);
    });
  }, [open, y]);

  const pages = useMemo(() => {
    const out: Track[][] = [];
    for (let i = 0; i < tracks.length; i += PER_PAGE) out.push(tracks.slice(i, i + PER_PAGE));
    return out;
  }, [tracks]);
  const [page, setPage] = useState(0);

  const panelW = width - spacing[3] * 2;
  const inner = panelW - spacing[4] * 2;
  const panelH = insets.top + 96 + Math.min(PER_PAGE, Math.max(1, tracks.length)) * ROW_H + 40;

  // Drag the panel up to close it.
  const [drag] = useState(() => new Animated.Value(0));
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  // The handlers run on touch, not during render (same lint false positive as in TabBar).
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy < -8 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_, g) => drag.setValue(Math.min(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy < -60 || g.vy < -0.6) {
          drag.setValue(0);
          closeRef.current();
        } else Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start();
      },
    }),
  );

  if (!mounted) return null;
  const translateY = Animated.add(
    y.interpolate({ inputRange: [0, 1], outputRange: [-panelH - 20, 0] }),
    drag,
  );

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={open ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, { opacity: y }]}>
        <Pressable accessibilityLabel="Закрыть" style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>
      <Animated.View
        {...pan.panHandlers}
        style={[styles.panel, { width: panelW, paddingTop: insets.top + spacing[6], transform: [{ translateY }] }]}
      >
        <Text accessibilityRole="header" style={styles.heading}>
          Недавно слушали
        </Text>
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / inner))}
          style={{ marginTop: spacing[3] }}
        >
          {pages.map((list, p) => (
            <View key={p} style={{ width: inner }}>
              {list.map((t, i) => (
                <Row
                  key={t.id}
                  track={t}
                  last={i === list.length - 1}
                  onPress={() => {
                    onPick?.(t);
                    onClose();
                  }}
                />
              ))}
            </View>
          ))}
        </ScrollView>
        {pages.length > 1 ? (
          <View style={styles.dots}>
            {pages.map((_, i) => (
              <View key={i} style={[styles.dotPage, i === page && styles.dotOn]} />
            ))}
          </View>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel="Свернуть" onPress={onClose} hitSlop={12} style={styles.grabberHit}>
          <View style={styles.grabber} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

function Row({ track, last, onPress }: { track: Track; last: boolean; onPress: () => void }) {
  const current = usePlayer((s) => s.trackId === track.id);
  const playing = usePlayer((s) => s.playing && s.trackId === track.id);
  const uri = coverUri(track);
  const ready = track.status === 'done';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${track.title}${playing ? ', играет' : ''}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, current && styles.rowOn, !current && !last && styles.rowLine, pressed && { opacity: 0.75 }]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playing ? 'Пауза' : 'Слушать'}
        disabled={!ready}
        onPress={() => {
          if (current) toggle();
          else {
            load(track);
            void play();
          }
        }}
      >
        {uri ? (
          <Image source={{ uri }} style={styles.cover} contentFit="cover" />
        ) : (
          <CoverDisc size={52} seed={track.id} style={styles.cover} />
        )}
        {playing ? (
          <View style={styles.coverVeil}>
            <Pause size={20} color="#FFFFFF" fill="#FFFFFF" />
          </View>
        ) : null}
      </Pressable>
      <View style={styles.copy}>
        <Text numberOfLines={1} style={styles.title}>
          {track.title}
        </Text>
        <Text numberOfLines={1} style={styles.sub}>
          {track.status !== 'done' ? 'Делится…' : track.preset ? (presetById(track.preset)?.label ?? 'Свой микс') : 'Свой микс'}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={track.liked ? 'Убрать из любимых' : 'В любимые'}
        hitSlop={8}
        onPress={() => useStore.getState().updateTrack(track.id, { liked: !track.liked })}
      >
        <Heart
          size={22}
          strokeWidth={1.9}
          color={studio.textStrong}
          fill={track.liked ? studio.textStrong : 'transparent'}
        />
      </Pressable>
      <Text style={styles.time}>{track.duration ? formatTime(track.duration) : '—'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scrim: { backgroundColor: 'rgba(0,0,0,0.5)' },
  panel: {
    position: 'absolute',
    top: 0,
    alignSelf: 'center',
    paddingHorizontal: spacing[4],
    paddingBottom: spacing[3],
    borderBottomLeftRadius: 34,
    borderBottomRightRadius: 34,
    backgroundColor: studio.backgroundSheet,
    borderWidth: StyleSheet.hairlineWidth,
    borderTopWidth: 0,
    borderColor: studio.hairline,
    shadowColor: '#000',
    shadowOpacity: 0.6,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 16 },
    elevation: 20,
  },
  heading: { ...font.heavy, fontSize: 30, letterSpacing: -0.8, color: studio.textStrong, paddingHorizontal: spacing[1] },
  row: { height: ROW_H, flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: spacing[2] },
  rowOn: { backgroundColor: studio.panelRaised, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: studio.hairline },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: studio.hairline },
  cover: { width: 52, height: 52, borderRadius: 11, borderWidth: 0 },
  coverVeil: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  title: { ...font.bold, fontSize: 17, letterSpacing: -0.3, color: studio.textStrong },
  sub: { ...font.regular, fontSize: 14, color: studio.textSecondary },
  time: { ...font.semibold, fontSize: 15, color: studio.textSecondary, minWidth: 40, textAlign: 'right', fontVariant: ['tabular-nums'] },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: spacing[2] },
  dotPage: { width: 6, height: 6, borderRadius: 3, backgroundColor: studio.outline },
  dotOn: { backgroundColor: studio.textPrimary },
  grabberHit: { alignSelf: 'center', paddingTop: spacing[3], paddingBottom: spacing[1] },
  grabber: { width: 40, height: 4, borderRadius: 2, backgroundColor: studio.textMuted },
});
