// After Apple/Google sign-in (or an email sign-up without a profile yet): name, optional last name, nickname.
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FormError } from '@/components/Form';
import { ProfileFields, type NameValues } from '@/components/ProfileFields';
import { PillButton } from '@/components/ui';
import { saveProfile, signOut, useAuth, validateProfile } from '@/lib/auth';
import { GUTTER, spacing, type } from '@/theme';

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
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: spacing[8], gap: spacing[4] }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ gap: spacing[2], marginTop: spacing[10] }}>
            <Text style={type.display}>Как тебя{'\n'}называть?</Text>
            <Text style={type.caption}>Имя и никнейм увидят другие, когда ты поделишься треком. Фамилию можно не указывать.</Text>
          </View>
          <ProfileFields value={names} onChange={setNames} showErrors={tried} />
          <FormError message={error} />
          <PillButton label={busy ? 'Подожди…' : 'Готово'} onPress={submit} disabled={busy} style={{ minHeight: 50 }} />
          <Pressable accessibilityRole="button" onPress={signOut} style={{ alignSelf: 'center', padding: spacing[2] }}>
            <Text style={type.caption}>Выйти</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
