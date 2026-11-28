// Profile: photo, name, optional last name, @nickname and bio. It is the public page other people
// will see when tracks are shared («Сцена», SoundCloud-like). Saved to Supabase `profiles`.
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Camera, ChevronLeft } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Field, FormError } from '@/components/Form';
import { ProfileFields, type NameValues } from '@/components/ProfileFields';
import { TrackRow } from '@/components/TrackRow';
import { Avatar, IconButton, PillButton, SectionLabel, Segmented } from '@/components/ui';
import { leaveGuest, saveProfile, signOut, uploadAvatar, useAuth, validateProfile } from '@/lib/auth';
import { deleteAccount } from '@/lib/moderation';
import { FREE_PER_WEEK, requirePro, uploadsLeft } from '@/lib/pro';
import { QUALITY_OPTIONS } from '@/lib/quality';
import { useStore } from '@/lib/store';
import { GUTTER, spacing, studio, type } from '@/theme';

export default function ProfileScreen() {
  const profile = useAuth((s) => s.profile);
  const user = useAuth((s) => s.user);
  const plan = useStore((s) => s.plan);
  const allTracks = useStore((s) => s.tracks);
  const tracks = allTracks.filter((t) => t.status === 'done');

  const [names, setNames] = useState<NameValues>({
    firstName: profile?.firstName ?? '',
    lastName: profile?.lastName ?? '',
    username: profile?.username ?? '',
  });
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!profile) return <GuestProfile />;

  const dirty =
    names.firstName !== profile.firstName ||
    names.lastName !== profile.lastName ||
    names.username !== profile.username ||
    bio !== profile.bio;

  const pickPhoto = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Нет доступа к фото', 'Разреши доступ к фото в настройках, чтобы поставить аватар.');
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
    Alert.alert('Выйти из аккаунта?', 'Треки на этом устройстве останутся.', [
      { text: 'Отмена', style: 'cancel' },
      { text: 'Выйти', style: 'destructive', onPress: () => void signOut() },
    ]);

  const confirmDelete = () =>
    Alert.alert(
      'Удалить аккаунт?',
      'Профиль, треки на Сцене, плейлисты, лайки и подписки удалятся навсегда. Треки на этом телефоне останутся. Подписку Pro, если она есть, отмени в настройках App Store или Google Play.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить навсегда',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              await deleteAccount();
            } catch (e) {
              setBusy(false);
              Alert.alert('Не получилось', (e as Error).message);
            }
          },
        },
      ],
    );

  const displayName = [names.firstName, names.lastName].filter(Boolean).join(' ') || 'Твоё имя';

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.top}>
          <IconButton label="Назад" onPress={() => router.back()}>
            <ChevronLeft size={18} color={studio.textPrimary} />
          </IconButton>
          <Text style={type.label}>Профиль</Text>
          <View style={{ width: 44 }} />
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', gap: spacing[3] }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Сменить фото профиля" onPress={pickPhoto} disabled={busy}>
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
              label="О себе"
              optional
              value={bio}
              onChangeText={setBio}
              placeholder="Что ты делаешь, в каком стиле"
              multiline
              maxLength={160}
            />
            <FormError message={error} />
            <PillButton label={busy ? 'Подожди…' : 'Сохранить'} onPress={save} disabled={!dirty || busy} />
          </View>

          <View style={{ marginTop: spacing[8] }}>
            <SectionLabel right={<Text style={type.mono}>скоро</Text>}>Мои треки на сцене</SectionLabel>
            <Text style={[type.caption, { marginTop: spacing[2] }]}>
              Здесь будут треки, которыми ты поделился. Публиковать можно свою музыку и биты; ремиксы чужих песен остаются
              приватными.
            </Text>
            {tracks.slice(0, 3).map((t) => (
              <TrackRow key={t.id} track={t} />
            ))}
          </View>

          <View style={[styles.card, { marginTop: spacing[8] }]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={type.label}>Тариф</Text>
              <Text style={[type.title, { fontSize: 22 }]}>{plan === 'pro' ? 'Pro' : 'Free'}</Text>
              <Text style={[type.caption, { fontSize: 12 }]}>
                {plan === 'pro'
                  ? 'Без лимита · WAV · вне очереди'
                  : `Осталось ${uploadsLeft()} из ${FREE_PER_WEEK} треков на этой неделе · MP3`}
              </Text>
            </View>
            <PillButton
              label={plan === 'pro' ? 'Подробнее' : 'Pro'}
              variant="outline"
              onPress={() => router.push({ pathname: '/pro', params: { reason: 'profile' } })}
            />
          </View>

          <SplitQualityPicker />

          <View style={{ marginTop: spacing[8], alignItems: 'center', gap: spacing[2] }}>
            {user?.email ? <Text style={type.mono}>{user.email}</Text> : null}
            <PillButton label="Проверка сервера и звука" variant="outline" onPress={() => router.push('/diag')} />
            <PillButton label="Выйти" variant="outline" onPress={confirmSignOut} />
            {user && user.provider !== 'demo' ? (
              <Pressable accessibilityRole="button" onPress={confirmDelete} disabled={busy} style={{ padding: spacing[3] }}>
                <Text style={[type.caption, { color: studio.red }]}>Удалить аккаунт</Text>
              </Pressable>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** How new tracks are split: Быстро · Чисто · Максимум (lib/quality). Old tracks stay as they are. */
function SplitQualityPicker() {
  const value = useStore((s) => s.splitQuality);
  const set = useStore((s) => s.setSplitQuality);
  const current = QUALITY_OPTIONS.find((o) => o.id === value) ?? QUALITY_OPTIONS[1];
  return (
    <View style={{ marginTop: spacing[8], gap: spacing[3] }}>
      <SectionLabel right={<Text style={type.mono}>{current.time}</Text>}>Качество разделения</SectionLabel>
      <Segmented
        accessibilityLabel="Качество разделения"
        options={QUALITY_OPTIONS.map((o) => ({ id: o.id, label: o.label }))}
        value={value}
        // «Максимум» is Pro (decided 2026-11-28): Free picks Быстро or Чисто.
        onChange={(q) => {
          if (q === 'best' && !requirePro('quality')) return;
          set(q);
        }}
      />
      <Text style={type.caption}>
        {current.hint} Для новых треков; старый можно загрузить заново. Время примерное, для трека на 3–4 минуты.
      </Text>
    </View>
  );
}

/** «Без аккаунта»: explain why to sign in, keep the local tracks. */
function GuestProfile() {
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <View style={styles.top}>
        <IconButton label="Назад" onPress={() => router.back()}>
          <ChevronLeft size={18} color={studio.textPrimary} />
        </IconButton>
        <Text style={type.label}>Профиль</Text>
        <View style={{ width: 44 }} />
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing[4], paddingHorizontal: GUTTER }}>
        <Avatar uri={null} name="" diameter={112} />
        <Text style={[type.title, { textAlign: 'center' }]}>Ты без аккаунта</Text>
        <Text style={[type.caption, { textAlign: 'center' }]}>
          Треки хранятся на этом телефоне. Войди, чтобы поставить фото, выбрать никнейм и делиться треками.
        </Text>
        <PillButton label="Войти или создать аккаунт" onPress={leaveGuest} style={{ alignSelf: 'stretch', minHeight: 50 }} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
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
});
