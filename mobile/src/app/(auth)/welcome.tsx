// First screen for signed-out users. A photo fills the screen; the logo and every way in sit in the lower half,
// within thumb reach. Service sign-in comes first (fastest for most people), e-mail is one button, guest is a link.
import * as AppleAuthentication from 'expo-apple-authentication';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Mail } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { LogoPlaceholder } from '@/components/AppHeader';
import { Wordmark } from '@/components/Wordmark';
import { FormError } from '@/components/Form';
import { PillButton } from '@/components/ui';
import { AUTH_DEMO, appleSignInPossible, continueAsGuest, isAppleNativeAvailable, signInWithApple, signInWithGoogle } from '@/lib/auth';
import { GUTTER, spacing, studio, type } from '@/theme';
import { tr } from '@/lib/i18n';

// Crowd under a club light, black and white. Unsplash License (free for commercial use, no credit needed):
// https://unsplash.com/photos/thKdhsk9yjw by @cmrcn_. Graded to grayscale in the repo copy.
// Published from docs/legal by GitHub Pages (Russian versions; English ones sit next to them under /en/).
const TERMS_URL = 'https://obitorinne22.github.io/stembeat/ru/terms.html';
const PRIVACY_URL = 'https://obitorinne22.github.io/stembeat/ru/privacy.html';
const openDoc = (url: string) => () => void WebBrowser.openBrowserAsync(url);

const BACKGROUND = require('../../../assets/auth/welcome-bg.jpg');

export default function Welcome() {
  const [appleNative, setAppleNative] = useState(false);
  // Hidden until we know Apple sign-in can work on this build: a button that only shows an error looks broken.
  const [appleShown, setAppleShown] = useState(false);
  const [busy, setBusy] = useState<null | 'apple' | 'google'>(null);
  const [error, setError] = useState<string | null>(null);
  const { height } = useWindowDimensions();

  useEffect(() => {
    isAppleNativeAvailable().then(setAppleNative);
    appleSignInPossible().then(setAppleShown);
  }, []);

  const run = (which: 'apple' | 'google', fn: () => Promise<void>) => async () => {
    setError(null);
    setBusy(which);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.root}>
      <Image source={BACKGROUND} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} />
      {/* Light at the top stays, the lower part fades to black so white text and buttons always read. */}
      <LinearGradient
        pointerEvents="none"
        colors={['#0A0A0A66', '#0A0A0A00', '#0A0A0ACC', '#0A0A0A']}
        locations={[0, 0.22, 0.55, 0.8]}
        style={StyleSheet.absoluteFill}
      />
      <SafeAreaView style={{ flex: 1, paddingHorizontal: GUTTER }}>
        {/* Empty top: everything you touch is in the lower half. */}
        <View style={{ flex: 1 }} />

        <View style={styles.logo}>
          <LogoPlaceholder size={Math.min(108, Math.round(height * 0.12))} />
          <Wordmark size={24} />
        </View>

        <View style={{ gap: spacing[3], paddingBottom: spacing[2] }}>
          <FormError message={error} />
          <PillButton
            label={busy === 'google' ? tr('Подожди…') : tr('Продолжить с Google')}
            variant="solid"
            icon={<GoogleIcon />}
            onPress={run('google', signInWithGoogle)}
            disabled={busy !== null}
            style={styles.button}
          />
          {!appleShown ? null : appleNative ? (
            // Apple's own button (black), with a light outline so it reads on the dark background.
            <View style={styles.appleFrame}>
              <AppleAuthentication.AppleAuthenticationButton
                buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
                buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
                cornerRadius={999}
                style={{ height: 52 }}
                onPress={run('apple', signInWithApple)}
              />
            </View>
          ) : (
            <PillButton
              label={busy === 'apple' ? tr('Подожди…') : tr('Продолжить с Apple')}
              variant="outline"
              icon={<AppleIcon color={studio.textPrimary} />}
              onPress={run('apple', signInWithApple)}
              disabled={busy !== null}
              style={styles.button}
            />
          )}
          {/* One button for e-mail: the next screen signs in, and switches to sign-up in one tap. */}
          <PillButton
            label={tr('Войти по почте')}
            variant="outline"
            icon={<Mail size={16} color={studio.textPrimary} />}
            onPress={() => router.push({ pathname: '/email', params: { mode: 'signin' } })}
            disabled={busy !== null}
            style={styles.button}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityHint={tr('Треки сохранятся на телефоне, делиться ими можно после входа')}
            onPress={continueAsGuest}
            disabled={busy !== null}
            hitSlop={8}
            style={{ alignSelf: 'center', paddingVertical: spacing[2], paddingHorizontal: spacing[4] }}
          >
            <Text style={[type.caption, { color: studio.textPrimary }]}>{tr('Без аккаунта')}</Text>
          </Pressable>
          <Text style={styles.legal}>
            {tr('Продолжая, ты принимаешь')}{' '}
            <Text accessibilityRole="link" onPress={openDoc(TERMS_URL)} style={styles.legalLink}>
              {tr('условия использования')}
            </Text>{' '}
            {tr('и')}{' '}
            <Text accessibilityRole="link" onPress={openDoc(PRIVACY_URL)} style={styles.legalLink}>
              {tr('политику конфиденциальности')}
            </Text>
            .
            {AUTH_DEMO ? tr('\nДемо-режим: Supabase ещё не подключён, вход локальный.') : ''}
          </Text>
        </View>
      </SafeAreaView>
    </View>
  );
}

function AppleIcon({ color }: { color: string }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      <Path
        fill={color}
        d="M16.37 12.6c-.02-2.3 1.88-3.4 1.96-3.46-1.07-1.56-2.73-1.77-3.32-1.8-1.41-.14-2.76.83-3.47.83-.72 0-1.82-.81-2.99-.79-1.54.02-2.96.9-3.75 2.27-1.6 2.78-.41 6.89 1.15 9.14.76 1.1 1.67 2.34 2.86 2.3 1.15-.05 1.58-.74 2.97-.74 1.38 0 1.77.74 2.98.72 1.23-.02 2.01-1.12 2.76-2.23.87-1.27 1.23-2.51 1.25-2.57-.03-.01-2.39-.92-2.4-3.67zM14.1 5.86c.63-.77 1.06-1.83.94-2.89-.91.04-2.01.61-2.66 1.37-.58.67-1.1 1.76-.96 2.8 1.01.08 2.05-.52 2.68-1.28z"
      />
    </Svg>
  );
}

function GoogleIcon() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      <Path fill="#4285F4" d="M22.5 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.9a5.05 5.05 0 0 1-2.2 3.31v2.75h3.56c2.08-1.92 3.24-4.74 3.24-8.07z" />
      <Path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.75c-.98.66-2.24 1.05-3.72 1.05-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z" />
      <Path fill="#FBBC05" d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.05H2.18a11 11 0 0 0 0 9.9l3.66-2.84z" />
      <Path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A10.97 10.97 0 0 0 12 1 11 11 0 0 0 2.18 7.05l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: studio.backgroundBody },
  logo: { alignItems: 'center', gap: 12, marginBottom: spacing[6] },
  button: { minHeight: 52 },
  legalLink: { color: studio.textSecondary, textDecorationLine: 'underline' },
  legal: { ...type.caption, fontSize: 11, lineHeight: 15, textAlign: 'center', color: studio.textMuted },
  appleFrame: { borderRadius: 999, borderWidth: 1, borderColor: '#FFFFFF59', overflow: 'hidden' },
});
