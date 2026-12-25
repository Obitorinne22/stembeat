// Bottom block: glass like Apple Music (user, 2026-12-25; before it a white dock). A capsule with the
// tabs and a round «+» float over the screen, the mini-player floats above them, content shows through.
//
// The highlight glides between tabs and can be dragged: it follows the finger across the island and
// opens the tab it is let go on (the Telegram tab bar video, 2026-11-11). While a finger holds it, it
// is a lens of clear glass above the icons: light runs over it and the icons under it grow. The user
// asked for the light by name: «перелистываешь ползуночек, и он как бы стеклом переливается».
//
// While a track is being split the «+» shows it: a small percent inside the disc and a ring around it.
import type { BottomTabBarProps } from 'expo-router/tabs';
import { GlassView } from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { AudioLines, LibraryBig, Music2, Plus, Search } from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useNotice } from '@/lib/notice';
import { useStore } from '@/lib/store';
import { pickAndImport } from '@/lib/upload';
import { dock, font, spacing, studio, themed, veil, shine, scheme, isLight } from '@/theme';
import { LIQUID, LiquidGlass } from './LiquidGlass';
import { MINI_H, MiniPlayer } from './MiniPlayer';
import { ProgressRing } from './ProgressRing';
import { tr } from '@/lib/i18n';

const ISLAND_H = 58;
const PAD = 5;

const ICONS: Record<string, { Icon: typeof Music2; label: string }> = {
  index: { Icon: Music2, get label() { return tr('Создать'); } },
  scene: { Icon: AudioLines, get label() { return tr('Сцена'); } },
  search: { Icon: Search, get label() { return tr('Поиск'); } },
  library: { Icon: LibraryBig, get label() { return tr('Медиатека'); } },
};

/** Space screens leave at the bottom so content can scroll out from under the floating block. */
export const BOTTOM_SPACE = ISLAND_H + MINI_H + spacing[3] * 3 + 40;

const spring = { damping: 18, stiffness: 180, mass: 0.7 };

export function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const [width, setWidth] = useState(0);
  const routes = state.routes;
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
  /** Which way the drag goes, -1…1: the light on the lens leans against it. */
  const lean = useSharedValue(0);
  const [holding, setHolding] = useState(false);
  const over = routes[state.index]?.name;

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
      scheduleOnRN(setHolding, true);
      shown.set(withSpring(1, spring));
      x.set(withSpring(Math.max(0, Math.min(e.x - slot / 2, slot * (count - 1))), spring));
    })
    .onUpdate((e) => {
      finger.set(e.x);
      lean.set(withTiming(Math.max(-1, Math.min(1, e.velocityX / 700)), { duration: 120 }));
      x.set(Math.max(0, Math.min(e.x - slot / 2, slot * (count - 1))));
    })
    .onFinalize(() => {
      const i = Math.max(0, Math.min(Math.floor(finger.get() / slot), count - 1));
      x.set(withSpring(i * slot, spring));
      held.set(withSpring(0, spring));
      lean.set(withSpring(0, spring));
      scheduleOnRN(setHolding, false);
      scheduleOnRN(open, i);
    });
  /* eslint-enable react-hooks/refs, react-hooks/purity */

  // Transforms and opacity only (never width/left with Reanimated in this app, see reveal.ts).
  const rest = useAnimatedStyle(() => ({
    opacity: shown.value * (1 - Math.min(1, held.value) * 0.75),
    transform: [{ translateX: x.value }, { scaleX: 1 + held.value * 0.1 }, { scaleY: 1 + held.value * 0.14 }],
  }));
  // Apple's glass dies under a parent with changing opacity, so its lens only moves and grows; the
  // drawn one fades in as well.
  const lens = useAnimatedStyle(() => ({
    opacity: LIQUID ? 1 : Math.max(0, Math.min(1, held.value)),
    transform: [{ translateX: x.value }, { scaleX: 1 + held.value * 0.16 + Math.abs(lean.value) * 0.08 }, { scaleY: 1 + held.value * 0.24 - Math.abs(lean.value) * 0.06 }],
  }));
  const shine = useAnimatedStyle(() => ({
    transform: [{ translateX: -lean.value * slot * 0.45 - (slot > 0 ? (x.value / slot - 1.5) * 10 : 0) }],
  }));

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { paddingBottom: Math.max(insets.bottom - 8, spacing[3]) }]}>
      {/* A soft shade so glass and icons read over a bright cover too. */}
      <LinearGradient pointerEvents="none" colors={[veil(0), veil(0.3), veil(0.6)]} style={styles.shade} />
      <Notice />
      <MiniPlayer over={over} />
      <View style={styles.row}>
        <LiquidGlass radius={ISLAND_H / 2} over={over} style={styles.island}>
          <GestureDetector gesture={pan}>
            <View style={styles.tabs} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
              {slot > 0 && <Animated.View pointerEvents="none" style={[styles.highlight, styles.rest, { width: slot }, rest]} />}
              {routes.map((route, i) => {
                const focused = i === active;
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
                    <TabIcon i={i} x={x} held={held} shown={shown} slot={slot}>
                      <meta.Icon size={23} strokeWidth={2.1} color={dock.ink} />
                    </TabIcon>
                  </Pressable>
                );
              })}
              {slot > 0 && (
                <Animated.View pointerEvents="none" style={[styles.highlight, { width: slot }, lens]}>
                  {LIQUID ? (
                    <GlassView
                      colorScheme={scheme()}
                      glassEffectStyle={{ style: holding ? 'clear' : 'none', animate: true, animationDuration: 0.22 }}
                      style={[StyleSheet.absoluteFill, { borderRadius: LENS_R }]}
                    />
                  ) : (
                    <View style={[StyleSheet.absoluteFill, styles.lens]}>
                      <Animated.View style={[styles.shine, shine]}>
                        <LinearGradient
                          colors={isLight() ? ['rgba(255,255,255,0)', 'rgba(255,255,255,0.9)', 'rgba(255,255,255,0.1)', 'rgba(255,255,255,0.6)', 'rgba(255,255,255,0)'] : ['rgba(255,255,255,0)', 'rgba(255,255,255,0.34)', 'rgba(255,255,255,0.04)', 'rgba(255,255,255,0.18)', 'rgba(255,255,255,0)']}
                          locations={[0.18, 0.4, 0.5, 0.6, 0.8]}
                          start={{ x: 0, y: 0.1 }}
                          end={{ x: 1, y: 0.9 }}
                          style={StyleSheet.absoluteFill}
                        />
                      </Animated.View>
                      <View style={[StyleSheet.absoluteFill, styles.rim]} />
                    </View>
                  )}
                </Animated.View>
              )}
            </View>
          </GestureDetector>
        </LiquidGlass>
        <PlusButton over={over} />
      </View>
    </View>
  );
}

