// «Видео для TikTok / Reels»: a vertical clip of the spinning record to the current mix, with the
// title, cover, BPM and the StemBeat mark. The server draws it (1080x1920, up to a minute), the phone
// downloads it and opens the share sheet: «Сохранить видео», TikTok, Instagram, Telegram…
import { router, useLocalSearchParams } from 'expo-router';
import { X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useTopInset } from '@/components/useTopInset';
import { IconButton, PillButton, Segmented } from '@/components/ui';
import { Vinyl } from '@/components/Vinyl';
import { useAuth } from '@/lib/auth';
import { coverUri } from '@/lib/files';
import { formatTime, livePosition, usePlayer } from '@/lib/player';
import { presetById } from '@/lib/presets';
import { effectiveMix, useStore } from '@/lib/store';
import { downloadVideo, shareVideo, startVideo, videoStatus, VIDEO_LENGTHS, type VideoLength } from '@/lib/video';
import { brandFont, GUTTER, spacing, stem, STEM_ORDER, studio, type } from '@/theme';

type From = 'start' | 'here';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function VideoExport() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const top = useTopInset();
  const track = useStore((s) => s.tracks.find((t) => t.id === id));
  const username = useAuth((s) => s.profile?.username ?? null);
  const playerTrack = usePlayer((p) => p.trackId);
  const [here] = useState(() => (playerTrack === id ? Math.floor(livePosition()) : 0));
  const [length, setLength] = useState<VideoLength>(30);
  const [from, setFrom] = useState<From>(here >= 1 ? 'here' : 'start');
  const [progress, setProgress] = useState<number | null>(null);
  const [uri, setUri] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);

  if (!track) return null;
  const mix = effectiveMix(track);
  const cover = coverUri(track);
  const label = track.preset ? presetById(track.preset).label : 'Свой микс';
  const busy = progress !== null;
  const blocked = track.demo || !track.jobId
    ? 'Видео собирается на сервере, а этот трек ещё не разделён. Нажми «Разделить заново» на экране трека.'
    : track.status !== 'done'
      ? 'Подожди, пока трек разделится.'
      : null;

  const make = async () => {
    setUri(null);
    setProgress(0);
    try {
      let job = await startVideo(track, { start: from === 'here' ? here : 0, length });
      let misses = 0;
      while (alive.current && job.status !== 'done') {
        if (job.status === 'failed') throw new Error(job.error ?? 'Не удалось собрать видео');
        setProgress(job.progress);
        await wait(1200);
        try {
          job = await videoStatus(job.id);
          misses = 0;
        } catch (e) {
          // A short hiccup on mobile data should not lose the video: give up after ~10 s of silence.
          if (++misses >= 8) throw e;
        }
      }
      if (!alive.current) return;
      setProgress(1);
      const file = await downloadVideo(job.id, track);
      if (!alive.current) return;
      setUri(file);
      setProgress(null);
      await shareVideo(file);
    } catch (e) {
      if (!alive.current) return;
      setProgress(null);
      Alert.alert('Не удалось сделать видео', (e as Error).message);
    }
  };

  const share = async () => {
    if (!uri) return;
    try {
      await shareVideo(uri);
    } catch (e) {
      Alert.alert('Не удалось поделиться', (e as Error).message);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: studio.backgroundSheet }}
      contentContainerStyle={{ paddingTop: top + spacing[3], paddingHorizontal: GUTTER, paddingBottom: 48, gap: 16 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={[type.title, { fontSize: 26, lineHeight: 30 }]}>Видео для TikTok</Text>
        <IconButton label="Закрыть" onPress={() => router.back()}>
          <X size={18} color={studio.textPrimary} />
        </IconButton>
      </View>

      {/* What the video looks like: the same layout as the server draws, scaled down. */}
      <View style={styles.frame} accessibilityLabel={`Превью видео: пластинка и название ${track.title}`}>
        <View style={styles.mark}>
          {STEM_ORDER.map((s) => (
            <View key={s} style={[styles.dot, { backgroundColor: stem[s] }]} />
          ))}
          <Text style={styles.markText}>STEMBEAT</Text>
        </View>
        <View style={{ marginTop: 26 }}>
          <Vinyl size={150} mix={mix} cover={cover} bpm={track.bpm} beatOffset={track.beatOffset} />
        </View>
        <Text numberOfLines={2} style={styles.previewTitle}>
          {track.title.toUpperCase()}
        </Text>
        <Text numberOfLines={1} style={styles.previewSub}>
          {[username ? `@${username}` : null, label].filter(Boolean).join(' · ')}
        </Text>
        {track.bpm ? (
          <Text style={styles.previewFacts}>
            {[`${Math.round(track.bpm)} BPM`, track.key?.toUpperCase()].filter(Boolean).join('  ·  ')}
          </Text>
        ) : null}
        <View style={styles.previewBar}>
          <View style={[styles.previewFill, { width: '30%' }]} />
        </View>
      </View>

      <View style={{ gap: 8 }}>
        <Text style={type.label}>Длина</Text>
        <Segmented
          accessibilityLabel="Длина видео"
          options={VIDEO_LENGTHS.map((s) => ({ id: String(s), label: `${s} с` }))}
          value={String(length)}
          onChange={(v) => setLength(Number(v) as VideoLength)}
        />
      </View>

      <View style={{ gap: 8 }}>
        <Text style={type.label}>Откуда</Text>
        {here >= 1 ? (
          <Segmented<From>
            accessibilityLabel="С какого места трека"
            options={[
              { id: 'start', label: 'С начала' },
              { id: 'here', label: `С ${formatTime(here)}` },
            ]}
            value={from}
            onChange={setFrom}
          />
        ) : (
          <Text style={[type.caption, { fontSize: 13 }]}>
            С начала трека. Чтобы начать с припева, включи трек, дойди до нужного места и открой это окно снова.
          </Text>
        )}
      </View>

      {blocked ? <Text style={[type.caption, { textAlign: 'center', color: stem.vocals }]}>{blocked}</Text> : null}

      {uri && !busy ? (
        <View style={{ gap: 10 }}>
          <PillButton label="Поделиться видео" variant="solid" onPress={share} />
          <PillButton label="Сделать заново" onPress={make} />
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          <PillButton
            label={busy ? (progress! >= 0.99 ? 'Скачиваю…' : `Собираю видео · ${Math.round(progress! * 100)}%`) : 'Сделать видео'}
            variant="solid"
            disabled={busy || !!blocked}
            onPress={make}
          />
          {busy ? (
            <View style={styles.bar}>
              <View style={[styles.barFill, { width: `${Math.max(4, Math.round(progress! * 100))}%` }]} />
            </View>
          ) : null}
        </View>
      )}

      <Text style={[type.caption, { fontSize: 12, textAlign: 'center' }]}>
        Звук: то, что ты слышишь сейчас ({label.toLowerCase()}). Видео 1080×1920 для TikTok, Reels и Shorts. В меню «Поделиться»
        есть «Сохранить видео» и сами приложения.
      </Text>
    </ScrollView>
  );
}

