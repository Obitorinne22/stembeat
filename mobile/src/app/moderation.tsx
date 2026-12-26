// «Модерация» (Profile, team accounts only: profiles.is_staff). Open reports and owner claims, oldest
// first with claims on top, and rights-verification requests. The database checks staff on every call.
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Grabber } from '@/components/Grabber';
import { useTopInset } from '@/components/useTopInset';
import { PillButton, SectionLabel } from '@/components/ui';
import { REASONS } from '@/lib/moderation';
import {
  KIND_LABEL,
  resolveReport,
  resolveRightsRequest,
  staffQueue,
  staffRightsRequests,
  TAKEN,
  type QueueItem,
  type RightsRequest,
} from '@/lib/rights';
import { GUTTER, spacing, studio, type, themed } from '@/theme';
import { tr } from '@/lib/i18n';

export default function ModerationScreen() {
  const top = useTopInset();
  const { bottom } = useSafeAreaInsets();
  const [queue, setQueue] = useState<QueueItem[] | null>(null);
  const [requests, setRequests] = useState<RightsRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** When the queue was loaded: «Можно решать» compares the review date with it. */
  const [loadedAt, setLoadedAt] = useState(0);

  const load = useCallback(() => {
    staffQueue()
      .then((q) => {
        setLoadedAt(Date.now());
        setQueue(q);
        setError(null);
      })
      .catch((e) => setError((e as Error).message));
    void staffRightsRequests().then(setRequests);
  }, []);
  useEffect(load, [load]);

  const decide = (item: QueueItem, upheld: boolean) =>
    Alert.alert(
      upheld ? tr('Подтвердить нарушение?') : tr('Отклонить жалобу?'),
      upheld
        ? tr('Трек останется скрытым, автор получит нарушение ({n} из 3).', { n: item.authorStrikes + 1 })
        : tr('Трек вернётся на Сцену, если других жалоб нет.'),
      [
        { text: tr('Отмена'), style: 'cancel' },
        {
          text: upheld ? tr('Подтвердить') : tr('Отклонить'),
          style: upheld ? 'destructive' : 'default',
          onPress: () =>
            void resolveReport(item.id, upheld)
              .then(load)
              .catch((e) => Alert.alert(tr('Не получилось'), (e as Error).message)),
        },
      ],
    );

  const verify = (r: RightsRequest, ok: boolean) =>
    void resolveRightsRequest(r.id, ok)
      .then(load)
      .catch((e) => Alert.alert(tr('Не получилось'), (e as Error).message));

  return (
    <View style={{ flex: 1, backgroundColor: studio.backgroundSheet }}>
      <ScrollView contentContainerStyle={{ paddingTop: top + spacing[2], paddingHorizontal: GUTTER, paddingBottom: bottom + spacing[8], gap: spacing[4] }}>
        <Grabber onClose={() => router.back()} />
        <Text style={[type.title, { fontSize: 26, lineHeight: 30 }]}>{tr('Модерация')}</Text>
        {error ? <Text style={type.caption}>{error}</Text> : null}

        <SectionLabel>{tr('Жалобы и заявки')}</SectionLabel>
        {queue === null && !error ? <Text style={type.caption}>{tr('Загружаю…')}</Text> : null}
        {queue?.length === 0 ? <Text style={type.caption}>{tr('Очередь пуста.')}</Text> : null}
        {queue?.map((q) => {
          const reason = REASONS.find((r) => r.id === q.reason)?.label ?? q.reason;
          const taken = TAKEN.find((t) => t.id === q.taken);
          const overdue = q.reviewDue && new Date(q.reviewDue).getTime() < loadedAt;
          return (
            <View key={q.id} style={styles.card}>
              <Text style={type.bodyStrong}>
                {q.postTitle ?? tr('Профиль')}
                {q.authorUsername ? ` · @${q.authorUsername}` : ''}
              </Text>
              <Text style={[type.caption, { fontSize: 12 }]}>
                {q.kind === 'claim'
                  ? tr('Заявка правообладателя{what}', { what: taken ? ` · ${tr(taken.label)}` : '' })
                  : q.kind === 'auto'
                    ? tr('Автопроверка: похож на трек другого автора')
                    : reason}
                {' · '}
                {tr('нарушений у автора: {n}', { n: q.authorStrikes })}
              </Text>
              {q.claimantName ? (
                <Text style={[type.caption, { fontSize: 12 }]}>
                  {q.claimantName} · {q.claimantContact}
                </Text>
              ) : null}
              {q.originalUrl ? (
                <Text style={[type.caption, { fontSize: 12, textDecorationLine: 'underline' }]} onPress={() => void Linking.openURL(q.originalUrl!)}>
                  {q.originalUrl}
                </Text>
              ) : null}
              {q.details ? <Text style={[type.caption, { fontSize: 12 }]}>{q.details}</Text> : null}
              {q.appeal ? <Text style={[type.caption, { fontSize: 12, color: studio.textPrimary }]}>{tr('Ответ автора:')} {q.appeal}</Text> : null}
              {q.reviewDue ? (
                <Text style={[type.caption, { fontSize: 12, color: overdue ? studio.textPrimary : studio.textMuted }]}>
                  {overdue ? tr('Можно решать') : tr('Ждём ответа автора до {date}', { date: new Date(q.reviewDue).toLocaleDateString() })}
                </Text>
              ) : null}
              <View style={styles.actions}>
                {q.postId ? (
                  <PillButton small label={tr('Послушать')} variant="outline" onPress={() => router.push({ pathname: '/post/[id]', params: { id: q.postId! } })} />
                ) : null}
                <PillButton small label={tr('Отклонить')} variant="outline" onPress={() => decide(q, false)} />
                <PillButton small label={tr('Нарушение')} variant="solid" onPress={() => decide(q, true)} />
              </View>
            </View>
          );
        })}

        <SectionLabel>{tr('Подтверждение прав')}</SectionLabel>
        {requests.length === 0 ? <Text style={type.caption}>{tr('Заявок нет.')}</Text> : null}
        {requests.map((r) => (
          <View key={r.id} style={styles.card}>
            <Text style={type.bodyStrong}>
              {r.postTitle} · @{r.username}
            </Text>
            <Text style={[type.caption, { fontSize: 12 }]}>
              {tr(KIND_LABEL[r.rightsKind])}
              {r.original ? ` · ${r.original}` : ''}
            </Text>
            <Text style={[type.caption, { color: studio.textPrimary }]}>{r.proof}</Text>
            <View style={styles.actions}>
              <PillButton small label={tr('Послушать')} variant="outline" onPress={() => router.push({ pathname: '/post/[id]', params: { id: r.postId } })} />
              <PillButton small label={tr('Отказать')} variant="outline" onPress={() => verify(r, false)} />
              <PillButton small label={tr('Подтвердить')} variant="solid" onPress={() => verify(r, true)} />
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  card: { gap: 6, padding: spacing[4], borderRadius: 18, borderWidth: 1, borderColor: studio.hairline },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
}));
