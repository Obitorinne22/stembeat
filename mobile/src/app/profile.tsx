// Profile: photo, name, @handle and bio. It is the public page other people will see when
// tracks are shared («Сцена», SoundCloud-like). For now it is stored on the device; Supabase sync comes with auth.
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Camera, ChevronLeft } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TrackRow } from '@/components/TrackRow';
import { Avatar, IconButton, PillButton, SectionLabel } from '@/components/ui';
import { useStore } from '@/lib/store';
import { GUTTER, brandFont, spacing, studio, type } from '@/theme';

const HANDLE_RE = /^[a-z0-9_.]{3,24}$/;

export default function ProfileScreen() {
  const profile = useStore((s) => s.profile);
  const allTracks = useStore((s) => s.tracks);
  const tracks = allTracks.filter((t) => t.status === 'done');
  const updateProfile = useStore((s) => s.updateProfile);
  const [name, setName] = useState(profile.name);
  const [handle, setHandle] = useState(profile.handle);
  const [bio, setBio] = useState(profile.bio);

  const handleOk = handle === '' || HANDLE_RE.test(handle);
  const dirty = name !== profile.name || handle !== profile.handle || bio !== profile.bio;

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
    if (!res.canceled && res.assets[0]) updateProfile({ avatarUri: res.assets[0].uri });
  };

  const save = () => {
    if (!handleOk) return;
    updateProfile({ name: name.trim(), handle: handle.trim(), bio: bio.trim() });
  };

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
            <Pressable accessibilityRole="button" accessibilityLabel="Сменить фото профиля" onPress={pickPhoto}>
              <Avatar uri={profile.avatarUri} name={name} diameter={112} />
              <View style={styles.cameraBadge}>
                <Camera size={16} color={studio.onPrimary} />
              </View>
            </Pressable>
            <Text style={[type.title, { textAlign: 'center' }]}>{name || 'Твоё имя'}</Text>
            {handle ? <Text style={type.mono}>@{handle}</Text> : null}
          </View>

          <View style={{ marginTop: spacing[6], gap: spacing[4] }}>
            <Field label="Имя" value={name} onChangeText={setName} placeholder="Как тебя зовут" maxLength={40} />
            <Field
              label="Ник"
              value={handle}
              onChangeText={(v) => setHandle(v.toLowerCase().replace(/^@/, ''))}
              placeholder="nickname"
              prefix="@"
              maxLength={24}
              error={handleOk ? undefined : 'От 3 до 24 символов: латиница, цифры, точка, подчёркивание'}
            />
            <Field label="О себе" value={bio} onChangeText={setBio} placeholder="Что ты делаешь, в каком стиле" multiline maxLength={160} />
            <PillButton label="Сохранить" onPress={save} disabled={!dirty || !handleOk} />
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

          <View style={[styles.plan, { marginTop: spacing[8] }]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={type.label}>Тариф</Text>
              <Text style={[type.title, { fontSize: 22 }]}>{profile.plan === 'pro' ? 'Pro' : 'Free'}</Text>
              <Text style={[type.caption, { fontSize: 12 }]}>3 трека в неделю · MP3 · облако 7 дней</Text>
            </View>
            <PillButton label="Pro" variant="outline" onPress={() => Alert.alert('Pro', 'Подписка появится вместе с RevenueCat.')} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({
  label,
  prefix,
  error,
  ...input
}: React.ComponentProps<typeof TextInput> & { label: string; prefix?: string; error?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={type.label}>{label}</Text>
      <View style={[styles.input, error && { borderColor: '#FF8FB4' }]}>
        {prefix && <Text style={[type.body, { color: studio.textSecondary }]}>{prefix}</Text>}
        <TextInput
          {...input}
          accessibilityLabel={label}
          placeholderTextColor={studio.textMuted}
          autoCapitalize={prefix ? 'none' : 'sentences'}
          autoCorrect={!prefix}
          style={[
            { flex: 1, color: studio.textPrimary, fontFamily: brandFont.regular, fontSize: 15, paddingVertical: 12 },
            input.multiline && { minHeight: 72, textAlignVertical: 'top' },
          ]}
        />
      </View>
      {error && <Text style={[type.caption, { fontSize: 12, color: '#FF8FB4' }]}>{error}</Text>}
    </View>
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
  input: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    borderWidth: 1,
    borderColor: studio.outline,
    borderRadius: 14,
    paddingHorizontal: 14,
  },
  plan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    borderWidth: 1,
    borderColor: studio.hairline,
    borderRadius: 18,
    padding: spacing[4],
  },
});
