import { Tabs } from 'expo-router';

import { TabBar } from '@/components/TabBar';
import { studio } from '@/theme';

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: studio.backgroundBody } }}
    >
      <Tabs.Screen name="index" options={{ title: 'Главная' }} />
      <Tabs.Screen name="studio" options={{ title: 'Студия' }} />
      <Tabs.Screen name="search" options={{ title: 'Поиск' }} />
      <Tabs.Screen name="library" options={{ title: 'Медиатека' }} />
    </Tabs>
  );
}
