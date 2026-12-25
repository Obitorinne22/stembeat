// «Выложить на Сцену». Opens from a track (publishes what you hear now, rendered to MP3) or from a file
// in Медиатека → Готовые (`file` param: that file goes up as is). The author is the nickname.
// Rules (user, 2026-11-28): own music and DJ sets go public; a verse or cover over someone else's song
// goes public with a copyright warning, but only with the user's own voice on it (a take in the Studio);
// someone else's song as is stays in Медиатека. A song over an open beat from «Сцена» credits the beat.
// Fills the screen like a static page (user, 2026-11-25), and scrolls only when the keyboard is up.
import { router, useLocalSearchParams } from 'expo-router';
import { Check, X } from 'lucide-react-native';
import { useState } from 'react';
import {
  Alert,
  Keyboard,
  Linking,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  ScrollView,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Field } from '@/components/Form';
import { Toggle } from '@/components/Toggle';
import { glass } from '@/components/Glass';
import { useTopInset } from '@/components/useTopInset';
import { IconButton, PillButton } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { coverUri, exportUri } from '@/lib/files';
import { DJ_ENABLED } from '@/lib/features';
import { clock, parseTracklist, publish, sceneAvailable } from '@/lib/scene';
import { useStore } from '@/lib/store';
import { GUTTER, spacing, stem, studio, type, font } from '@/theme';
import { CoverDisc } from '@/components/CoverDisc';
import { tr } from '@/lib/i18n';

type Kind = 'track' | 'set' | 'remix';

/** «Пользовательское соглашение и правила музыки»; App Store review wants it next to the rights box. */
const RULES_URL = 'https://claude.ai/artifact/Fqf7WDmA4fGU32o1KM51tz';

const ALL_KINDS: { id: Kind; title: string; sub: string }[] = [
  {
    id: 'track',
    get title() { return tr('Мой трек'); },
    get sub() { return tr('Бит или трек, который сделал ты. Увидят все.'); },
  },
  {
    id: 'set',
    get title() { return tr('DJ-сет'); },
    get sub() { return tr('Длинный микс с треклистом и таймкодами.'); },
  },
  {
    id: 'remix',
    get title() { return tr('Кавер'); },
    get sub() { return tr('Твой голос поверх чужого трека. Выложить можно, но правообладатель может попросить убрать: лучше записывать на свои или открытые биты со Сцены.'); },
  },
];

/** DJ sets are hidden for the beta (lib/features.ts). */
const KINDS = ALL_KINDS.filter((k) => k.id !== 'set' || DJ_ENABLED);

