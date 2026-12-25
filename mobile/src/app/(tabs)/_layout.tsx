import { Tabs } from 'expo-router';

import { GlassBackground } from '@/components/LiquidGlass';
import { TabBar } from '@/components/TabBar';
import { studio } from '@/theme';
import { tr } from '@/lib/i18n';

export default function TabsLayout() {
  return (
    <Tabs
      screenLayout={({ route, children }) => <GlassBackground name={route.name}>{children}</GlassBackground>}
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: studio.backgroundBody },
        animation: 'fade',
        freezeOnBlur: true,
      }}
    >
      {/* index = the home carousel (2026-12-24), so «/» and every sign-in land on it. */}
      <Tabs.Screen name="index" options={{ title: tr('Создать') }} />
      <Tabs.Screen name="scene" options={{ title: tr('Сцена') }} />
      <Tabs.Screen name="search" options={{ title: tr('Поиск') }} />
      <Tabs.Screen name="library" options={{ title: tr('Медиатека') }} />
    </Tabs>
  );
}
