// Bottom block: the white dock (2026-12-24 reference, user: «белые панельки внизу оставить, красиво
// обыграть»). A paper-white panel with rounded top corners closes the black screen from below; on it
// the mini-player card and under it a white island with icon tabs plus a black «+» on the right.
//
// Brought back as it was before 2026-12-16 (user asked, 2026-12-21): the highlight glides between
// tabs and can be dragged, it follows the finger across the island and opens the tab it is let go
// on, so the menu is swiped through in one touch (the Telegram tab bar video, 2026-11-11).
//
// While a track is being split the «+» shows it: a small percent inside the white disc and a ring
// around the disc that fills with the progress. The mini-player above stays the player.
import type { BottomTabBarProps } from 'expo-router/tabs';
import { router } from 'expo-router';
import { AudioLines, LibraryBig, Music2, Plus, Search } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useStore } from '@/lib/store';
import { pickAndProcess } from '@/lib/upload';
import { dock, font, spacing, studio } from '@/theme';
import { MINI_H, MiniPlayer } from './MiniPlayer';
import { ProgressRing } from './ProgressRing';

const ISLAND_H = 58;
const PAD = 5;
/** Hidden from the bar (opened from Создать), still a route of the tabs navigator. */
const HIDDEN = new Set(['studio']);

const ICONS: Record<string, { Icon: typeof Music2; label: string }> = {
  create: { Icon: Music2, label: 'Создать' },
  index: { Icon: AudioLines, label: 'Сцена' },
  search: { Icon: Search, label: 'Поиск' },
  library: { Icon: LibraryBig, label: 'Медиатека' },
};

/** Space screens leave at the bottom so content can scroll out from under the floating block. */
export const BOTTOM_SPACE = ISLAND_H + MINI_H + spacing[3] * 3 + 40;

const spring = { damping: 18, stiffness: 180, mass: 0.7 };

export function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const [width, setWidth] = useState(0);
  const routes = state.routes.filter((r) => !HIDDEN.has(r.name));
  const count = routes.length;
  const activeKey = state.routes[state.index]?.key;
  const active = routes.findIndex((r) => r.key === activeKey);
  // The tabs row is already inside the island's padding: its own width splits evenly per tab.
  const slot = width > 0 ? width / count : 0;
  const x = useSharedValue(0);
  /** 1 while a finger is on the island: the highlight swells a little, like a drop under glass. */
  const held = useSharedValue(0);
  /** Last finger position inside the tabs row (the end event does not always carry it). */
  const finger = useSharedValue(0);
  /** 0 when no tab of the bar is open (the hidden Студия): the highlight fades out. */
  const shown = useSharedValue(active >= 0 ? 1 : 0);

  useEffect(() => {
    if (active >= 0) x.set(withSpring(active * slot, spring));
    shown.set(withSpring(active >= 0 ? 1 : 0, spring));
  }, [active, slot, x, shown]);

  // The handlers below run on touch, not during render; the React Compiler lint cannot tell (same as
  // in useSlider), so its render-purity rules are off for this block.
  /* eslint-disable react-hooks/refs, react-hooks/purity */
  // The gesture opens tabs; the buttons' own onPress stays for screen readers. A press that comes
  // right after the gesture (the same touch, seen by the button where the drag began) is ignored,
  // or a drag would jump back to the tab it started on.
  const handledAt = useRef(0);
  const open = (i: number) => {
    handledAt.current = Date.now();
    const route = routes[i];
    if (route && route.key !== activeKey) navigateToTab(route.key);
  };

  // One gesture for taps and drags: the highlight goes to the finger at once and follows it.
  const pan = Gesture.Pan()
    .minDistance(0)
    .enabled(slot > 0)
    .onBegin((e) => {
      finger.set(e.x);
      held.set(withSpring(1, spring));
      shown.set(withSpring(1, spring));
      x.set(withSpring(Math.max(0, Math.min(e.x - slot / 2, slot * (count - 1))), spring));
    })
    .onUpdate((e) => {
      finger.set(e.x);
      x.set(Math.max(0, Math.min(e.x - slot / 2, slot * (count - 1))));
    })
    .onFinalize(() => {
      const i = Math.max(0, Math.min(Math.floor(finger.get() / slot), count - 1));
      x.set(withSpring(i * slot, spring));
      held.set(withSpring(0, spring));
      scheduleOnRN(open, i);
    });
  /* eslint-enable react-hooks/refs, react-hooks/purity */

  // Transforms and opacity only (never width/left with Reanimated in this app, see reveal.ts).
  const highlight = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ translateX: x.value }, { scaleX: 1 + held.value * 0.1 }, { scaleY: 1 + held.value * 0.14 }],
    backgroundColor: held.value > 0.01 ? `rgba(10,10,10,${0.08 + held.value * 0.05})` : dock.highlight,
  }));

  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom - 4, spacing[3]) }]}>
      <MiniPlayer />
      <View style={styles.row}>
        <View style={styles.island}>
          <GestureDetector gesture={pan}>
            <View style={styles.tabs} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
              {slot > 0 && (
                <Animated.View pointerEvents="none" style={[styles.highlight, { width: slot }, highlight]}>
                  <View style={styles.dot} />
                </Animated.View>
              )}
              {routes.map((route, i) => {
                const focused = i === active;
                const meta = ICONS[route.name] ?? ICONS.create;
                return (
                  <Pressable
                    key={route.key}
                    accessibilityRole="tab"
                    accessibilityLabel={meta.label}
                    accessibilityState={{ selected: focused }}
                    onPress={() => {
                      if (!focused && Date.now() - handledAt.current > 500) navigateToTab(route.key);
                    }}
                    style={styles.tab}
                  >
                    <meta.Icon
                      size={23}
                      strokeWidth={focused ? 2.3 : 1.8}
                      color={focused ? dock.ink : dock.iconMuted}
                    />
                  </Pressable>
                );
              })}
            </View>
          </GestureDetector>
        </View>
        <PlusButton />
      </View>
    </View>
  );
}

