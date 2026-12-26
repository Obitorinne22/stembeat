// Email + password: sign up (with name, optional last name, nickname) or sign in, plus password reset.
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { allGiven, ConsentChecks, NO_CONSENTS } from '@/components/ConsentChecks';
import { FitScroll } from '@/components/FitScroll';
import { Field, FormError } from '@/components/Form';
import { ProfileFields, type NameValues } from '@/components/ProfileFields';
import { IconButton, PillButton } from '@/components/ui';
import { resetPassword, signInWithEmail, signUpWithEmail, validateCredentials, validateProfile } from '@/lib/auth';
import { GUTTER, spacing, studio, type } from '@/theme';
import { tr } from '@/lib/i18n';

export default function EmailAuth() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const [mode, setMode] = useState<'signup' | 'signin'>(params.mode === 'signin' ? 'signin' : 'signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [names, setNames] = useState<NameValues>({ firstName: '', lastName: '', username: '' });
  const [consents, setConsents] = useState(NO_CONSENTS);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signup = mode === 'signup';

  const submit = async () => {
    setTried(true);
    setError(null);
    const invalid = validateCredentials(email, password) ?? (signup ? validateProfile(names) : null);
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy(true);
    try {
      if (signup) {
        const { needsConfirmation } = await signUpWithEmail(email, password, names);
        if (needsConfirmation) {
          setMode('signin');
          router.push({ pathname: '/code', params: { email: email.trim(), sent: 'signup' } });
        }
      } else {
        await signInWithEmail(email, password);
      }
      // On success the root layout switches to the app (or onboarding) on its own.
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const forgot = async () => {
    setError(null);
    try {
      await resetPassword(email);
      Alert.alert(
        tr('Письмо отправлено'),
        tr('Открой ссылку из письма на {0} на этом телефоне: приложение откроется и попросит новый пароль. Письмо может попасть в «Спам».', { 0: email.trim() }),
      );
    } catch (e) {
      setError((e as Error).message);
    }
  };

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
            <Text style={type.display}>{signup ? tr('Регистрация') : tr('Вход')}</Text>
            <Text style={type.caption}>
              {signup ? tr('Почта, пароль, имя и никнейм.') : tr('По паролю или по коду, который придёт на почту.')}
            </Text>
          </View>

          <Field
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
          />
          <Field
            label={tr('Пароль')}
            value={password}
            onChangeText={(v) => {
              setPassword(v);
              setError(null);
            }}
            placeholder={signup ? tr('Минимум 8 символов') : tr('Пароль')}
            password
            autoComplete={signup ? 'new-password' : 'current-password'}
            textContentType={signup ? 'newPassword' : 'password'}
            error={tried && password.length < 8 ? tr('Минимум 8 символов') : null}
          />

          {signup && (
            <ProfileFields
              value={names}
              onChange={(v) => {
                setNames(v);
                setError(null);
              }}
              showErrors={tried}
            />
          )}

          {signup && <ConsentChecks value={consents} onChange={setConsents} />}

          {/* Free space goes here, so the button and links sit at the bottom and nothing scrolls. */}
          <View style={{ flex: 1 }} />
          <FormError message={error} />
          <PillButton
            label={busy ? tr('Подожди…') : signup ? tr('Создать аккаунт') : tr('Войти')}
            onPress={submit}
            disabled={busy || (signup && !allGiven(consents))}
            variant="solid"
            style={{ minHeight: 50 }}
          />

          {!signup && (
            <PillButton
              label={tr('Войти по коду из письма')}
              variant="outline"
              onPress={() => router.push({ pathname: '/code', params: { email: email.trim() } })}
              disabled={busy}
              style={{ minHeight: 50 }}
            />
          )}
          {!signup && (
            <Pressable accessibilityRole="button" onPress={forgot} style={{ alignSelf: 'center', padding: spacing[2] }}>
              <Text style={type.caption}>{tr('Забыл пароль')}</Text>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setMode(signup ? 'signin' : 'signup');
              setError(null);
              setTried(false);
            }}
            style={{ alignSelf: 'center', padding: spacing[2] }}
          >
            <Text style={type.caption}>
              {signup ? tr('Уже есть аккаунт? ') : tr('Нет аккаунта? ')}
              <Text style={{ color: studio.textPrimary }}>{signup ? tr('Войти') : tr('Зарегистрироваться')}</Text>
            </Text>
          </Pressable>
        </FitScroll>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
