// Sign-in with a one-time code from an e-mail: address → 6 digits. Also confirms an account just
// created with a password (sent=signup: the letter is already on its way, so it opens on the digits).
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FitScroll } from '@/components/FitScroll';
import { Field, FormError } from '@/components/Form';
import { IconButton, PillButton } from '@/components/ui';
import { CODE_LENGTH, resendSignUpCode, sendEmailCode, verifyEmailCode } from '@/lib/auth';
import { GUTTER, spacing, studio, type } from '@/theme';

/** Supabase sends one letter per address a minute. */
const RESEND_SECONDS = 60;

export default function CodeAuth() {
  const params = useLocalSearchParams<{ email?: string; sent?: string }>();
  // Confirming a password sign-up asks for the sign-up letter again, not for a sign-in one.
  const [confirming, setConfirming] = useState(params.sent === 'signup');
  const [step, setStep] = useState<'email' | 'code'>(confirming ? 'code' : 'email');
  const [email, setEmail] = useState(params.email ?? '');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(confirming ? RESEND_SECONDS : 0);

  const waiting = wait > 0;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => setWait((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [waiting]);

  const send = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await (confirming ? resendSignUpCode(email) : sendEmailCode(email));
      setCode('');
      setStep('code');
      setWait(RESEND_SECONDS);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (digits: string) => {
    if (busy) return;
    if (digits.length !== CODE_LENGTH) {
      setError(`В коде ${CODE_LENGTH} цифр`);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await verifyEmailCode(email, digits);
      // On success the root layout switches to the app (or onboarding) on its own.
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const changeCode = (v: string) => {
    const digits = v.replace(/\D/g, '').slice(0, CODE_LENGTH);
    setCode(digits);
    setError(null);
    // Typed, pasted or filled in by the keyboard: the last digit signs in, no button needed.
    if (digits.length === CODE_LENGTH && digits !== code) void verify(digits);
  };

  const changeEmail = () => {
    setConfirming(false);
    setStep('email');
    setCode('');
    setWait(0);
    setError(null);
  };

  const onCode = step === 'code';

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ paddingHorizontal: GUTTER, paddingTop: spacing[2] }}>
          <IconButton label="Назад" onPress={() => router.back()}>
            <ChevronLeft size={18} color={studio.textPrimary} />
          </IconButton>
        </View>
        <FitScroll style={{ paddingHorizontal: GUTTER, paddingBottom: spacing[4], gap: spacing[4] }}>
          <View style={{ gap: spacing[2], marginTop: spacing[3] }}>
            <Text style={type.display}>{onCode ? 'Код из письма' : 'Вход по коду'}</Text>
            <Text style={type.caption}>
              {onCode
                ? `Письмо отправлено на ${email.trim()}. Если его нет, посмотри в «Спаме». Если в письме ссылка, открой её на этом телефоне.`
                : 'Пришлём код на почту, пароль не нужен. Если аккаунта ещё нет, он создастся.'}
            </Text>
          </View>

          {onCode ? (
            <Field
              key="code"
              label="Код"
              value={code}
              onChangeText={changeCode}
              placeholder={'0'.repeat(CODE_LENGTH)}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              autoFocus
              style={{ fontSize: 26, letterSpacing: 10, fontVariant: ['tabular-nums'] }}
            />
          ) : (
            <Field
              key="email"
              label="Почта"
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                setError(null);
              }}
              placeholder="you@mail.ru"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              autoFocus={!email}
              returnKeyType="send"
              onSubmitEditing={send}
            />
          )}

          <View style={{ flex: 1 }} />
          <FormError message={error} />
          <PillButton
            label={busy ? 'Подожди…' : onCode ? 'Войти' : 'Получить код'}
            onPress={() => (onCode ? verify(code) : send())}
            disabled={busy}
            variant="solid"
            style={{ minHeight: 50 }}
          />
          {onCode && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Pressable accessibilityRole="button" onPress={changeEmail} disabled={busy} style={{ paddingVertical: spacing[2] }}>
                <Text style={type.caption}>Другая почта</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={send}
                disabled={busy || waiting}
                style={{ paddingVertical: spacing[2] }}
              >
                <Text style={[type.caption, !waiting && { color: studio.textPrimary }]}>
                  {waiting ? `Новый код через ${wait} с` : 'Отправить ещё раз'}
                </Text>
              </Pressable>
            </View>
          )}
        </FitScroll>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
