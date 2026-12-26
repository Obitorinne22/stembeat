import { router, Tabs } from 'expo-router';

import { GlassBackground } from '@/components/LiquidGlass';
import { PullUp, type Playing } from '@/components/PullUp';
import { TabBar } from '@/components/TabBar';
import { useScenePlayer } from '@/lib/scenePlayer';
import { useStore } from '@/lib/store';
import { studio } from '@/theme';
import { tr } from '@/lib/i18n';
import { PlayerPanel } from '../player/[id]';
import { PostPanel } from '../post/[id]';

/** The full player of what the mini-player shows, while a finger pulls it up. */
function Unfolding({ what }: { what: Playing }) {
  const track = useStore((s) => s.nowPlayingId);
  const post = useScenePlayer((s) => s.post?.id);
  if (what === 'scene') return post ? <PostPanel key={post} id={post} /> : null;
  return track ? <PlayerPanel key={track} id={track} /> : null;
}

function openPulled(what: Playing) {
  // Asked now, not when the pull began: the next track may have started meanwhile.
  const id = what === 'scene' ? useScenePlayer.getState().post?.id : useStore.getState().nowPlayingId;
  if (id) router.push({ pathname: what === 'scene' ? '/post/[id]' : '/player/[id]', params: { id, up: '1' } });
}

const unfolding = (what: Playing) => <Unfolding what={what} />;

export default function TabsLayout() {
  return (
    <PullUp panel={unfolding} open={openPulled}>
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
    </PullUp>
  );
}
