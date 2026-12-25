import { JetBrainsMono_400Regular, JetBrainsMono_600SemiBold } from '@expo-google-fonts/jetbrains-mono';
import { Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold } from '@expo-google-fonts/manrope';
import { Oswald_400Regular, Oswald_500Medium, Oswald_600SemiBold, Oswald_700Bold } from '@expo-google-fonts/oswald';
import { useFonts } from 'expo-font';
import { router, Stack, usePathname, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as ScreenOrientation from 'expo-screen-orientation';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { SplashOverlay } from '@/components/SplashOverlay';
import { initAuth, useAuth } from '@/lib/auth';
import { installCrashGuards, logScreenError, markScreen } from '@/lib/crashlog';
import { loadServerChoice } from '@/lib/api';
import { resumePending } from '@/lib/jobs';
import { startNowPlaying } from '@/lib/nowPlaying';
import { studio } from '@/theme';
import { initLang, tr, useLang } from '@/lib/i18n';

/**
 * Screens that slide up and are pulled down by hand (components/pull.tsx). They move themselves, so the
 * navigator adds no animation of its own, and the screen below stays visible behind them.
 */
const PULL = {
  presentation: 'transparentModal',
  animation: 'none',
  gestureEnabled: false,
  contentStyle: { backgroundColor: 'transparent' },
} as const;

installCrashGuards();
SplashScreen.preventAutoHideAsync().catch(() => {});

/**
 * A screen that throws while drawing used to leave a plain black screen (user report, 2026-11-25).
 * Now it says what broke and lets the user go on; the text helps find the cause from a screenshot.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    logScreenError(error);
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    SplashScreen.hideAsync().catch(() => {});
  }, [error]);
  const btn = { height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 } as const;
  return (
    <View style={{ flex: 1, backgroundColor: studio.backgroundBody, justifyContent: 'center', padding: 28, gap: 14 }}>
      <Text style={{ color: studio.textPrimary, fontSize: 22, fontWeight: '700' }}>{tr('Что-то пошло не так')}</Text>
      <Text style={{ color: studio.textSecondary, fontSize: 15, lineHeight: 21 }}>
        {tr('Экран не смог открыться. Твои треки на месте. Сделай скриншот этого экрана, если ошибка повторится.')}
      </Text>
      <Text selectable style={{ color: studio.textSecondary, fontSize: 12, fontFamily: 'Courier' }} numberOfLines={6}>
        {error.message}
      </Text>
      <Pressable onPress={() => void retry()} style={[btn, { backgroundColor: studio.primary }]}>
        <Text style={{ color: studio.onPrimary, fontSize: 16, fontWeight: '600' }}>{tr('Попробовать снова')}</Text>
      </Pressable>
      <Pressable
        onPress={() => {
          try {
            router.dismissTo('/');
          } catch {
            void retry();
          }
        }}
        style={[btn, { borderWidth: 1, borderColor: studio.outline }]}
      >
        <Text style={{ color: studio.textPrimary, fontSize: 16 }}>{tr('На главную')}</Text>
      </Pressable>
    </View>
  );
}

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Oswald_400Regular,
    Oswald_500Medium,
    Oswald_600SemiBold,
    Oswald_700Bold,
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

  const langReady = useLang((s) => s.ready);
  const lang = useLang((s) => s.lang);

  useEffect(() => {
    void initLang();
    void initAuth();
    // Lock screen, Control Center, Android media notification, headphone buttons.
    startNowPlaying();
    // The remembered server (cloud or the PC) first, so resumed tracks poll the right one.
    void loadServerChoice().finally(resumePending);
    // The app allows rotation only so the DJ console can go landscape; every other screen stays upright.
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
  }, []);

  const pathname = usePathname();
  useEffect(() => {
    if (pathname) markScreen(pathname);
  }, [pathname]);

  // Fonts or sign-in that never answer must not keep the app on an empty screen.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 8000);
    return () => clearTimeout(t);
  }, []);
  const ready = ((loaded || !!error) && authReady && langReady) || waited;
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: studio.backgroundBody }}>
      {/* key: a new interface language redraws every screen (lib/i18n). */}
      <SafeAreaProvider key={lang}>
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
            <Stack.Screen name="player/[id]" options={PULL} />
            <Stack.Screen name="track/[id]" options={PULL} />
            <Stack.Screen name="processing/[id]" options={PULL} />
            <Stack.Screen name="profile" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="pro" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="diag" options={{ presentation: 'modal' }} />
            <Stack.Screen name="report" options={{ presentation: 'modal' }} />
            <Stack.Screen name="artist/[username]" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="post/[id]" options={PULL} />
            <Stack.Screen name="publish/[id]" options={{ presentation: 'modal' }} />
            <Stack.Screen name="lyrics/[id]" options={PULL} />
            <Stack.Screen name="video/[id]" options={{ presentation: 'modal' }} />
            <Stack.Screen name="publish/pick" options={{ presentation: 'modal' }} />
            <Stack.Screen name="ready/[id]" options={PULL} />
            <Stack.Screen name="share/[id]" options={PULL} />
            <Stack.Screen name="collection/[id]" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="collection/edit" options={{ presentation: 'modal' }} />
            <Stack.Screen name="collection/add" options={{ presentation: 'modal' }} />
            <Stack.Screen name="collect/[postId]" options={{ presentation: 'modal' }} />
            <Stack.Screen name="studio/[id]" options={PULL} />
            <Stack.Screen
              name="dj"
              // Landscape console: jogs, waves and faders take every drag, so no swipe-to-close.
              options={{ presentation: 'fullScreenModal', animation: 'fade', gestureEnabled: false }}
            />
            <Stack.Screen name="eq/[id]" options={PULL} />
            <Stack.Screen name="mixer/[id]" options={PULL} />
          </Stack.Protected>
        </Stack>
        <SplashOverlay />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
