import { Tabs } from 'expo-router';

import { TabBar } from '@/components/TabBar';
import { studio } from '@/theme';

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: studio.backgroundBody },
        animation: 'fade',
        freezeOnBlur: true,
      }}
    >
      {/* index = the home carousel (2026-12-24), so «/» and every sign-in land on it. */}
      <Tabs.Screen name="index" options={{ title: 'Создать' }} />
      <Tabs.Screen name="scene" options={{ title: 'Сцена' }} />
      <Tabs.Screen name="search" options={{ title: 'Поиск' }} />
      <Tabs.Screen name="library" options={{ title: 'Медиатека' }} />
      <Tabs.Screen name="studio" options={{ href: null }} />
    </Tabs>
  );
}
