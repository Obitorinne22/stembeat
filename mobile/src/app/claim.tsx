// «Это мой трек или бит»: a rights owner's claim against a post on «Сцена» (user, 2026-12-26).
// The post is hidden at once (a notice must be acted on within 24 hours), its author has 3 days for a
// counter-statement, then a person decides. A confirmed claim is a strike for the author.
import { router, useLocalSearchParams } from 'expo-router';
import { Check } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Field } from '@/components/Form';
import { Grabber } from '@/components/Grabber';
import { useTopInset } from '@/components/useTopInset';
import { PillButton, Segmented } from '@/components/ui';
import { sendClaim, TAKEN, type Taken } from '@/lib/rights';
import { me } from '@/lib/scene';
import { GUTTER, spacing, studio, type, themed } from '@/theme';
import { tr } from '@/lib/i18n';

export default function ClaimScreen() {
  const { postId } = useLocalSearchParams<{ postId: string }>();
  const top = useTopInset();
  const { bottom } = useSafeAreaInsets();
  const [taken, setTaken] = useState<Taken>('track');
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [originalUrl, setOriginalUrl] = useState('');
  const [details, setDetails] = useState('');
  const [sworn, setSworn] = useState(false);
  const [busy, setBusy] = useState(false);
  const ready = !!postId && !!name.trim() && !!contact.trim() && sworn && !busy;

  const send = async () => {
    if (!me()) return Alert.alert(tr('Нужен аккаунт'), tr('Войди, чтобы отправить заявку.'));
    if (!ready) return;
    setBusy(true);
    try {
      await sendClaim({ postId, taken, name, contact, originalUrl, details });
      Alert.alert(
        tr('Заявка принята'),
        tr('Трек скрыт до решения. У автора есть 3 дня, чтобы ответить, потом решение примет модератор. Мы напишем на указанный контакт.'),
      );
      router.back();
    } catch (e) {
      Alert.alert(tr('Не получилось'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: studio.backgroundSheet }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={{ paddingTop: top + spacing[2], paddingHorizontal: GUTTER, paddingBottom: bottom + spacing[6], gap: 14 }}
      >
        <Grabber onClose={() => router.back()} />
        <Text style={[type.title, { fontSize: 26, lineHeight: 30 }]}>{tr('Это мой трек')}</Text>
        <Text style={type.caption}>
          {tr('Если твой трек, бит или голос выложили без разрешения, заполни заявку. Ложная заявка нарушает правила.')}
        </Text>

        <Text style={type.label}>{tr('Что взяли')}</Text>
        <Segmented
          accessibilityLabel={tr('Что взяли')}
          options={TAKEN.map((t) => ({ id: t.id, label: tr(t.label) }))}
          value={taken}
          onChange={setTaken}
        />

        <Field label={tr('Имя или имя артиста')} value={name} onChangeText={setName} maxLength={120} autoComplete="name" />
        <Field
          label={tr('Как с тобой связаться')}
          value={contact}
          onChangeText={setContact}
          maxLength={200}
          placeholder={tr('E-mail или телефон')}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <Field
          label={tr('Где оригинал')}
          optional
          value={originalUrl}
          onChangeText={setOriginalUrl}
          maxLength={500}
          placeholder={tr('Ссылка на релиз, видео или файл проекта')}
          autoCapitalize="none"
        />
        <Field label={tr('Подробности')} optional value={details} onChangeText={setDetails} maxLength={500} multiline />

        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: sworn }}
          onPress={() => setSworn(!sworn)}
          style={styles.rights}
        >
          <View style={[styles.box, sworn && { backgroundColor: studio.primary, borderColor: studio.primary }]}>
            {sworn ? <Check size={14} color={studio.onPrimary} strokeWidth={3} /> : null}
          </View>
          <Text style={[type.caption, { flex: 1, color: studio.textPrimary }]}>
            {tr('Права принадлежат мне или я действую от имени владельца, сведения верны. Согласен, что эти данные используются для рассмотрения заявки.')}
          </Text>
        </Pressable>

        <PillButton label={busy ? tr('Отправляю…') : tr('Отправить заявку')} variant="solid" disabled={!ready} onPress={send} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = themed(() => StyleSheet.create({
  rights: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: studio.textSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