/**
 * White «+»: picks a track. While one is being split it turns into its progress (user asked,
 * 2026-12-21): a small percent in the disc and a ring around it; a tap opens the progress screen.
 */
function PlusButton() {
  const busy = useStore((s) => s.tracks.find((t) => t.status === 'queued' || t.status === 'running'));
  const pct = busy ? Math.max(0, Math.min(100, Math.round(busy.progress * 100))) : 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={busy ? `Трек делится: ${pct}%. Открыть` : 'Загрузить трек'}
      onPress={() => {
        if (busy) router.push({ pathname: '/processing/[id]', params: { id: busy.id } });
        else void pickAndProcess();
      }}
      style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.92 : 1 }] })}
    >
      {busy ? (
        <ProgressRing size={ISLAND_H} progress={busy.progress} stroke={3} color={dock.ink}>
          <View style={[styles.disc, styles.discBusy]}>
            <Text style={styles.pct} numberOfLines={1}>
              {pct}
              <Text style={styles.pctSign}>%</Text>
            </Text>
          </View>
        </ProgressRing>
      ) : (
        <View style={[styles.disc, styles.plus]}>
          <Plus size={27} color={dock.card} strokeWidth={2.3} />
        </View>
      )}
    </Pressable>
  );
}

const DISC_BUSY = ISLAND_H - 14;

const styles = StyleSheet.create({
  // The dock: paper-white, full width, rounded top corners and a soft shadow up into the black screen.
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: spacing[3],
    paddingHorizontal: spacing[3],
    gap: spacing[2],
    backgroundColor: dock.background,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    shadowColor: dock.shadow,
    shadowOpacity: 0.35,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -6 },
    elevation: 16,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  island: {
    flex: 1,
    height: ISLAND_H,
    borderRadius: ISLAND_H / 2,
    padding: PAD,
    backgroundColor: dock.island,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: dock.hairline,
  },
  tabs: { flex: 1, flexDirection: 'row' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  highlight: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: (ISLAND_H - PAD * 2) / 2,
    alignItems: 'center',
  },
  /** The brand red, as a tiny LED under the open tab (same dot as the logo's lattice). */
  dot: { position: 'absolute', bottom: 4, width: 4, height: 4, borderRadius: 2, backgroundColor: studio.red },
  disc: { backgroundColor: dock.ink, alignItems: 'center', justifyContent: 'center' },
  plus: { width: ISLAND_H, height: ISLAND_H, borderRadius: ISLAND_H / 2 },
  discBusy: { width: DISC_BUSY, height: DISC_BUSY, borderRadius: DISC_BUSY / 2 },
  pct: { ...font.numeric, fontSize: 12, color: dock.card, fontVariant: ['tabular-nums'] },
  pctSign: { fontSize: 9 },
});
