// «Выложить на Сцену» from a studio track. Title and cover come from «О треке», the author is the
// nickname. Only the user's own music can go public: a remix of someone else's song stays private.
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { Check, X } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Field } from '@/components/Form';
import { Glass, glass } from '@/components/Glass';
import { useTopInset } from '@/components/useTopInset';
import { IconButton, PillButton } from '@/components/ui';
import { Vinyl } from '@/components/Vinyl';
import { useAuth } from '@/lib/auth';
import { coverUri } from '@/lib/files';
import { clock, parseTracklist, publish, sceneAvailable } from '@/lib/scene';
import { effectiveMix, useStore } from '@/lib/store';
import { GUTTER, spacing, stem, studio, type } from '@/theme';

type Kind = 'track' | 'set' | 'remix';

const KINDS: { id: Kind; title: string; sub: string }[] = [
  { id: 'track', title: 'Моя музыка', sub: 'Бит или трек, который сделал я' },
  { id: 'set', title: 'Диджей-сет', sub: 'Длинный микс с треклистом и таймкодами' },
  { id: 'remix', title: 'Ремикс чужой песни', sub: 'Выложить нельзя: остаётся в твоей Медиатеке' },
];

export default function Publish() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const top = useTopInset();
  const track = useStore((s) => s.tracks.find((t) => t.id === id));
  const username = useAuth((s) => s.profile?.username ?? null);
  const signedIn = useAuth((s) => !!s.user && s.user.provider !== 'demo');
  const [title, setTitle] = useState(track?.title ?? '');
  const [kind, setKind] = useState<Kind>('track');
  const [genre, setGenre] = useState('');
  const [openStems, setOpenStems] = useState(false);
  const [tracklist, setTracklist] = useState('');
  const [rights, setRights] = useState(false);
  const [stage, setStage] = useState<string | null>(null);

  if (!track) return null;
  const cover = coverUri(track);
  const parsed = kind === 'set' ? parseTracklist(tracklist) : [];
  const blocked = !sceneAvailable()
    ? 'Публикация работает, когда приложение подключено к серверу.'
    : !signedIn
      ? 'Войди в аккаунт в профиле: на Сцене трек подписывается твоим ником.'
      : null;

  const go = async () => {
    if (kind === 'remix') return;
    if (!title.trim()) return Alert.alert('Название пустое', 'Придумай название треку.');
    if (!rights) return Alert.alert('Подтверди права', 'Отметь, что это твоя музыка и все права у тебя.');
    try {
      const postId = await publish(
        { track, title, kind: kind === 'set' ? 'set' : 'track', genre, openStems, tracklist: parsed },
        setStage,
      );
      setStage(null);
      router.replace({ pathname: '/post/[id]', params: { id: postId } });
    } catch (e) {
      setStage(null);
      Alert.alert('Не удалось опубликовать', (e as Error).message);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: studio.backgroundSheet }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: top + spacing[3], paddingHorizontal: GUTTER, paddingBottom: 48, gap: 14 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={[type.title, { fontSize: 26, lineHeight: 30 }]}>Выложить на Сцену</Text>
          <IconButton label="Закрыть" onPress={() => router.back()}>
            <X size={18} color={studio.textPrimary} />
          </IconButton>
        </View>

        <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          {cover ? (
            <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" />
          ) : (
            <Vinyl size={88} mix={effectiveMix(track)} glow={false} />
          )}
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={type.label}>Автор</Text>
            <Text style={[type.bodyStrong, { fontSize: 18 }]}>{username ?? 'Гость'}</Text>
            <Text style={[type.caption, { fontSize: 12 }]}>Обложку меняй в «О треке» на экране трека.</Text>
          </View>
        </View>

        <Field label="Название" value={title} onChangeText={setTitle} maxLength={80} placeholder="Как назовёшь трек?" />

        <Text style={type.label}>Что это</Text>
        {KINDS.map((k) => {
          const on = kind === k.id;
          const disabled = k.id === 'remix';
          return (
            <Pressable
              key={k.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled }}
              onPress={() =>
                disabled
                  ? Alert.alert(
                      'Ремиксы остаются у тебя',
                      'Чужие песни выкладывать нельзя: это нарушает авторские права. Сохрани ремикс в Медиатеку или поделись файлом с друзьями.',
                    )
                  : setKind(k.id)
              }
              style={[styles.opt, on && styles.optOn, disabled && { opacity: 0.45 }]}
            >
              <View style={[styles.radio, on && styles.radioOn]} />
              <View style={{ flex: 1 }}>
                <Text style={[type.bodyStrong, { fontSize: 15 }]}>{k.title}</Text>
                <Text style={[type.caption, { fontSize: 12 }]}>{k.sub}</Text>
              </View>
            </Pressable>
          );
        })}

        <Field label="Жанр" optional value={genre} onChangeText={setGenre} maxLength={30} placeholder="Trap, techno, lo-fi…" />

        {kind === 'track' && (
          <Glass strong glow style={styles.toggle}>
            <View style={{ flex: 1 }}>
              <Text style={[type.bodyStrong, { fontSize: 15 }]}>Открытые стемы</Text>
              <Text style={[type.caption, { fontSize: 12 }]}>Другие смогут взять дорожки для своей версии</Text>
            </View>
            <Switch value={openStems} onValueChange={setOpenStems} trackColor={{ true: '#5BE49B' }} />
          </Glass>
        )}

        {kind === 'set' && (
          <View style={{ gap: 6 }}>
            <Field
              label="Треклист"
              optional
              multiline
              value={tracklist}
              onChangeText={setTracklist}
              placeholder={'0:00 Artist - Title\n4:32 Artist - Title\n1:02:10 Artist - Title'}
              hint="Одна строка на трек: время, исполнитель, название. Можно вставить список из Rekordbox или Serato."
              style={{ minHeight: 120 }}
            />
            {parsed.length > 0 && (
              <Text style={[type.caption, { fontSize: 12 }]}>
                Нашёл {parsed.length}: {parsed.slice(0, 3).map((t) => `${clock(t.at)} ${t.title}`).join(' · ')}
                {parsed.length > 3 ? '…' : ''}
              </Text>
            )}
          </View>
        )}

        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: rights }}
          onPress={() => setRights(!rights)}
          style={styles.rights}
        >
          <View style={[styles.box, rights && { backgroundColor: studio.primary, borderColor: studio.primary }]}>
            {rights ? <Check size={14} color={studio.onPrimary} strokeWidth={3} /> : null}
          </View>
          <Text style={[type.caption, { flex: 1, color: studio.textPrimary }]}>
            {kind === 'set'
              ? 'Я автор этого сета и отвечаю за использованные в нём треки.'
              : 'Это моя музыка: я её сделал и все права у меня.'}
          </Text>
        </Pressable>

        {blocked ? <Text style={[type.caption, { textAlign: 'center', color: stem.vocals }]}>{blocked}</Text> : null}

        <PillButton
          label={stage ? `${stage}…` : 'Опубликовать'}
          variant="solid"
          disabled={!!stage || !!blocked || kind === 'remix' || track.status !== 'done'}
          onPress={go}
        />
        <Text style={[type.caption, { fontSize: 12, textAlign: 'center' }]}>
          Выложится то, что ты слышишь сейчас: текущий микс в MP3.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  cover: { width: 88, height: 88, borderRadius: 14 },
  opt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: studio.hairline,
  },
  optOn: { borderColor: studio.textPrimary, backgroundColor: glass.fill },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: studio.textMuted },
  radioOn: { borderWidth: 6, borderColor: studio.textPrimary },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18 },
  rights: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: studio.textSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
