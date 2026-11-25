import { JetBrainsMono_400Regular, JetBrainsMono_600SemiBold } from '@expo-google-fonts/jetbrains-mono';
import { Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold } from '@expo-google-fonts/manrope';
import { Oswald_400Regular, Oswald_500Medium } from '@expo-google-fonts/oswald';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as ScreenOrientation from 'expo-screen-orientation';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { initAuth, useAuth } from '@/lib/auth';
import { loadServerChoice } from '@/lib/api';
import { resumePending } from '@/lib/jobs';
import { studio } from '@/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Oswald_400Regular,
    Oswald_500Medium,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    JetBrainsMono_400Regular,
    JetBrainsMono_600SemiBold,
  });

  const authReady = useAuth((s) => s.ready);
  const signedIn = useAuth((s) => !!s.user);
  const hasProfile = useAuth((s) => !!s.profile);
  const guest = useAuth((s) => s.guest);
  const showAuth = !signedIn && !guest;
  const showOnboarding = signedIn && !hasProfile;
  const inApp = (signedIn && hasProfile) || (!signedIn && guest);

  useEffect(() => {
    void initAuth();
    // The remembered server (cloud or the PC) first, so resumed tracks poll the right one.
    void loadServerChoice().finally(resumePending);
    // The app allows rotation only so the DJ console can go landscape; every other screen stays upright.
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
  }, []);

  const ready = (loaded || !!error) && authReady;
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: studio.backgroundBody }}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: studio.backgroundBody } }}>
          {/* Signed out and not a guest: welcome, email sign-in / sign-up. */}
          <Stack.Protected guard={showAuth} redirectTo={showOnboarding ? '/onboarding' : '/'}>
            <Stack.Screen name="(auth)" />
          </Stack.Protected>
          {/* Signed in via Apple/Google but no name or nickname yet. */}
          <Stack.Protected guard={showOnboarding} redirectTo={inApp ? '/' : '/welcome'}>
            <Stack.Screen name="onboarding" />
          </Stack.Protected>
          <Stack.Protected guard={inApp} redirectTo={showOnboarding ? '/onboarding' : '/welcome'}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="track/[id]" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="processing/[id]" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="profile" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="pro" options={{ presentation: 'modal' }} />
            <Stack.Screen name="diag" options={{ presentation: 'modal' }} />
            <Stack.Screen name="artist/[username]" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="post/[id]" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="publish/[id]" options={{ presentation: 'modal' }} />
            <Stack.Screen name="publish/pick" options={{ presentation: 'modal' }} />
            <Stack.Screen name="ready/[id]" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="collection/[id]" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="collection/edit" options={{ presentation: 'modal' }} />
            <Stack.Screen name="collection/add" options={{ presentation: 'modal' }} />
            <Stack.Screen name="collect/[postId]" options={{ presentation: 'modal' }} />
            <Stack.Screen
              name="studio/[id]"
              // Faders and the timeline need horizontal and vertical drags: close with the chevron.
              options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom', gestureEnabled: false }}
            />
            <Stack.Screen
              name="dj"
              // Landscape console: jogs, waves and faders take every drag, so no swipe-to-close.
              options={{ presentation: 'fullScreenModal', animation: 'fade', gestureEnabled: false }}
            />
            <Stack.Screen
              name="mixer/[id]"
              // Full screen with no swipe-to-close: the vertical faders need every vertical drag.
              options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom', gestureEnabled: false }}
            />
          </Stack.Protected>
        </Stack>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
