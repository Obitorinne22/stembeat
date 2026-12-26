// «Пожаловаться / Заблокировать»: opened by «⋯» on a Сцена track or an author's page.
// App Store 1.2 asks apps with user posts for both; a modal list works the same on iOS and Android
// (an Android Alert shows only 3 buttons).
import { router, useLocalSearchParams } from 'expo-router';
import { Ban, ChevronRight, X } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useTopInset } from '@/components/useTopInset';
import { IconButton } from '@/components/ui';
import { askBlock, REASONS, report, type ReportReason } from '@/lib/moderation';
import { me } from '@/lib/scene';
import { GUTTER, spacing, studio, type, themed } from '@/theme';
import { tr } from '@/lib/i18n';


export default function ReportScreen() {
  const { postId, profileId, username } = useLocalSearchParams<{ postId?: string; profileId?: string; username?: string }>();
  const top = useTopInset();
  const [busy, setBusy] = useState(false);
  const signedIn = !!me();

  const send = async (reason: ReportReason) => {
    if (!signedIn) return Alert.alert(tr('Нужен аккаунт'), tr('Войди, чтобы отправить жалобу.'));
    setBusy(true);
    try {
      await report({ postId, profileId: postId ? undefined : profileId }, reason);
      Alert.alert(tr('Жалоба отправлена'), tr('Спасибо. Мы посмотрим её в течение суток.'));
      router.back();
    } catch (e) {
      Alert.alert(tr('Не получилось'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const block = () => {
    if (!signedIn) return Alert.alert(tr('Нужен аккаунт'), tr('Войди, чтобы блокировать авторов.'));
    if (!profileId || !username) return;
    askBlock({ id: profileId, username }, () => router.dismissAll());
  };

  return (
    <View style={{ flex: 1, backgroundColor: studio.backgroundSheet }}>
      <ScrollView contentContainerStyle={{ paddingTop: top + spacing[3], paddingHorizontal: GUTTER, paddingBottom: 40 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={[type.title, { fontSize: 26, lineHeight: 30, flex: 1 }]}>{postId ? tr('Жалоба на трек') : tr('Жалоба на профиль')}</Text>
          <IconButton label={tr('Закрыть')} onPress={() => router.back()}>
            <X size={18} color={studio.textPrimary} />
          </IconButton>
        </View>
        <Text style={[type.caption, { marginTop: spacing[3], marginBottom: spacing[4] }]}>
          {tr('Что не так? Автор не узнает, кто пожаловался.')}
        </Text>

        {postId ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.replace({ pathname: '/claim', params: { postId } })}
            style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={type.bodyStrong}>{tr('Это мой трек или бит')}</Text>
              <Text style={[type.caption, { fontSize: 12 }]}>
                {tr('Заявка правообладателя: трек скроем сразу, решение примет модератор.')}
              </Text>
            </View>
            <ChevronRight size={16} color={studio.textSecondary} />
          </Pressable>
        ) : null}

        {REASONS.map((r) => (
          <Pressable
            key={r.id}
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void send(r.id)}
            style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}
          >
            <Text style={[type.body, { flex: 1 }]}>{r.label}</Text>
            <ChevronRight size={16} color={studio.textSecondary} />
          </Pressable>
        ))}

        {profileId && username ? (
          <Pressable
            accessibilityRole="button"
            onPress={block}
            style={({ pressed }) => [styles.row, { marginTop: spacing[6], borderTopWidth: 0 }, pressed && { opacity: 0.6 }]}
          >
            <Ban size={18} color={studio.red} />
            <Text style={[type.bodyStrong, { flex: 1, color: studio.red }]}>{tr('Заблокировать @')}{username}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    paddingVertical: spacing[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: studio.hairline,
  },
}));
