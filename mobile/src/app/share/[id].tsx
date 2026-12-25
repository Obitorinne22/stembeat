// «Поделиться» from the player (user, 2026-12-25, like Spotify's share screen): a 9:16 picture made
// for stories — the cover, the track's name, our small logo and «Hella Sound» at the bottom — on a
// background the user picks. The picture goes out through the phone's own share menu, which lists
// Instagram (stories and feed), TikTok, WhatsApp, Telegram, Messages, «Сохранить изображение» and
// the rest, whatever is installed. Direct buttons for single apps are not here on purpose: Instagram
// and Facebook stories need a Meta app id and TikTok and Snapchat their own SDKs, and a link needs a
// public web page for the track, which does not exist yet.
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { FileMusic, Share2 } from 'lucide-react-native';
import { useRef, useState, type ComponentRef } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';

import { DOCK_CARD_RADIUS } from '@/components/DockPanel';
import { DotMask } from '@/components/DotMask';
import { Grabber } from '@/components/Grabber';
import { Halftone } from '@/components/Halftone';
import { Mask, Wordmark } from '@/components/Mask';
import { PullScreen, PullStrip, usePull } from '@/components/pull';
import { useTopInset } from '@/components/useTopInset';
import { artColor } from '@/lib/artColor';
import { useAuth } from '@/lib/auth';
import { coverUri, sourceUri } from '@/lib/files';
import { useStore } from '@/lib/store';
import { font, GUTTER, spacing, studio, themed, night } from '@/theme';
import { tr } from '@/lib/i18n';

type Bg = 'cover' | 'ink' | 'paper' | 'dots';
const BGS: { id: Bg; label: string }[] = [
  { id: 'cover', get label() { return tr('Обложка'); } },
  { id: 'ink', get label() { return tr('Чёрный'); } },
  { id: 'paper', get label() { return tr('Светлый'); } },
  { id: 'dots', get label() { return tr('Точки'); } },
];

