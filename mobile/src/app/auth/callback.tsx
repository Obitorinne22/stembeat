// Links from emails land here (stembeat://auth/callback?code=…): «Забыл пароль» and sign-up
// confirmation. The code becomes a session; after a password reset the user picks a new password.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FitScroll } from '@/components/FitScroll';
import { Field, FormError } from '@/components/Form';
import { PillButton } from '@/components/ui';
import { finishEmailLink, setNewPassword } from '@/lib/auth';
import { GUTTER, spacing, studio, type } from '@/theme';
import { tr } from '@/lib/i18n';

type Step = 'working' | 'password' | 'failed';

export default function AuthCallback() {
  const params = useLocalSearchParams<{ code?: string; error_description?: string }>();
  const [step, setStep] = useState<Step>('working');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!params.code) {
        setError(params.error_description ? tr('Ссылка устарела. Запроси письмо ещё раз') : tr('В ссылке нет кода входа'));
        setStep('failed');
        return;
      }
      try {
        const { recovery } = await finishEmailLink(params.code);
        if (!alive) return;
        if (recovery) setStep('password');
        else router.replace('/');
      } catch (e) {
        if (!alive) return;
        setError((e as Error).message);
        setStep('failed');
      }
    })();
    return () => {
      alive = false;
    };
  }, [params.code, params.error_description]);

  const save = async () => {
    setError(null);
    setBusy(true);
    try {
      await setNewPassword(password);
      router.replace('/');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: studio.backgroundBody }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FitScroll style={{ paddingHorizontal: GUTTER, paddingBottom: spacing[4], gap: spacing[4] }}>
          {step === 'working' && (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing[3] }}>
              <ActivityIndicator color={studio.textPrimary} />
              <Text style={type.caption}>{tr('Проверяю ссылку…')}</Text>
            </View>
          )}

          {step === 'password' && (
            <>
              <View style={{ gap: spacing[2], marginTop: spacing[10] }}>
                <Text style={type.display}>{tr('Новый пароль')}</Text>
                <Text style={type.caption}>{tr('Придумай пароль, с ним будешь входить дальше.')}</Text>
              </View>
              <Field
                label={tr('Пароль')}
                value={password}
                onChangeText={(v) => {
                  setPassword(v);
                  setError(null);
                }}
                placeholder={tr('Минимум 8 символов')}
                password
                autoFocus
                autoComplete="new-password"
                textContentType="newPassword"
              />
              <View style={{ flex: 1 }} />
              <FormError message={error} />
              <PillButton
                label={busy ? tr('Подожди…') : tr('Сохранить и войти')}
                variant="solid"
                onPress={save}
                disabled={busy}
                style={{ minHeight: 50 }}
              />
            </>
          )}

          {step === 'failed' && (
            <>
              <View style={{ gap: spacing[2], marginTop: spacing[10] }}>
                <Text style={type.display}>{tr('Не вышло')}</Text>
                <FormError message={error} />
              </View>
              <View style={{ flex: 1 }} />
              <PillButton label={tr('Назад ко входу')} variant="solid" onPress={() => router.replace('/')} style={{ minHeight: 50 }} />
            </>
          )}
        </FitScroll>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
