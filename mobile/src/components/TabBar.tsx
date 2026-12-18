import type { BottomTabBarProps } from 'expo-router/tabs';
import { AudioLines, LibraryBig, Music2, Search } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { spacing, studio } from '@/theme';
import { MINI_H, MiniPlayer } from './MiniPlayer';

const ICONS: Record<string, { Icon: typeof Music2; label: string }> = {
  create: { Icon: Music2, label: 'Создать' },
  index: { Icon: AudioLines, label: 'Сцена' },
  search: { Icon: Search, label: 'Поиск' },
  library: { Icon: LibraryBig, label: 'Работы' },
};

export const BOTTOM_SPACE = 58 + MINI_H + spacing[3] * 3 + 24;

/**
 * A deliberately quiet tab bar: stable targets, visible labels, no drag-to-navigate gesture,
 * and no duplicate upload button. The Create tab owns the primary action.
 */
export function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom - 6, spacing[3]) }]}>
      <MiniPlayer />
      <View style={styles.bar}>
        {state.routes.filter((route) => route.name !== 'studio').map((route) => {
          const focused = state.routes[state.index]?.key === route.key;
          const meta = ICONS[route.name] ?? ICONS.create;
          const Icon = meta.Icon;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityLabel={meta.label}
              accessibilityState={{ selected: focused }}
              onPress={() => { if (!focused) navigateToTab(route.key); }}
              style={styles.tab}
            >
              <Icon size={21} strokeWidth={focused ? 2.3 : 1.8} color={focused ? studio.textStrong : studio.textMuted} />
              <Text style={[styles.label, { color: focused ? studio.textStrong : studio.textMuted }]}>{meta.label}</Text>
              {focused ? <View style={styles.activeMark} /> : <View style={styles.inactiveMark} />}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: spacing[4], gap: spacing[2] },
  bar: {
    minHeight: 62,
    borderRadius: 20,
    backgroundColor: '#171717',
    borderWidth: 1,
    borderColor: '#FFFFFF12',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 5,
    paddingVertical: 6,
  },
  tab: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 3 },
  label: { fontSize: 10, fontWeight: '600' },
  activeMark: { position: 'absolute', bottom: -3, width: 4, height: 4, borderRadius: 2, backgroundColor: studio.red },
  inactiveMark: { position: 'absolute', bottom: -3, width: 4, height: 4, borderRadius: 2, backgroundColor: 'transparent' },
});