/** «Добавлено в Медиатеку»: a line that comes and goes over the mini-player. */
function Notice() {
  const text = useNotice((s) => s.text);
  if (!text) return null;
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      entering={FadeIn.duration(180)}
      exiting={FadeOut.duration(220)}
      style={styles.notice}
    >
      <Text style={styles.noticeText}>{text}</Text>
    </Animated.View>
  );
}

/** An icon grows and lights up as the lens comes over it. */
function TabIcon({ i, x, held, shown, slot, children }: {
  i: number;
  x: SharedValue<number>;
  held: SharedValue<number>;
  shown: SharedValue<number>;
  slot: number;
  children: ReactNode;
}) {
  const style = useAnimatedStyle(() => {
    const near = slot > 0 ? Math.max(0, 1 - Math.abs(x.value / slot - i)) * shown.value : 0;
    return { opacity: interpolate(near, [0, 1], [0.62, 1], 'clamp'), transform: [{ scale: 1 + near * (0.04 + held.value * 0.2) }] };
  });
  return <Animated.View style={style}>{children}</Animated.View>;
}

/**
 * The round glass «+»: picks a track. While one is being split it turns into its progress (user asked,
 * 2026-12-21): a small percent in the disc and a ring around it; a tap opens the progress screen.
 */
function PlusButton({ over }: { over?: string }) {
  const busy = useStore((s) => s.tracks.find((t) => t.status === 'queued' || t.status === 'running'));
  const pct = busy ? Math.max(0, Math.min(100, Math.round(busy.progress * 100))) : 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={busy ? tr('Трек делится: {pct}%. Открыть', { pct }) : tr('Загрузить трек')}
      onPress={() => {
        if (busy) router.push({ pathname: '/processing/[id]', params: { id: busy.id } });
        else void pickAndImport();
      }}
      style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.92 : 1 }] })}
    >
      <LiquidGlass radius={ISLAND_H / 2} over={over} interactive style={styles.plus}>
        {busy ? (
          <ProgressRing size={ISLAND_H} progress={busy.progress} stroke={3} color={dock.ink}>
            <Text style={styles.pct} numberOfLines={1}>
              {pct}
              <Text style={styles.pctSign}>%</Text>
            </Text>
          </ProgressRing>
        ) : (
          // In a View: on the web a bare svg would lie under the glass.
          <View><Plus size={27} color={dock.ink} strokeWidth={2.2} /></View>
        )}
      </LiquidGlass>
    </Pressable>
  );
}

const LENS_R = (ISLAND_H - PAD * 2) / 2;

const styles = themed(() => StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: spacing[4], paddingTop: spacing[6], gap: spacing[2] },
  shade: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  // Outside the column: coming and going, it moves nothing under it.
  notice: { position: 'absolute', top: spacing[6] - 38 - spacing[2], alignSelf: 'center', height: 38, borderRadius: 19, paddingHorizontal: 16, justifyContent: 'center', backgroundColor: studio.primary },
  noticeText: { ...font.semibold, fontSize: 14, color: studio.onPrimary },
  island: { flex: 1, height: ISLAND_H, padding: PAD },
  tabs: { flex: 1, flexDirection: 'row' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  highlight: { position: 'absolute', top: 0, bottom: 0, left: 0, borderRadius: LENS_R },
  rest: { backgroundColor: shine(0.15) },
  lens: { borderRadius: LENS_R, overflow: 'hidden', backgroundColor: shine(0.07) },
  shine: { position: 'absolute', top: 0, bottom: 0, left: '-50%', width: '200%' },
  rim: { borderRadius: LENS_R, borderWidth: 1.2, borderColor: shine(0.34), borderTopColor: isLight() ? '#FFFFFF' : shine(0.75), borderBottomColor: shine(0.5) },
  plus: { width: ISLAND_H, height: ISLAND_H, alignItems: 'center', justifyContent: 'center' },
  pct: { ...font.numeric, fontSize: 13, color: dock.ink, fontVariant: ['tabular-nums'] },
  pctSign: { fontSize: 9 },
}));
