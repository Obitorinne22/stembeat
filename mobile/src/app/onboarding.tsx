// After Apple/Google sign-in (or an email sign-up without a profile yet): name, optional last name, nickname.
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FitScroll } from '@/components/FitScroll';
import { FormError } from '@/components/Form';
import { ProfileFields, type NameValues } from '@/components/ProfileFields';
import { PillButton } from '@/components/ui';
import { saveProfile, signOut, useAuth, validateProfile } from '@/lib/auth';
import { GUTTER, spacing, type } from '@/theme';
import { tr } from '@/lib/i18n';

export default function Onboarding() {
  const suggested = useAuth((s) => s.suggestedName);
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
    const invalid = validateProfile(names);
    if (invalid) return setError(invalid);
    setBusy(true);
    try {
      await saveProfile({ ...names, bio: '', avatarUrl: null });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FitScroll style={{ paddingHorizontal: GUTTER, paddingBottom: spacing[4], gap: spacing[4] }}>
          <View style={{ gap: spacing[2], marginTop: spacing[10] }}>
            <Text style={type.display}>{tr('Как тебя')}{'\n'}{tr('называть?')}</Text>
            <Text style={type.caption}>{tr('Имя и никнейм увидят другие, когда ты поделишься треком.')}</Text>
          </View>
          <ProfileFields value={names} onChange={setNames} showErrors={tried} />
          <View style={{ flex: 1 }} />
          <FormError message={error} />
          <PillButton
            label={busy ? tr('Подожди…') : tr('Готово')}
            variant="solid"
            onPress={submit}
            disabled={busy}
            style={{ minHeight: 50 }}
          />
          <Pressable accessibilityRole="button" onPress={signOut} style={{ alignSelf: 'center', padding: spacing[2] }}>
            <Text style={type.caption}>{tr('Выйти')}</Text>
          </Pressable>
        </FitScroll>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
