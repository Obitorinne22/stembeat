// «Недавно слушали» (2026-12-24 reference): a dark panel that drops from the top over the home
// carousel, about half the screen high. The last ten tracks listened to, scrolled up and down (user,
// 2026-12-25; it was sideways pages of four). The playing track sits on a raised plate with a pause
// glyph over its cover. It is pulled down from the pill and pushed back up by its heading or by the
// strip with the grabber, so closing never fights the list. A tap on the dim area also closes.
// Transforms and opacity only.
import { Image } from 'expo-image';
import { Heart, Pause } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, type GestureType } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { coverUri } from '@/lib/files';
import { formatTime, load, play, toggle, usePlayer } from '@/lib/player';
import { presetById } from '@/lib/presets';
import { recentTracks, useStore, type Track } from '@/lib/store';
import { font, spacing, studio, themed, isLight } from '@/theme';
import { CoverDisc } from './CoverDisc';
import { Grabber } from './Grabber';
import { LiquidGlass } from './LiquidGlass';
import { flyTime } from './pull';
import { tr } from '@/lib/i18n';

const SHOWN = 10;
const ROW_H = 72;
const HEAD_H = 72;
const GRAB_H = 40;

/** 0 = hidden above the screen, 1 = fully open. The home screen owns it: its «Недавнее» pill pulls the
 * panel down with the finger, the panel itself is pushed back up the same way. */
export function useRecentPanel() {
  const at = useSharedValue(0);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const count = useStore((s) => s.tracks.length);
  const panelH = Math.min(Math.round(height * 0.54), insets.top + HEAD_H + Math.min(SHOWN, Math.max(1, count)) * ROW_H + GRAB_H);
  const from = useSharedValue(0);
  const wasOpen = useSharedValue(false);
  const [open, setOpen] = useState(false);

  const show = useCallback(() => {
    setOpen(true);
    at.set(withTiming(1, { duration: 320, easing: Easing.out(Easing.cubic) }));
  }, [at]);
  const hide = useCallback(() => {
    at.set(withTiming(0, { duration: 240, easing: Easing.in(Easing.quad) }, (done) => {
      if (done) scheduleOnRN(setOpen, false);
    }));
  }, [at]);

  // One movement for both directions: the panel sticks to the finger and on release keeps going the
  // way the finger went. It is never put back first, so it cannot jump and close twice.
  const makeGesture = useCallback(
    (dir: 'up' | 'down'): GestureType => {
      const pan = Gesture.Pan()
        .failOffsetX([-16, 16])
        .onStart((e) => {
          wasOpen.set(at.get() > 0.5);
          from.set(at.get() - e.translationY / panelH);
          scheduleOnRN(setOpen, true);
        })
        .onUpdate((e) => at.set(Math.max(0, Math.min(1, from.get() + e.translationY / panelH))))
        .onEnd((e) => {
          const open = Math.abs(e.velocityY) > 350 ? e.velocityY > 0 : at.get() > (wasOpen.get() ? 0.85 : 0.2);
          const left = (open ? 1 - at.get() : at.get()) * panelH;
          at.set(
            withTiming(open ? 1 : 0, { duration: flyTime(left, e.velocityY), easing: Easing.out(Easing.quad) }, (done) => {
              if (done && !open) scheduleOnRN(setOpen, false);
            }),
          );
        })
        .onFinalize((_, ok) => {
          // Taken over by the system half way: settle on the nearer side.
          if (!ok && at.get() > 0 && at.get() < 1) at.set(withTiming(at.get() > 0.5 ? 1 : 0, { duration: 180 }));
        });
      return dir === 'up' ? pan.activeOffsetY(-6).failOffsetY(12) : pan.activeOffsetY(6).failOffsetY(-12);
    },
    [at, from, panelH, wasOpen],
  );
  return { at, open, show, hide, makeGesture, panelH };
}

export function RecentPanel({ panel, behind, onPick }: { panel: ReturnType<typeof useRecentPanel>; behind?: ReactNode; onPick?: (t: Track) => void }) {
  const { at, open, hide, makeGesture, panelH } = panel;
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const tracks = useStore((s) => s.tracks);
  const heard = useStore((s) => s.heard);
  const list = useMemo(() => recentTracks(tracks, heard, SHOWN), [tracks, heard]);
  const panelW = width - spacing[3] * 2;
  const byHead = useMemo(() => makeGesture('up'), [makeGesture]);
  const byGrabber = useMemo(() => makeGesture('up'), [makeGesture]);
  const move = useAnimatedStyle(() => ({ transform: [{ translateY: (at.value - 1) * (panelH + 30) }] }));
  const dim = useAnimatedStyle(() => ({ opacity: at.value }));

  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      hide();
      return true;
    });
    return () => sub.remove();
  }, [open, hide]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={open ? 'auto' : 'none'} accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, dim]}>
        <Pressable accessibilityLabel={tr('Закрыть')} style={StyleSheet.absoluteFill} onPress={hide} />
      </Animated.View>
      <Animated.View style={[styles.panel, { width: panelW, height: panelH }, move]}>
        {/* Runs on above the screen's edge, so only the lower corners are round. */}
        <LiquidGlass radius={34} style={styles.glass} behind={behind} />
        <GestureDetector gesture={byHead}>
          <View collapsable={false} style={[styles.head, { height: insets.top + HEAD_H }]}>
            <Text accessibilityRole="header" style={styles.heading}>
              {tr('Недавно слушали')}
            </Text>
          </View>
        </GestureDetector>
        <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: spacing[3] }}>
          {list.map((t, i) => (
            <Row
              key={t.id}
              track={t}
              last={i === list.length - 1}
              onPress={() => {
                onPick?.(t);
                hide();
              }}
            />
          ))}
        </ScrollView>
        <GestureDetector gesture={byGrabber}>
          <View collapsable={false} style={styles.foot}>
            <Grabber label={tr('Свернуть')} onClose={hide} />
          </View>
        </GestureDetector>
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
      accessibilityLabel={`${track.title}${playing ? tr(', играет') : ''}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, current && styles.rowOn, !current && !last && styles.rowLine, pressed && { opacity: 0.75 }]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playing ? tr('Пауза') : tr('Слушать')}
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
          <CoverDisc size={52} style={styles.cover} />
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
          {track.status !== 'done' ? tr('Делится…') : track.preset ? (presetById(track.preset)?.label ?? tr('Свой микс')) : tr('Свой микс')}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={track.liked ? tr('Убрать из любимых') : tr('В любимые')}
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

const styles = themed(() => StyleSheet.create({
  scrim: { backgroundColor: `rgba(0,0,0,${isLight() ? 0.25 : 0.5})` },
  panel: { position: 'absolute', top: 0, alignSelf: 'center', borderBottomLeftRadius: 34, borderBottomRightRadius: 34, overflow: 'hidden' },
  glass: { position: 'absolute', left: 0, right: 0, bottom: 0, top: -60 },
  head: { justifyContent: 'flex-end', paddingBottom: spacing[3], paddingHorizontal: spacing[5] },
  heading: { ...font.heavy, fontSize: 30, letterSpacing: -0.8, color: studio.textStrong },
  foot: { height: GRAB_H, justifyContent: 'center' },
  row: { height: ROW_H, flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: spacing[2] },
  rowOn: { backgroundColor: studio.glass, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: studio.hairline },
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
}));
