// «Видео для TikTok / Reels»: a vertical clip of the spinning record to the current mix, with the
// title, cover, BPM and the StemBeat mark. The server draws it (1080x1920, up to a minute), the phone
// downloads it and opens the share sheet: «Сохранить видео», TikTok, Instagram, Telegram…
import { router, useLocalSearchParams } from 'expo-router';
import { X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useTopInset } from '@/components/useTopInset';
import { IconButton, PillButton, Segmented } from '@/components/ui';
import { Wordmark } from '@/components/Wordmark';
import { Vinyl } from '@/components/Vinyl';
import { useAuth } from '@/lib/auth';
import { coverUri } from '@/lib/files';
import { formatTime, livePosition, usePlayer } from '@/lib/player';
import { presetById } from '@/lib/presets';
import { effectiveMix, useStore } from '@/lib/store';
import { downloadVideo, shareVideo, startVideo, videoStatus, VIDEO_LENGTHS, type VideoLength } from '@/lib/video';
import { GUTTER, spacing, studio, type, font, themed, night, shine } from '@/theme';
import { tr } from '@/lib/i18n';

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
  const label = track.preset ? presetById(track.preset).label : tr('Свой микс');
  const busy = progress !== null;
  const blocked = track.demo || !track.jobId
    ? tr('Видео собирается на сервере, а этот трек ещё не разделён. Нажми «Разделить заново» на экране трека.')
    : track.status !== 'done'
      ? tr('Подожди, пока трек разделится.')
      : null;

  const make = async () => {
    setUri(null);
    setProgress(0);
    try {
      let job = await startVideo(track, { start: from === 'here' ? here : 0, length });
      let misses = 0;
      while (alive.current && job.status !== 'done') {
        if (job.status === 'failed') throw new Error(job.error ?? tr('Не удалось собрать видео'));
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
      Alert.alert(tr('Не удалось сделать видео'), (e as Error).message);
    }
  };

  const share = async () => {
    if (!uri) return;
    try {
      await shareVideo(uri);
    } catch (e) {
      Alert.alert(tr('Не удалось поделиться'), (e as Error).message);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: studio.backgroundSheet }}
      contentContainerStyle={{ paddingTop: top + spacing[3], paddingHorizontal: GUTTER, paddingBottom: 48, gap: 16 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={[type.title, { fontSize: 26, lineHeight: 30 }]}>{tr('Видео для TikTok')}</Text>
        <IconButton label={tr('Закрыть')} onPress={() => router.back()}>
          <X size={18} color={studio.textPrimary} />
        </IconButton>
      </View>

      {/* What the video looks like: the same layout as the server draws, scaled down. */}
      <View style={styles.frame} accessibilityLabel={tr('Превью видео: пластинка и название {title}', { title: track.title })}>
        <View style={styles.mark}>
          <Wordmark size={12} style={{ color: night.textPrimary }} />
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
        <Text style={type.label}>{tr('Длина')}</Text>
        <Segmented
          accessibilityLabel={tr('Длина видео')}
          options={VIDEO_LENGTHS.map((s) => ({ id: String(s), label: tr('{s} с', { s }) }))}
          value={String(length)}
          onChange={(v) => setLength(Number(v) as VideoLength)}
        />
      </View>

      <View style={{ gap: 8 }}>
        <Text style={type.label}>{tr('Откуда')}</Text>
        {here >= 1 ? (
          <Segmented<From>
            accessibilityLabel={tr('С какого места трека')}
            options={[
              { id: 'start', label: tr('С начала') },
              { id: 'here', label: tr('С {0}', { 0: formatTime(here) }) },
            ]}
            value={from}
            onChange={setFrom}
          />
        ) : (
          <Text style={[type.caption, { fontSize: 13 }]}>
            {tr('С начала трека. Чтобы начать с припева, включи трек, дойди до нужного места и открой это окно снова.')}
          </Text>
        )}
      </View>

      {blocked ? <Text style={[type.caption, { textAlign: 'center', color: studio.red }]}>{blocked}</Text> : null}

      {uri && !busy ? (
        <View style={{ gap: 10 }}>
          <PillButton label={tr('Поделиться видео')} variant="solid" onPress={share} />
          <PillButton label={tr('Сделать заново')} onPress={make} />
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          <PillButton
            label={busy ? (progress! >= 0.99 ? tr('Скачиваю…') : tr('Собираю видео · {0}%', { 0: Math.round(progress! * 100) })) : tr('Сделать видео')}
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
        {tr('Звук: то, что ты слышишь сейчас (')}{label.toLowerCase()}{tr('). Видео 1080×1920 для TikTok, Reels и Shorts. В меню «Поделиться» есть «Сохранить видео» и сами приложения.')}
      </Text>
    </ScrollView>
  );
}

const FRAME_W = 220;

const styles = themed(() => StyleSheet.create({
  // The video itself is black in both themes.
  frame: {
    alignSelf: 'center',
    width: FRAME_W,
    height: (FRAME_W * 16) / 9,
    borderRadius: 22,
    backgroundColor: night.backgroundBody,
    borderWidth: 1,
    borderColor: night.hairline,
    alignItems: 'center',
    paddingTop: 22,
    paddingHorizontal: 18,
    overflow: 'hidden',
  },
  mark: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  dot: { width: 4, height: 4, borderRadius: 2 },
  markText: { marginLeft: 4, ...font.display, fontSize: 9, letterSpacing: 2, color: night.textPrimary },
  previewTitle: {
    marginTop: 26,
    ...font.display,
    fontSize: 17,
    lineHeight: 20,
    letterSpacing: 0.6,
    color: night.textPrimary,
    textAlign: 'center',
  },
  previewSub: { marginTop: 6, ...font.semibold, fontSize: 8, color: night.textSecondary },
  previewFacts: { marginTop: 4, ...font.numeric, fontSize: 7, letterSpacing: 0.6, color: '#FFFFFFAA' },
  previewBar: { marginTop: 'auto', marginBottom: 46, width: '100%', height: 1.5, backgroundColor: '#FFFFFF29' },
  previewFill: { height: '100%', backgroundColor: night.textPrimary },
  bar: { height: 3, borderRadius: 2, backgroundColor: shine(0.12), overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: studio.textPrimary },
}));
