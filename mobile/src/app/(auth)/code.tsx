// Sign-in with a one-time code from an e-mail: address → 6 digits. Also confirms an account just
// created with a password (sent=signup: the letter is already on its way, so it opens on the digits).
import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CodeInput } from '@/components/CodeInput';
import { FitScroll } from '@/components/FitScroll';
import { Field, FormError } from '@/components/Form';
import { IconButton, PillButton } from '@/components/ui';
import { resendSignUpCode, sendEmailCode, verifyEmailCode } from '@/lib/auth';
import { CODE_LENGTH, extractCode } from '@/lib/code';
import { GUTTER, spacing, studio, type } from '@/theme';
import { tr } from '@/lib/i18n';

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
      setError(tr('В коде {CODE_LENGTH} цифр', { CODE_LENGTH }));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await verifyEmailCode(email, digits);
      // On success the root layout switches to the app (or onboarding) on its own.
    } catch (e) {
      setCode(''); // empty squares, ready for another try
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const changeCode = (digits: string) => {
    setCode(digits);
    setError(null);
    // Typed, pasted or filled in by the keyboard: the last digit signs in, no button needed.
    if (digits.length === CODE_LENGTH && digits !== code) void verify(digits);
  };

  const paste = (text: string) => {
    const digits = extractCode(text);
    if (digits.length === CODE_LENGTH) changeCode(digits);
    else setError(tr('В буфере нет кода. Скопируй 6 цифр из письма'));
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
          <IconButton label={tr('Назад')} onPress={() => router.back()}>
            <ChevronLeft size={18} color={studio.textPrimary} />
          </IconButton>
        </View>
        <FitScroll style={{ paddingHorizontal: GUTTER, paddingBottom: spacing[4], gap: spacing[4] }}>
          <View style={{ gap: spacing[2], marginTop: spacing[3] }}>
            <Text style={type.display}>{onCode ? tr('Код из письма') : tr('Вход по коду')}</Text>
            <Text style={type.caption}>
              {onCode
                ? tr('Письмо отправлено на {0}. Если его нет, посмотри в «Спаме». Если в письме ссылка, открой её на этом телефоне.', { 0: email.trim() })
                : tr('Пришлём код на почту, пароль не нужен. Если аккаунта ещё нет, он создастся.')}
            </Text>
          </View>

          {onCode ? (
            <CodeInput value={code} onChange={changeCode} error={!!error} disabled={busy} />
          ) : (
            <Field
              key="email"
              label={tr('Почта')}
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
          {onCode && !code && !busy ? (
            <PasteCode onPaste={paste} />
          ) : (
            <PillButton
              label={busy ? tr('Подожди…') : onCode ? tr('Войти') : tr('Получить код')}
              onPress={() => (onCode ? verify(code) : send())}
              disabled={busy}
              variant="solid"
              style={{ minHeight: 50 }}
            />
          )}
          {/* The letter may hold a link instead of digits, and it may be opened on another device: the
              account is then confirmed, and the sign-in form behind still has the e-mail and password. */}
          {onCode && confirming && router.canGoBack() && (
            <Pressable accessibilityRole="button" onPress={() => router.back()} disabled={busy} style={{ alignSelf: 'center', padding: spacing[2] }}>
              <Text style={[type.caption, { color: studio.textPrimary }]}>{tr('Уже открыл ссылку? Войти с паролем')}</Text>
            </Pressable>
          )}
          {onCode && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Pressable accessibilityRole="button" onPress={changeEmail} disabled={busy} style={{ paddingVertical: spacing[2] }}>
                <Text style={type.caption}>{tr('Другая почта')}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={send}
                disabled={busy || waiting}
                style={{ paddingVertical: spacing[2] }}
              >
                <Text style={[type.caption, !waiting && { color: studio.textPrimary }]}>
                  {waiting ? tr('Новый код через {wait} с', { wait }) : tr('Отправить ещё раз')}
                </Text>
              </Pressable>
            </View>
          )}
        </FitScroll>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/**
 * Puts the copied code into the squares in one tap; sits right above the keyboard. iOS asks «Allow
 * paste?» whenever an app reads the clipboard itself, except through Apple's own paste button.
 */
function PasteCode({ onPaste }: { onPaste: (text: string) => void }) {
  if (Clipboard.isPasteButtonAvailable) {
    return (
      <Clipboard.ClipboardPasteButton
        acceptedContentTypes={['plain-text']}
        displayMode="iconAndLabel"
        cornerStyle="capsule"
        backgroundColor={studio.textPrimary}
        foregroundColor={studio.backgroundBody}
        onPress={(data) => data.type === 'text' && onPaste(data.text)}
        style={{ height: 50, width: '100%' }}
      />
    );
  }
  return (
    <PillButton
      label={tr('Вставить код')}
      variant="solid"
      onPress={() => {
        Clipboard.getStringAsync().then(onPaste, () => onPaste(''));
      }}
      style={{ minHeight: 50 }}
    />
  );
}
