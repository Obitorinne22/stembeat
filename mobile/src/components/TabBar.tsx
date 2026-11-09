// Bottom bar: Главная · «+» · Медиатека. The «+» sits exactly in the middle:
// the two tabs take equal flex: 1 columns on either side of it. Profile lives in the top-right avatar.
import type { BottomTabBarProps } from 'expo-router/tabs';
import { Plus } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { pickAndProcess } from '@/lib/upload';
import { GUTTER, spacing, studio, type } from '@/theme';
import { MiniPlayer } from './MiniPlayer';

const LABELS: Record<string, string> = { index: 'Главная', library: 'Медиатека' };

export function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const tab = (index: number) => {
    const route = state.routes[index];
    if (!route) return <View style={styles.side} />;
    const focused = state.index === index;
    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        onPress={() => {
          if (!focused) navigateToTab(route.key);
        }}
        style={styles.side}
      >
        <Text style={[type.tab, { fontSize: 13, color: focused ? studio.textStrong : studio.textSecondary }]}>
          {LABELS[route.name] ?? route.name}
        </Text>
        <View style={[styles.dot, { backgroundColor: focused ? studio.textStrong : 'transparent' }]} />
      </Pressable>
    );
  };

  return (
    <View style={{ backgroundColor: studio.backgroundBody }}>
      <MiniPlayer />
      <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, spacing[4]) }]}>
        {tab(0)}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Загрузить трек"
          onPress={() => pickAndProcess()}
          style={({ pressed }) => [styles.plus, { transform: [{ scale: pressed ? 0.94 : 1 }] }]}
        >
          <Plus size={24} color={studio.onPrimary} strokeWidth={2.2} />
        </Pressable>
        {tab(1)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: spacing[2],
    paddingHorizontal: GUTTER,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: studio.hairline,
  },
  side: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 6, minHeight: 44, justifyContent: 'center' },
  dot: { width: 4, height: 4, borderRadius: 2 },
  plus: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: studio.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#FFFFFF',
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 0 },
  },
});
