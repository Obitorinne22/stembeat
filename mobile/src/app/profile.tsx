// Profile: photo, name, optional last name, @nickname and bio. It is the public page other people
// will see when tracks are shared («Сцена», SoundCloud-like). Saved to Supabase `profiles`.
import Constants from 'expo-constants';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Camera, ChevronLeft } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Field, FormError } from '@/components/Form';
import { ProfileFields, type NameValues } from '@/components/ProfileFields';
import { LanguagePicker } from '@/components/LanguagePicker';
import { ThemePicker } from '@/components/ThemePicker';
import { TrackRow } from '@/components/TrackRow';
import { Avatar, IconButton, PillButton, SectionLabel, Segmented } from '@/components/ui';
import { saveProfile, signOut, uploadAvatar, useAuth, validateProfile } from '@/lib/auth';
import { deleteAccount } from '@/lib/moderation';
import { FREE_PER_DAY, uploadsLeft } from '@/lib/pro';
import { QUALITY_OPTIONS } from '@/lib/quality';
import { useStore } from '@/lib/store';
import { GUTTER, spacing, studio, type, themed } from '@/theme';
import { tr } from '@/lib/i18n';
import { openLegal, type LegalPage } from '@/lib/legal';

/** Picking a theme draws the profile again: it opens where it was, with what was typed. */
let kept: { y: number; names: NameValues; bio: string; at: number } | null = null;