export default function Publish() {
  // kind + tracklist come prefilled from a set just recorded on the DJ console.
  const params = useLocalSearchParams<{
    id: string;
    file?: string;
    kind?: string;
    tracklist?: string;
  }>();
  const { id, file } = params;
  const top = useTopInset();
  const { bottom } = useSafeAreaInsets();
  const track = useStore((s) => s.tracks.find((t) => t.id === id));
  const addExport = useStore((s) => s.addExport);
  const updateExport = useStore((s) => s.updateExport);
  const saved = file ? track?.exports?.find((e) => e.file === file) : undefined;
  const username = useAuth((s) => s.profile?.username ?? null);
  const signedIn = useAuth((s) => !!s.user && s.user.provider !== 'demo');
  const [title, setTitle] = useState(saved?.title ?? track?.title ?? '');
  const [kind, setKind] = useState<Kind>(params.kind === 'set' && DJ_ENABLED ? 'set' : 'track');
  const [genre, setGenre] = useState('');
  const [openStems, setOpenStems] = useState(false);
  const [tracklist, setTracklist] = useState(params.tracklist ?? '');
  const [rights, setRights] = useState(false);
  const [stage, setStage] = useState<string | null>(null);

  if (!track) return null;
  const ownVoice = (track.takes ?? []).some((k) => k.on);
  const cover = (saved ? coverUri({ cover: saved.cover }) : null) ?? coverUri(track);
  const fileMissing = !!saved && !exportUri(saved);
  const parsed = kind === 'set' ? parseTracklist(tracklist) : [];
  const source = saved
    ? `${saved.label} · ${saved.format.toUpperCase()}`
    : track.status === 'done'
      ? tr('Текущий микс, соберётся в MP3')
      : tr('Трек ещё разделяется');
  const blocked = !sceneAvailable()
    ? tr('Публикация работает, когда приложение подключено к серверу.')
    : !signedIn
      ? tr('Войди в аккаунт: на Сцене трек подписывается твоим ником.')
      : fileMissing
        ? tr('Файл не найден на телефоне. Сохрани трек ещё раз.')
        : kind === 'remix' && !ownVoice
          ? tr('Чужой трек без твоего голоса выложить нельзя: он останется в Медиатеке. Запиши куплет в Студии.')
          : null;
  const ready = !blocked && rights && !!title.trim() && (!!saved || track.status === 'done');

  const go = async () => {
    if (!title.trim()) return Alert.alert(tr('Название пустое'), tr('Придумай название треку.'));
    if (!rights)
      return Alert.alert(tr('Подтверди права'), tr('Отметь, что это твоя музыка или у тебя есть право её публиковать.'));
    Keyboard.dismiss();
    try {
      const res = await publish(
        {
          track,
          title,
          kind: kind === 'remix' ? 'track' : kind,
          genre,
          openStems: kind === 'track' && openStems,
          tracklist: parsed,
          file: saved,
        },
        setStage,
      );
      // Remember it on the file, so Медиатека shows «На Сцене» and does not offer to publish it twice.
      if (res.rendered)
        addExport(track.id, {
          ...res.file,
          title: title.trim(),
          postId: res.postId,
        });
      else updateExport(track.id, res.file.file, { postId: res.postId });
      setStage(null);
      router.replace({ pathname: '/post/[id]', params: { id: res.postId } });
    } catch (e) {
      setStage(null);
      Alert.alert(tr('Не удалось опубликовать'), (e as Error).message);
    }
  };

  const current = KINDS.find((k) => k.id === kind)!;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: studio.backgroundSheet }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Scrolls only when it must (keyboard open, small phone): with the keyboard up the fixed layout
          squeezed the fields and the rights box, the hint and «Войти» slid on top of the genre field
          (user's screenshot, 2026-11-28). Without the keyboard it still fills the screen. */}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: top + spacing[2],
          paddingHorizontal: GUTTER,
          paddingBottom: bottom + spacing[3],
        }}
      >
        <View style={styles.head}>
          <Text style={[type.title, { fontSize: 26, lineHeight: 30 }]}>{tr('Выложить на Сцену')}</Text>
          <IconButton label={tr('Закрыть')} onPress={() => router.back()}>
            <X size={18} color={studio.textPrimary} />
          </IconButton>
        </View>

        <View style={{ flexGrow: 1, gap: 14, marginTop: spacing[3] }}>
          <View style={styles.card}>
            <CoverDisc size={76} uri={cover} seed={track.id} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <TextInput
                accessibilityLabel={tr('Название')}
                value={title}
                onChangeText={setTitle}
                maxLength={80}
                placeholder={tr('Название трека')}
                placeholderTextColor={studio.textMuted}
                returnKeyType="done"
                style={styles.titleInput}
              />
              <Text numberOfLines={1} style={[type.caption, { fontSize: 12 }]}>
                {username ?? tr('Гость')} · {source}
              </Text>
              {track.basedOn ? (
                <Text numberOfLines={1} style={[type.caption, { fontSize: 12, color: studio.textPrimary }]}>
                  {tr('Бит:')}{' '}{track.basedOn.author} — {track.basedOn.title}
                </Text>
              ) : null}
            </View>
          </View>

          <View accessibilityRole="radiogroup" style={styles.kinds}>
            {KINDS.map((k) => {
              const on = kind === k.id;
              return (
                <Pressable
                  key={k.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => setKind(k.id)}
                  style={[styles.kind, on && (k.id === 'remix' ? styles.kindLocked : styles.kindOn)]}
                >
                  <Text
                    style={[
                      styles.kindText,
                      on && {
                        color: k.id === 'remix' ? stem.vocals : studio.onPrimary,
                      },
                    ]}
                  >
                    {k.title}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text
            style={[
              type.caption,
              {
                fontSize: 12,
                marginTop: -6,
                color: kind === 'remix' ? stem.vocals : studio.textSecondary,
              },
            ]}
          >
            {current.sub}
          </Text>

          <Field
            label={tr('Жанр')}
            optional
            value={genre}
            onChangeText={setGenre}
            maxLength={30}
            placeholder="Trap, techno, lo-fi…"
          />

          {kind === 'track' && (
            <View style={styles.toggle}>
              <View style={{ flex: 1 }}>
                <Text style={[type.bodyStrong, { fontSize: 15 }]}>{tr('Открытые стемы')}</Text>
                <Text style={[type.caption, { fontSize: 12 }]}>{tr('Другие смогут взять дорожки для своей версии')}</Text>
              </View>
              <Toggle value={openStems} onValueChange={setOpenStems} accessibilityLabel={tr('Открытые дорожки')} />
            </View>
          )}

          {kind === 'set' && (
            <View style={{ flexGrow: 1, gap: 6, minHeight: 140 }}>
              <Text style={type.label}>{tr('Треклист')}</Text>
              <TextInput
                accessibilityLabel={tr('Треклист')}
                multiline
                value={tracklist}
                onChangeText={setTracklist}
                placeholder={'0:00 Artist - Title\n4:32 Artist - Title\n1:02:10 Artist - Title'}
                placeholderTextColor={studio.textMuted}
                style={styles.tracklist}
              />
              <Text numberOfLines={1} style={[type.caption, { fontSize: 12 }]}>
                {parsed.length > 0
                  ? tr('Нашёл {length}: {1}', { length: parsed.length, 1: parsed
                      .slice(0, 3)
                      .map((t) => `${clock(t.at)} ${t.title}`)
                      .join(' · ') })
                  : tr('Одна строка на трек: время, исполнитель, название.')}
              </Text>
            </View>
          )}
        </View>

        {/* Bottom block stays put: rights, the reason it is blocked, the button. */}
        <View style={{ gap: 10, paddingTop: spacing[3] }}>
          {saved?.postId ? (
            <Pressable
              accessibilityRole="link"
              onPress={() =>
                router.replace({
                  pathname: '/post/[id]',
                  params: { id: saved.postId! },
                })
              }
            >
              <Text style={[type.caption, { fontSize: 12, textAlign: 'center', color: studio.red }]}>
                {tr('Этот файл уже на Сцене. Открыть публикацию')}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: rights }}
            onPress={() => setRights(!rights)}
            style={styles.rights}
          >
            <View
              style={[
                styles.box,
                rights && {
                  backgroundColor: studio.primary,
                  borderColor: studio.primary,
                },
              ]}
            >
              {rights ? <Check size={14} color={studio.onPrimary} strokeWidth={3} /> : null}
            </View>
            <Text style={[type.caption, { flex: 1, color: studio.textPrimary }]}>
              {kind === 'set'
                ? tr('Это мой сет: я свёл его сам, а не выкладываю чужой. ')
                : kind === 'remix'
                  ? tr('Голос мой. Я понимаю, что трек под ним чужой и его могут попросить убрать. ')
                  : track.basedOn
                    ? tr('Голос мой, бит открытый: {author}. ', { author: track.basedOn.author })
                    : tr('Это моя музыка или у меня есть право её публиковать. ')}
              <Text
                accessibilityRole="link"
                onPress={() => void Linking.openURL(RULES_URL)}
                style={{
                  color: studio.textSecondary,
                  textDecorationLine: 'underline',
                }}
              >
                {tr('Правила')}
              </Text>
            </Text>
          </Pressable>
          {blocked ? (
            <Text style={[type.caption, { fontSize: 12, textAlign: 'center', color: stem.vocals }]}>{blocked}</Text>
          ) : null}
          {blocked && sceneAvailable() && !signedIn ? (
            <PillButton label={tr('Войти')} variant="solid" onPress={() => router.push('/profile')} />
          ) : kind === 'remix' && !ownVoice ? (
            <PillButton label={tr('Оставить в Медиатеке')} onPress={() => router.back()} />
          ) : (
            <PillButton
              label={stage ? `${stage}…` : tr('Опубликовать')}
              variant="solid"
              disabled={!!stage || !ready}
              onPress={go}
            />
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: glass.border,
    backgroundColor: glass.fill,
  },
  titleInput: {
    color: studio.textPrimary,
    ...font.semibold,
    fontSize: 19,
    paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth * 2,
    borderBottomColor: studio.outline,
  },
  kinds: {
    flexDirection: 'row',
    padding: 4,
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: glass.border,
    backgroundColor: glass.fill,
  },
  kind: {
    flex: 1,
    height: 40,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  kindOn: { backgroundColor: studio.primary },
  kindLocked: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: `${stem.vocals}88`,
  },
  kindText: {
    ...font.semibold,
    fontSize: 14,
    color: studio.textSecondary,
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: glass.border,
    backgroundColor: glass.fill,
  },
  tracklist: {
    flex: 1,
    color: studio.textPrimary,
    ...font.regular,
    fontSize: 14,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: studio.outline,
    textAlignVertical: 'top',
  },
  rights: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 4,
  },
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