const FRAME_W = 220;

const styles = StyleSheet.create({
  frame: {
    alignSelf: 'center',
    width: FRAME_W,
    height: (FRAME_W * 16) / 9,
    borderRadius: 22,
    backgroundColor: studio.backgroundBody,
    borderWidth: 1,
    borderColor: studio.hairline,
    alignItems: 'center',
    paddingTop: 22,
    paddingHorizontal: 18,
    overflow: 'hidden',
  },
  mark: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  dot: { width: 4, height: 4, borderRadius: 2 },
  markText: { marginLeft: 4, fontFamily: brandFont.display, fontSize: 9, letterSpacing: 2, color: studio.textPrimary },
  previewTitle: {
    marginTop: 26,
    fontFamily: brandFont.display,
    fontSize: 17,
    lineHeight: 20,
    letterSpacing: 0.6,
    color: studio.textPrimary,
    textAlign: 'center',
  },
  previewSub: { marginTop: 6, fontFamily: brandFont.semibold, fontSize: 8, color: studio.textSecondary },
  previewFacts: { marginTop: 4, fontFamily: brandFont.numeric, fontSize: 7, letterSpacing: 0.6, color: '#FFFFFFAA' },
  previewBar: { marginTop: 'auto', marginBottom: 46, width: '100%', height: 1.5, backgroundColor: '#FFFFFF29' },
  previewFill: { height: '100%', backgroundColor: studio.textPrimary },
  bar: { height: 3, borderRadius: 2, backgroundColor: '#FFFFFF1F', overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: studio.textPrimary },
});
