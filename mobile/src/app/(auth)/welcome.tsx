// First screen for signed-out users: the logo, one line of value, and three ways in. Fits one screen.
import * as AppleAuthentication from 'expo-apple-authentication';
import { router } from 'expo-router';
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
    <SafeAreaView style={{ flex: 1, paddingHorizontal: GUTTER }}>
      {/* The Hella Sound mask with its jack, the mouth EQ jumping, and the wordmark under it. */}
      <View style={styles.hero}>
        <LogoPlaceholder size={Math.min(150, Math.round(height * 0.15))} />
        <Wordmark size={30} />
      </View>

      <View style={{ gap: spacing[2] }}>
        <Text style={[type.display, { fontSize: 42, lineHeight: 46 }]}>Любой трек{'\n'}на 4 дорожки</Text>
        <Text style={type.caption}>Вокал, ударные, бас и остальное за минуту. Сделай бит, минус или акапеллу.</Text>
      </View>

      <View style={{ gap: spacing[3], paddingTop: spacing[6], paddingBottom: spacing[3] }}>
        <FormError message={error} />
        <PillButton
          label={busy === 'google' ? 'Подожди…' : 'Продолжить с Google'}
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
              style={{ height: 50 }}
              onPress={run('apple', signInWithApple)}
            />
          </View>
        ) : (
          <PillButton
            label={busy === 'apple' ? 'Подожди…' : 'Продолжить с Apple'}
            variant="outline"
            icon={<AppleIcon color={studio.textPrimary} />}
            onPress={run('apple', signInWithApple)}
            disabled={busy !== null}
            style={styles.button}
          />
        )}
        <PillButton
          label="Регистрация по почте"
          variant="outline"
          onPress={() => router.push({ pathname: '/email', params: { mode: 'signup' } })}
          disabled={busy !== null}
          style={styles.button}
        />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/email', params: { mode: 'signin' } })}
            hitSlop={8}
            style={{ paddingVertical: spacing[2] }}
          >
            <Text style={type.caption}>
              Есть аккаунт? <Text style={{ color: studio.textPrimary }}>Войти</Text>
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityHint="Треки сохранятся на телефоне, делиться ими можно после входа"
            onPress={continueAsGuest}
            hitSlop={8}
            style={{ paddingVertical: spacing[2] }}
          >
            <Text style={[type.caption, { color: studio.textPrimary }]}>Без аккаунта</Text>
          </Pressable>
        </View>
        <Text style={[type.caption, { fontSize: 11, lineHeight: 15, textAlign: 'center', color: studio.textMuted }]}>
          Продолжая, ты принимаешь условия и политику конфиденциальности.{'\n'}Загружай только треки, на которые у тебя
          есть права.
          {AUTH_DEMO ? '\nДемо-режим: Supabase ещё не подключён, вход локальный.' : ''}
        </Text>
      </View>
    </SafeAreaView>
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
  // The logo takes all the free height and sits in its middle, so the screen never scrolls.
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  button: { minHeight: 52 },
  appleFrame: { borderRadius: 999, borderWidth: 1, borderColor: '#FFFFFF59', overflow: 'hidden' },
});