export default function ProfileScreen() {
  const profile = useAuth((s) => s.profile);
  const user = useAuth((s) => s.user);
  const plan = useStore((s) => s.plan);
  const allTracks = useStore((s) => s.tracks);
  const tracks = allTracks.filter((t) => t.status === 'done');

  const [back] = useState(() => (kept && Date.now() - kept.at < 3000 ? kept : null));
  const [names, setNames] = useState<NameValues>(
    back?.names ?? {
      firstName: profile?.firstName ?? '',
      lastName: profile?.lastName ?? '',
      username: profile?.username ?? '',
    },
  );
  const [bio, setBio] = useState(back?.bio ?? profile?.bio ?? '');
  const list = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const y = useRef(0);
  const returned = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Only for the moment between «Выйти» and the welcome screen.
  if (!profile) return null;

  const dirty =
    names.firstName !== profile.firstName ||
    names.lastName !== profile.lastName ||
    names.username !== profile.username ||
    bio !== profile.bio;

  const pickPhoto = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(tr('Нет доступа к фото'), tr('Разреши доступ к фото в настройках, чтобы поставить аватар.'));
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (res.canceled || !res.assets[0]) return;
    setBusy(true);
    setError(null);
    try {
      const avatarUrl = await uploadAvatar(res.assets[0].uri);
      await saveProfile({ ...profile, avatarUrl });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    const invalid = validateProfile(names);
    if (invalid) return setError(invalid);
    setBusy(true);
    setError(null);
    try {
      await saveProfile({ ...profile, ...names, bio });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const confirmSignOut = () =>
    Alert.alert(tr('Выйти из аккаунта?'), tr('Треки на этом устройстве останутся.'), [
      { text: tr('Отмена'), style: 'cancel' },
      { text: tr('Выйти'), style: 'destructive', onPress: () => void signOut() },
    ]);

  const confirmDelete = () =>
    Alert.alert(
      tr('Удалить аккаунт?'),
      tr('Профиль, треки на Сцене, плейлисты, лайки и подписки удалятся навсегда. Треки на этом телефоне останутся. Подписку Pro, если она есть, отмени в настройках App Store или Google Play.'),
      [
        { text: tr('Отмена'), style: 'cancel' },
        {
          text: tr('Удалить навсегда'),
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              await deleteAccount();
            } catch (e) {
              setBusy(false);
              Alert.alert(tr('Не получилось'), (e as Error).message);
            }
          },
        },
      ],
    );

  const displayName = [names.firstName, names.lastName].filter(Boolean).join(' ') || tr('Твоё имя');

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.top}>
          <IconButton label={tr('Назад')} onPress={() => router.back()}>
            <ChevronLeft size={18} color={studio.textPrimary} />
          </IconButton>
          <Text style={type.label}>{tr('Профиль')}</Text>
          <View style={{ width: 44 }} />
        </View>

        <ScrollView
          ref={list}
          onScroll={(e) => {
            y.current = e.nativeEvent.contentOffset.y;
          }}
          scrollEventThrottle={64}
          onContentSizeChange={() => {
            if (!back || returned.current) return;
            returned.current = true;
            list.current?.scrollTo({ y: back.y, animated: false });
          }}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ alignItems: 'center', gap: spacing[3] }}>
            <Pressable accessibilityRole="button" accessibilityLabel={tr('Сменить фото профиля')} onPress={pickPhoto} disabled={busy}>
              <Avatar uri={profile.avatarUrl} name={names.firstName} diameter={112} />
              <View style={styles.cameraBadge}>
                <Camera size={16} color={studio.onPrimary} />
              </View>
            </Pressable>
            <Text style={[type.title, { textAlign: 'center' }]}>{displayName}</Text>
            {names.username ? <Text style={type.mono}>@{names.username}</Text> : null}
          </View>

          <View style={{ marginTop: spacing[6], gap: spacing[4] }}>
            <ProfileFields value={names} onChange={setNames} showErrors withLastName />
            <Field
              label={tr('О себе')}
              optional
              value={bio}
              onChangeText={setBio}
              placeholder={tr('Что ты делаешь, в каком стиле')}
              multiline
              maxLength={160}
            />
            <FormError message={error} />
            <PillButton label={busy ? tr('Подожди…') : tr('Сохранить')} onPress={save} disabled={!dirty || busy} />
          </View>

          <View style={{ marginTop: spacing[8] }}>
            <SectionLabel right={<Text style={type.mono}>{tr('скоро')}</Text>}>{tr('Мои треки на сцене')}</SectionLabel>
            <Text style={[type.caption, { marginTop: spacing[2] }]}>
              {tr('Здесь будут треки, которыми ты поделился. Публиковать можно свою музыку и биты; ремиксы чужих песен остаются приватными.')}
            </Text>
            {tracks.slice(0, 3).map((t) => (
              <TrackRow key={t.id} track={t} opens />
            ))}
          </View>

          <View style={[styles.card, { marginTop: spacing[8] }]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={type.label}>{tr('Тариф')}</Text>
              <Text style={[type.title, { fontSize: 22 }]}>{plan === 'pro' ? 'Pro' : 'Free'}</Text>
              <Text style={[type.caption, { fontSize: 12 }]}>
                {plan === 'pro'
                  ? tr('Без лимита · WAV · вне очереди')
                  : tr('Осталось {0} из {FREE_PER_DAY} треков на сегодня · MP3', { 0: uploadsLeft(), FREE_PER_DAY })}
              </Text>
            </View>
            <PillButton
              label={plan === 'pro' ? tr('Подробнее') : 'Pro'}
              variant="outline"
              onPress={() => router.push({ pathname: '/pro', params: { reason: 'profile' } })}
            />
          </View>

          <SplitQualityPicker />

          <ThemePicker
            style={{ marginTop: spacing[8] }}
            onPick={() => {
              kept = { y: y.current, names, bio, at: Date.now() };
            }}
          />

          <LanguagePicker style={{ marginTop: spacing[8] }} />

          <Documents />

          <View style={{ marginTop: spacing[8], alignItems: 'center', gap: spacing[2] }}>
            {user?.email ? <Text style={type.mono}>{user.email}</Text> : null}
            <PillButton label={tr('Выйти')} variant="outline" onPress={confirmSignOut} />
            {user && user.provider !== 'demo' ? (
              <Pressable accessibilityRole="button" onPress={confirmDelete} disabled={busy} style={{ padding: spacing[3] }}>
                <Text style={[type.caption, { color: studio.red }]}>{tr('Удалить аккаунт')}</Text>
              </Pressable>
            ) : null}
            {/* The service screen is for us, not for listeners (user, 2026-12-25): hold the version to open it. */}
            <Pressable onLongPress={() => router.push('/diag')} delayLongPress={700} hitSlop={12} style={{ padding: spacing[2] }}>
              <Text style={[type.caption, { fontSize: 12, color: studio.textMuted }]}>Hella Sound {Constants.expoConfig?.version ?? ''}</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const DOCUMENTS: { page: LegalPage; label: string }[] = [
  { page: 'privacy', label: 'Политика конфиденциальности' },
  { page: 'terms', label: 'Условия использования' },
  { page: 'copyright', label: 'Правила контента' },
  { page: 'delete-account', label: 'Как удалить аккаунт' },
];

function Documents() {
  return (
    <View style={{ marginTop: spacing[8] }}>
      <SectionLabel>{tr('Документы')}</SectionLabel>
      {DOCUMENTS.map((d) => (
        <Pressable key={d.page} accessibilityRole="link" onPress={() => openLegal(d.page)} style={{ paddingVertical: spacing[3] }}>
          <Text style={type.body}>{tr(d.label)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** How new tracks are split: Быстро · Чисто · Максимум (lib/quality). Old tracks stay as they are. */
function SplitQualityPicker() {
  const value = useStore((s) => s.splitQuality);
  const set = useStore((s) => s.setSplitQuality);
  const current = QUALITY_OPTIONS.find((o) => o.id === value) ?? QUALITY_OPTIONS[1];
  return (
    <View style={{ marginTop: spacing[8], gap: spacing[3] }}>
      <SectionLabel right={<Text style={type.mono}>{current.time}</Text>}>{tr('Качество разделения')}</SectionLabel>
      <Segmented
        accessibilityLabel={tr('Качество разделения')}
        options={QUALITY_OPTIONS.map((o) => ({ id: o.id, label: o.label }))}
        value={value}
        onChange={set}
      />
      <Text style={type.caption}>
        {current.hint}{' '}{tr('Для новых треков; старый можно загрузить заново. Время примерное, для трека на 3–4 минуты.')}
      </Text>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: GUTTER,
    paddingTop: spacing[2],
  },
  content: { paddingHorizontal: GUTTER, paddingTop: spacing[4], paddingBottom: spacing[12] },
  cameraBadge: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: studio.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: studio.backgroundBody,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    borderWidth: 1,
    borderColor: studio.hairline,
    borderRadius: 18,
    padding: spacing[4],
  },
}));