export default function ShareScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const track = useStore((s) => s.tracks.find((t) => t.id === id));
  const author = useAuth((s) => s.profile?.username ?? null);
  const pull = usePull();
  const topInset = useTopInset();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [bg, setBg] = useState<Bg>('cover');
  const [busy, setBusy] = useState(false);
  const card = useRef<ComponentRef<typeof View>>(null);

  if (!track) return <PullScreen pull={pull}>{null}</PullScreen>;

  const cover = coverUri(track);
  // The card is 9:16 and as big as fits between the top strip and the controls.
  const cardH = Math.min(height - topInset - insets.bottom - 250, (width - GUTTER * 2) * (16 / 9));
  const cardW = Math.round((cardH * 9) / 16);
  const art = Math.round(cardW * 0.74);
  const light = bg === 'paper';
  const ink = light ? night.onPrimary : night.textStrong;

  const shareImage = async () => {
    if (Platform.OS === 'web') return;
    setBusy(true);
    try {
      // Full HD story size, whatever the preview's size on screen.
      const uri = await captureRef(card, { format: 'jpg', quality: 0.95, width: 1080, height: 1920 });
      await Sharing.shareAsync(uri, { mimeType: 'image/jpeg', UTI: 'public.jpeg', dialogTitle: tr('Поделиться треком') });
    } catch (e) {
      Alert.alert(tr('Не получилось'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const shareFile = async () => {
    const uri = sourceUri(track);
    if (!uri) return Alert.alert(tr('Файла нет'), tr('Файл трека не нашёлся в телефоне.'));
    try {
      await Sharing.shareAsync(uri, { dialogTitle: track.title });
    } catch (e) {
      Alert.alert(tr('Не получилось'), (e as Error).message);
    }
  };

  return (
    <PullScreen pull={pull}>
      <PullStrip pull={pull} style={{ paddingTop: topInset + 4 }}>
        <Grabber label={tr('Закрыть')} onClose={pull.close} />
        <Text style={styles.title}>{tr('Поделиться')}</Text>
      </PullStrip>

      <View style={styles.body}>
        {/* What goes out is the inner view: a full 9:16 rectangle, edge to edge. Only the preview is
            rounded, by the frame around it: rounded corners in the file came out white in other apps. */}
        <View style={styles.card}>
        <View ref={card} collapsable={false} style={{ width: cardW, height: cardH, backgroundColor: night.backgroundBody }}>
          <Background kind={bg} cover={cover} seed={track.id} />
          <View style={styles.cardContent}>
            <View style={[styles.art, { width: art, height: art }]}>
              {cover ? (
                <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" />
              ) : (
                <DotMask width={art} height={art} playing={false} />
              )}
            </View>
            <View style={{ width: art, gap: 2 }}>
              <Text numberOfLines={2} style={[styles.trackTitle, { color: ink, fontSize: Math.round(cardW * 0.075) }]}>
                {track.title}
              </Text>
              {author ? (
                <Text numberOfLines={1} style={[styles.trackSub, { color: light ? '#0A0A0A99' : night.textSecondary }]}>
                  {author}
                </Text>
              ) : null}
            </View>
          </View>
          <View style={styles.brand}>
            <Mask width={Math.round(cardW * 0.07)} cable={false} color={light ? night.onPrimary : night.textPrimary} />
            <Wordmark size={Math.round(cardW * 0.05)} style={{ color: ink }} />
          </View>
        </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, alignSelf: 'stretch' }} contentContainerStyle={styles.bgs}>
          {BGS.map((b) => (
            <Pressable
              key={b.id}
              accessibilityRole="button"
              accessibilityState={{ selected: bg === b.id }}
              onPress={() => setBg(b.id)}
              style={[styles.chip, bg === b.id && styles.chipOn]}
            >
              <Text style={[styles.chipText, bg === b.id && { color: studio.onPrimary }]}>{b.label}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <View style={[styles.actions, { paddingBottom: Math.max(insets.bottom, spacing[4]) }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr('Отправить трек файлом')}
            onPress={shareFile}
            style={({ pressed }) => [styles.round, pressed && { opacity: 0.75 }]}
          >
            <FileMusic size={20} color={studio.textStrong} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr('Поделиться картинкой')}
            accessibilityHint={tr('Истории, мессенджеры, сохранить в Фото')}
            disabled={busy}
            onPress={shareImage}
            style={({ pressed }) => [styles.main, { opacity: busy ? 0.6 : pressed ? 0.85 : 1 }]}
          >
            <Share2 size={18} color={studio.onPrimary} />
            <Text style={styles.mainText}>{busy ? tr('Готовлю картинку…') : tr('Поделиться картинкой')}</Text>
          </Pressable>
        </View>
      </View>
    </PullScreen>
  );
}

/** The picture that goes out is the same in both themes. */
function Background({ kind, cover, seed }: { kind: Bg; cover: string | null; seed: string }) {
  if (kind === 'paper') return <View style={[StyleSheet.absoluteFill, { backgroundColor: night.textStrong }]} />;
  if (kind === 'ink') return <View style={[StyleSheet.absoluteFill, { backgroundColor: night.backgroundBody }]} />;
  if (kind === 'dots')
    return (
      <View style={[StyleSheet.absoluteFill, { backgroundColor: night.backgroundBody }]}>
        <Halftone kind="grey" width="100%" height="100%" style={{ opacity: 0.5 }} />
      </View>
    );
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: artColor(seed).glow }]}>
      {cover ? <Image source={{ uri: cover }} blurRadius={50} contentFit="cover" style={StyleSheet.absoluteFill} /> : null}
      <LinearGradient
        colors={['rgba(10,10,10,0.15)', 'rgba(10,10,10,0.55)', 'rgba(10,10,10,0.9)']}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  title: { ...font.heading, fontSize: 22, letterSpacing: -0.4, color: studio.textStrong, textAlign: 'center', marginTop: 2 },
  body: { flex: 1, alignItems: 'center', justifyContent: 'space-evenly', gap: spacing[3] },
  card: { borderRadius: DOCK_CARD_RADIUS, overflow: 'hidden' },
  cardContent: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing[4] },
  art: { borderRadius: 18, overflow: 'hidden', backgroundColor: night.panel, alignItems: 'center', justifyContent: 'center' },
  trackTitle: { ...font.heading, letterSpacing: -0.4 },
  trackSub: { ...font.regular, fontSize: 14 },
  brand: { position: 'absolute', bottom: 18, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  bgs: { gap: 8, paddingHorizontal: GUTTER },
  chip: {
    height: 38,
    paddingHorizontal: 16,
    borderRadius: 19,
    justifyContent: 'center',
    backgroundColor: studio.glass,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: studio.glassEdge,
  },
  chipOn: { backgroundColor: studio.primary, borderColor: studio.primary },
  chipText: { ...font.semibold, fontSize: 15, color: studio.textStrong },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], alignSelf: 'stretch', paddingHorizontal: GUTTER },
  round: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: studio.glass,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: studio.glassEdge,
  },
  main: {
    flex: 1,
    height: 50,
    borderRadius: 25,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: studio.primary,
  },
  mainText: { ...font.headingSemi, fontSize: 16, color: studio.onPrimary },
}));
