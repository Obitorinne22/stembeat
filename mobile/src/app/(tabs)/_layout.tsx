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
        // Soft cross-fade between tabs instead of a hard cut, and hidden tabs stop re-rendering
        // (player ticks, feeds) so the visible one stays smooth (user asked, 2026-11-23).
        animation: 'fade',
        freezeOnBlur: true,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Главная' }} />
      <Tabs.Screen name="studio" options={{ title: 'Студия' }} />
      <Tabs.Screen name="search" options={{ title: 'Поиск' }} />
      <Tabs.Screen name="library" options={{ title: 'Медиатека' }} />
    </Tabs>
  );
}
