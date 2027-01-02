// After the first sign-in without a profile: name, nickname and the consents. Someone who has a profile
// comes here only to accept the documents, once per version (lib/legal.ts).
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { allGiven, ConsentChecks, NO_CONSENTS } from '@/components/ConsentChecks';
import { FitScroll } from '@/components/FitScroll';
import { FormError } from '@/components/Form';
import { ProfileFields, type NameValues } from '@/components/ProfileFields';
import { PillButton } from '@/components/ui';
import { leaveOnboarding, saveConsent, saveProfile, useAuth, validateProfile } from '@/lib/auth';
import { GUTTER, spacing, type } from '@/theme';
import { tr } from '@/lib/i18n';

export default function Onboarding() {
  const suggested = useAuth((s) => s.suggestedName);
  const newcomer = useAuth((s) => !s.profile);
  const needsConsent = useAuth((s) => s.needsConsent);
  const [consents, setConsents] = useState(NO_CONSENTS);
  const [names, setNames] = useState<NameValues>({
    firstName: suggested?.first ?? '',
    lastName: suggested?.last ?? '',
    username: '',
  });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setTried(true);
    setError(null);
    const invalid = newcomer ? validateProfile(names) : null;
    if (invalid) return setError(invalid);
    setBusy(true);
    try {
      if (needsConsent) await saveConsent();
      if (newcomer) await saveProfile({ ...names, bio: '', avatarUrl: null });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const leave = async () => {
    setBusy(true);
    try {
      await leaveOnboarding();
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FitScroll style={{ paddingHorizontal: GUTTER, paddingBottom: spacing[4], gap: spacing[4] }}>
          <View style={{ gap: spacing[2], marginTop: spacing[10] }}>
            <Text style={type.display}>{newcomer ? `${tr('Как тебя')}\n${tr('называть?')}` : tr('Правила и данные')}</Text>
            <Text style={type.caption}>
              {newcomer
                ? tr('Имя и никнейм увидят другие, когда ты поделишься треком.')
                : tr('Отметь пункты ниже, чтобы пользоваться приложением дальше.')}
            </Text>
          </View>
          {newcomer && <ProfileFields value={names} onChange={setNames} showErrors={tried} />}
          {needsConsent && <ConsentChecks value={consents} onChange={setConsents} />}
          <View style={{ flex: 1 }} />
          <FormError message={error} />
          <PillButton
            label={busy ? tr('Подожди…') : tr('Готово')}
            variant="solid"
            onPress={submit}
            disabled={busy || (needsConsent && !allGiven(consents))}
            style={{ minHeight: 50 }}
          />
          <Pressable accessibilityRole="button" onPress={leave} disabled={busy} style={{ alignSelf: 'center', padding: spacing[2] }}>
            <Text style={type.caption}>{tr('Выйти')}</Text>
          </Pressable>
        </FitScroll>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
