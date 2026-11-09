// Email + password: sign up (with name, optional last name, nickname) or sign in, plus password reset.
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Field, FormError } from '@/components/Form';
import { ProfileFields, type NameValues } from '@/components/ProfileFields';
import { IconButton, PillButton } from '@/components/ui';
import { resetPassword, signInWithEmail, signUpWithEmail, validateCredentials, validateProfile } from '@/lib/auth';
import { GUTTER, spacing, studio, type } from '@/theme';

export default function EmailAuth() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const [mode, setMode] = useState<'signup' | 'signin'>(params.mode === 'signin' ? 'signin' : 'signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [names, setNames] = useState<NameValues>({ firstName: '', lastName: '', username: '' });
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
          Alert.alert('Проверь почту', `Мы отправили ссылку на ${email.trim()}. Открой её, чтобы подтвердить аккаунт.`);
          setMode('signin');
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
      Alert.alert('Письмо отправлено', 'Открой ссылку из письма, чтобы задать новый пароль.');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ paddingHorizontal: GUTTER, paddingTop: spacing[2] }}>
          <IconButton label="Назад" onPress={() => router.back()}>
            <ChevronLeft size={18} color={studio.textPrimary} />
          </IconButton>
        </View>
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: spacing[8], gap: spacing[4] }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ gap: spacing[2], marginTop: spacing[4] }}>
            <Text style={type.display}>{signup ? 'Регистрация' : 'Вход'}</Text>
            <Text style={type.caption}>
              {signup ? 'Почта и пароль, имя и никнейм. Фамилию можно не указывать.' : 'Войди по почте и паролю.'}
            </Text>
          </View>

          <Field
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
          />
          <Field
            label="Пароль"
            value={password}
            onChangeText={(v) => {
              setPassword(v);
              setError(null);
            }}
            placeholder={signup ? 'Минимум 8 символов' : 'Пароль'}
            secureTextEntry
            autoComplete={signup ? 'new-password' : 'current-password'}
            textContentType={signup ? 'newPassword' : 'password'}
            error={tried && password.length < 8 ? 'Минимум 8 символов' : null}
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

          <FormError message={error} />
          <PillButton
            label={busy ? 'Подожди…' : signup ? 'Создать аккаунт' : 'Войти'}
            onPress={submit}
            disabled={busy}
            style={{ minHeight: 50 }}
          />

          {!signup && (
            <Pressable accessibilityRole="button" onPress={forgot} style={{ alignSelf: 'center', padding: spacing[2] }}>
              <Text style={type.caption}>Забыл пароль</Text>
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
              {signup ? 'Уже есть аккаунт? ' : 'Нет аккаунта? '}
              <Text style={{ color: studio.textPrimary }}>{signup ? 'Войти' : 'Зарегистрироваться'}</Text>
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
