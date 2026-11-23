// Bottom block, floating over the content: the mini-player pill on top, and under it a glass island
// with icon tabs plus a separate white «+» on the right edge. The highlight glides between tabs and
// can be dragged: it follows the finger across the island and opens the tab it is let go on, like
// the tab bar in the video the user sent (2026-11-11).
// Profile lives in the top-right avatar.
import type { BottomTabBarProps } from 'expo-router/tabs';
import { Disc3, House, LibraryBig, Plus, Search } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { pickAndProcess } from '@/lib/upload';
import { spacing, studio } from '@/theme';
import { Glass } from './Glass';
import { MINI_H, MiniPlayer } from './MiniPlayer';

const ISLAND_H = 64;

/** House icon. Active: filled roof and walls, the door stays an empty cut-out (user asked, 2026-11-09). */
function HomeIcon({ focused }: { focused: boolean }) {
  const color = focused ? studio.textStrong : studio.textSecondary;
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Path
        d="M3.5 10.2 12 3.2l8.5 7V19.5a1.5 1.5 0 0 1-1.5 1.5h-4.2v-5.6a1 1 0 0 0-1-1h-3.6a1 1 0 0 0-1 1V21H5a1.5 1.5 0 0 1-1.5-1.5z"
        fill={focused ? color : 'none'}
        stroke={color}
        strokeWidth={focused ? 1.4 : 1.8}
        strokeLinejoin="round"
      />
    </Svg>
  );
}
const PAD = 6;
const ICONS: Record<string, { Icon: typeof House; label: string }> = {
  index: { Icon: House, label: 'Главная' },
  studio: { Icon: Disc3, label: 'Студия' },
  search: { Icon: Search, label: 'Поиск' },
  library: { Icon: LibraryBig, label: 'Медиатека' },
};

/** Space screens leave at the bottom so content can scroll out from under the floating block. */
export const BOTTOM_SPACE = ISLAND_H + MINI_H + spacing[3] * 3 + 24;

export function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const [width, setWidth] = useState(0);
  const count = state.routes.length;
  // The tabs row is already inside the island's padding: its own width splits evenly per tab.
  const slot = width > 0 ? width / count : 0;
  const x = useSharedValue(0);

  /** 1 while a finger is on the island: the highlight swells a little, like a drop under glass. */
  const held = useSharedValue(0);
  /** Last finger position inside the tabs row (the end event does not always carry it). */
  const finger = useSharedValue(0);
  const spring = { damping: 18, stiffness: 180, mass: 0.7 };

  useEffect(() => {
    x.set(withSpring(state.index * slot, spring));
  }, [state.index, slot, x]);

  // The handlers below run on touch, not during render; the React Compiler lint cannot tell (same as
  // in useSlider), so its render-purity rules are off for this block.
  /* eslint-disable react-hooks/refs, react-hooks/immutability, react-hooks/purity */
  // The gesture opens tabs; the buttons' own onPress stays for screen readers. A press that comes
  // right after the gesture (the same touch, seen by the button where the drag began) is ignored,
  // or a drag would jump back to the tab it started on.
  const handledAt = useRef(0);
  const open = (i: number) => {
    handledAt.current = Date.now();
    const route = state.routes[i];
    if (route && state.index !== i) navigateToTab(route.key);
  };

  // One gesture for taps and drags: the highlight goes to the finger at once and follows it.
  const pan = Gesture.Pan()
    .minDistance(0)
    .enabled(slot > 0)
    .onBegin((e) => {
      finger.set(e.x);
      held.set(withSpring(1, spring));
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
  /* eslint-enable react-hooks/refs, react-hooks/immutability, react-hooks/purity */

  const highlight = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { scaleX: 1 + held.value * 0.1 }, { scaleY: 1 + held.value * 0.14 }],
    backgroundColor: `rgba(255,255,255,${0.14 + held.value * 0.08})`,
  }));

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { paddingBottom: Math.max(insets.bottom - 6, spacing[3]) }]}>
      <MiniPlayer />
      <View style={styles.row}>
        <Glass strong island glow style={styles.island}>
          <GestureDetector gesture={pan}>
          <View style={styles.tabs} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
            {slot > 0 && <Animated.View style={[styles.highlight, { width: slot }, highlight]} />}
            {state.routes.map((route, i) => {
              const focused = state.index === i;
              const meta = ICONS[route.name] ?? ICONS.index;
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
                  {route.name === 'index' ? (
                    <HomeIcon focused={focused} />
                  ) : (
                    <meta.Icon
                      size={24}
                      strokeWidth={focused ? 2.2 : 1.8}
                      color={focused ? studio.textStrong : studio.textSecondary}
                    />
                  )}
                </Pressable>
              );
            })}
          </View>
          </GestureDetector>
        </Glass>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Загрузить трек"
          onPress={() => pickAndProcess()}
          style={({ pressed }) => [styles.plus, { transform: [{ scale: pressed ? 0.92 : 1 }] }]}
        >
          <Plus size={28} color={studio.onPrimary} strokeWidth={2.2} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: spacing[4], gap: spacing[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  island: { flex: 1, height: ISLAND_H, borderRadius: ISLAND_H / 2, padding: PAD },
  tabs: { flex: 1, flexDirection: 'row' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  highlight: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: (ISLAND_H - PAD * 2) / 2,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  plus: {
    width: ISLAND_H,
    height: ISLAND_H,
    borderRadius: ISLAND_H / 2,
    backgroundColor: studio.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#FFFFFF',
    shadowOpacity: 0.25,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 0 },
  },
});
