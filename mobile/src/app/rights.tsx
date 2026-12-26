// «Подтвердить права» on the author's own post: the proof a person checks before the post can earn
// money later (rights_requests, migration 20261226000000). Nothing is paid yet: this is the base.
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Grabber } from '@/components/Grabber';
import { useTopInset } from '@/components/useTopInset';
import { PillButton } from '@/components/ui';
import { requestRightsReview } from '@/lib/rights';
import { GUTTER, font, spacing, studio, type, themed } from '@/theme';
import { tr } from '@/lib/i18n';

export default function RightsScreen() {
  const { postId } = useLocalSearchParams<{ postId: string }>();
  const top = useTopInset();
  const { bottom } = useSafeAreaInsets();
  const [proof, setProof] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    try {
      await requestRightsReview(postId, proof);
      Alert.alert(tr('Заявка отправлена'), tr('Мы проверим и отметим трек как «права подтверждены».'));
      router.back();
    } catch (e) {
      Alert.alert(tr('Не получилось'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: studio.backgroundSheet }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: top + spacing[2], paddingHorizontal: GUTTER, paddingBottom: bottom + spacing[6], gap: 14 }}
      >
        <Grabber onClose={() => router.back()} />
        <Text style={[type.title, { fontSize: 26, lineHeight: 30 }]}>{tr('Подтвердить права')}</Text>
        <Text style={type.caption}>
          {tr('Монетизация будет только у треков с подтверждёнными правами. Расскажи, чем можешь подтвердить, что трек твой: файл проекта или стемы, лицензия на бит, ссылка на релиз у дистрибьютора. Модератор может попросить прислать файлы.')}
        </Text>
        <TextInput
          accessibilityLabel={tr('Чем подтвердить')}
          value={proof}
          onChangeText={setProof}
          multiline
          maxLength={1000}
          placeholder={tr('Например: есть проект в FL Studio и стемы, бит куплен у … по лицензии …')}
          placeholderTextColor={studio.textMuted}
          style={styles.input}
        />
        <PillButton label={busy ? tr('Отправляю…') : tr('Отправить')} variant="solid" disabled={busy || proof.trim().length < 10} onPress={send} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = themed(() => StyleSheet.create({
  input: {
    minHeight: 120,
    color: studio.textPrimary,
    ...font.regular,
    fontSize: 15,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: studio.outline,
    textAlignVertical: 'top',
  },
}));
