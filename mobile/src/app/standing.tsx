// «Нарушения и жалобы» (Profile): the author's strikes, publishing pause or closure, and claims about
// their posts with a counter-statement. A strike comes only from a person's decision; an automatic
// match or a single report is not a violation (user, 2026-12-26: honest people must not be blocked).
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Grabber } from '@/components/Grabber';
import { useTopInset } from '@/components/useTopInset';
import { PillButton, SectionLabel } from '@/components/ui';
import { appealClaim, myClaims, myStanding, standingBlock, TAKEN, type Claim, type Standing } from '@/lib/rights';
import { GUTTER, font, spacing, studio, type, themed } from '@/theme';
import { tr } from '@/lib/i18n';

const STATUS: Record<Claim['status'], string> = {
  open: 'Рассматривается',
  resolved: 'Нарушение подтверждено',
  rejected: 'Отклонена, трек вернулся',
};

export default function StandingScreen() {
  const top = useTopInset();
  const { bottom } = useSafeAreaInsets();
  const [standing, setStanding] = useState<Standing | null>(null);
  const [claims, setClaims] = useState<Claim[] | null>(null);

  const load = useCallback(() => {
    void myStanding().then(setStanding).catch(() => {});
    void myClaims().then(setClaims).catch(() => setClaims([]));
  }, []);
  useEffect(load, [load]);

  const block = standing ? standingBlock(standing) : null;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: studio.backgroundSheet }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: top + spacing[2], paddingHorizontal: GUTTER, paddingBottom: bottom + spacing[8], gap: spacing[4] }}
      >
        <Grabber onClose={() => router.back()} />
        <Text style={[type.title, { fontSize: 26, lineHeight: 30 }]}>{tr('Нарушения и жалобы')}</Text>

        <View style={styles.card}>
          <Text style={type.label}>{tr('Нарушения за 12 месяцев')}</Text>
          <Text style={[type.title, { fontSize: 34 }]}>{standing ? `${standing.strikes} / 3` : '…'}</Text>
          <Text style={type.caption}>
            {block ?? tr('Первое подтверждённое нарушение: предупреждение. Второе: 30 дней без публикаций. Третье за год: аккаунт закрывается. Нарушение сгорает через 12 месяцев.')}
          </Text>
          <Text style={[type.caption, { fontSize: 12 }]}>
            {tr('Автопроверка или одна жалоба нарушением не считаются: решение всегда принимает человек.')}
          </Text>
        </View>

        <SectionLabel>{tr('Жалобы на мои треки')}</SectionLabel>
        {claims === null ? (
          <Text style={type.caption}>{tr('Загружаю…')}</Text>
        ) : claims.length === 0 ? (
          <Text style={type.caption}>{tr('Жалоб нет.')}</Text>
        ) : (
          claims.map((c) => <ClaimCard key={c.id} claim={c} onChange={load} />)
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function ClaimCard({ claim, onChange }: { claim: Claim; onChange: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  // A confirmed claim can still be disputed for 14 days after the decision (the server checks the date).
  const canAppeal = !claim.appeal && claim.status !== 'rejected';
  const taken = TAKEN.find((t) => t.id === claim.taken);

  const send = async () => {
    setBusy(true);
    try {
      await appealClaim(claim.id, text);
      Alert.alert(tr('Ответ отправлен'), tr('Модератор прочитает его вместе с заявкой.'));
      onChange();
    } catch (e) {
      Alert.alert(tr('Не получилось'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={type.bodyStrong}>{claim.postTitle ?? tr('Трек удалён')}</Text>
      <Text style={[type.caption, { fontSize: 12 }]}>
        {claim.kind === 'auto'
          ? tr('Автопроверка: похож на трек другого автора на Сцене')
          : tr('Заявка правообладателя{what}', { what: taken ? ` · ${tr(taken.label)}` : '' })}
        {' · '}
        {new Date(claim.createdAt).toLocaleDateString()}
      </Text>
      <Text style={[type.caption, { color: claim.status === 'resolved' ? studio.red : studio.textPrimary }]}>
        {tr(STATUS[claim.status])}
        {claim.status === 'open' && claim.reviewDue
          ? tr(', решение после {date}', { date: new Date(claim.reviewDue).toLocaleDateString() })
          : ''}
      </Text>
      {claim.originalUrl ? <Text style={[type.caption, { fontSize: 12 }]}>{tr('Оригинал:')} {claim.originalUrl}</Text> : null}
      {claim.note ? <Text style={[type.caption, { fontSize: 12 }]}>{tr('Модератор:')} {claim.note}</Text> : null}
      {claim.appeal ? <Text style={[type.caption, { fontSize: 12 }]}>{tr('Твой ответ:')} {claim.appeal}</Text> : null}
      {canAppeal ? (
        <View style={{ gap: 8, marginTop: 4 }}>
          <TextInput
            accessibilityLabel={tr('Встречное заявление')}
            value={text}
            onChangeText={setText}
            multiline
            maxLength={1000}
            placeholder={tr('Почему трек твой или у тебя есть разрешение: файл проекта, стемы, лицензия на бит…')}
            placeholderTextColor={studio.textMuted}
            style={styles.input}
          />
          <PillButton label={busy ? tr('Отправляю…') : tr('Оспорить')} disabled={busy || text.trim().length < 10} onPress={send} />
        </View>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  card: {
    gap: 6,
    padding: spacing[4],
    borderRadius: 18,
    borderWidth: 1,
    borderColor: studio.hairline,
  },
  input: {
    minHeight: 80,
    color: studio.textPrimary,
    ...font.regular,
    fontSize: 14,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: studio.outline,
    textAlignVertical: 'top',
  },
}));
