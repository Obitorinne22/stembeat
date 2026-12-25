// Студия: record vocals over the track (its current mix is the beat), keep several takes, trim and
// move them, put effects on them (clean-up, compressor, EQ, reverb, echo, doubling, «Автотюн»), and
// «Свести» everything into one file in Медиатека → Готовые.
// Recording and playback work in Expo Go (effects rendered by the server). In the StemBeat build the
// native engine records, keeps takes on the beat and plays EQ / reverb / echo / «Рация» live.
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { router, useLocalSearchParams } from 'expo-router';
import { Headphones, Pause, Play, SkipBack, Trash2 } from 'lucide-react-native';
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActionSheetIOS, Alert, Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Fader } from '@/components/Fader';
import { Glass } from '@/components/Glass';
import { Grabber } from '@/components/Grabber';
import { DockPanel, dockCard } from '@/components/DockPanel';
import { Toggle } from '@/components/Toggle';
import { VoiceStage } from '@/components/VoiceStage';
import { useDragToClose } from '@/components/useDragToClose';
import { useTopInset } from '@/components/useTopInset';
import { IconButton, PillButton, SectionLabel } from '@/components/ui';
import { exportUri, shareFile } from '@/lib/files';
import {
  formatTime,
  livePosition,
  load,
  outputLatency,
  pause,
  play,
  seek,
  setBeatGain,
  setRecordingMode,
  whenLoaded,
  prepareDeck,
  setStudioOpen,
  usePlayer,
} from '@/lib/player';
import { nativeAudio } from '@/lib/engine';
import { requirePro } from '@/lib/pro';
import { toolsOf, useStore, type Track } from '@/lib/store';
import {
  dropTakeFile,
  fxOf,
  hasFx,
  keepTake,
  liveFxOf,
  needsServer,
  serverPartOf,
  NEUTRAL_FX,
  presetFx,
  renderPreview,
  renderStudioMix,
  tailOf,
  takeIn,
  takeStart,
  takeUri,
  tuneKey,
  VOCAL_PRESETS,
  type StudioTake,
  type VocalFx,
  type VocalPresetId,
} from '@/lib/studio';
import { releaseTakes, setTakeSources, setTakeVolume, type TakeSource } from '@/lib/studioPlayer';
import { playbackRate } from '@/lib/tools';
import { VoiceRecorder } from '@/lib/voiceRecorder';
import { alignTake } from '@/lib/align';
import { dock, font, GUTTER, spacing, stem, studio, type } from '@/theme';

// Record = the one signal red (Hella Sound).
const REC = studio.red;

type Param = { key: keyof VocalFx; label: string; min: number; max: number; step: number; unit: string };

const PARAMS: Param[] = [
  { key: 'clean', label: 'Чистка шума', min: 0, max: 1, step: 0.05, unit: '%' },
  { key: 'comp', label: 'Компрессор', min: 0, max: 1, step: 0.05, unit: '%' },
  { key: 'low', label: 'Низ', min: -12, max: 12, step: 0.5, unit: 'dB' },
  { key: 'presence', label: 'Разборчивость', min: -12, max: 12, step: 0.5, unit: 'dB' },
  { key: 'air', label: 'Воздух', min: -12, max: 12, step: 0.5, unit: 'dB' },
  { key: 'deess', label: 'Анти-шипение', min: 0, max: 1, step: 0.05, unit: '%' },
  { key: 'reverb', label: 'Реверб', min: 0, max: 1, step: 0.05, unit: '%' },
  { key: 'echo', label: 'Эхо', min: 0, max: 1, step: 0.05, unit: '%' },
  { key: 'double', label: 'Дабл', min: 0, max: 1, step: 0.05, unit: '%' },
  { key: 'tune', label: 'Автотюн', min: 0, max: 1, step: 0.05, unit: '%' },
  { key: 'pitch', label: 'Тон голоса', min: -12, max: 12, step: 1, unit: 'пт' },
  { key: 'gain', label: 'Усиление', min: -12, max: 12, step: 0.5, unit: 'dB' },
];

const fmtParam = (p: Param, v: number) =>
  p.unit === '%' ? `${Math.round(v * 100)}%` : `${v > 0 ? '+' : ''}${p.step < 1 ? v.toFixed(1) : v} ${p.unit}`;

/** Settings that change how the server renders the take: a new preview is needed when they change. */
const renderKey = (t: Track, k: StudioTake, live: boolean) =>
  JSON.stringify([live ? serverPartOf(fxOf(k)) : fxOf(k), k.trimStart.toFixed(2), k.trimEnd.toFixed(2), tuneKey(t)]);

export default function StudioScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const track = useStore((s) => s.tracks.find((t) => t.id === id));
  const updateTrack = useStore((s) => s.updateTrack);
  const addTake = useStore((s) => s.addTake);
  const updateTake = useStore((s) => s.updateTake);
  const removeTake = useStore((s) => s.removeTake);
  const addExport = useStore((s) => s.addExport);
  const playing = usePlayer((p) => p.playing);
  const duration = usePlayer((p) => p.duration);
  const problem = usePlayer((p) => p.problem);
  const topInset = useTopInset();
  const drag = useDragToClose(() => router.back(), 110);
  const echoCancel = useStore((s) => !!s.echoCancel);
  const setEchoCancel = useStore((s) => s.setEchoCancel);

  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const rec = useAudioRecorderState(recorder, 100);
  const [recording, setRecording] = useState<{ at: number } | null>(null);
  const levels = useRef<number[]>([]);
  /** Native engine: its recorder (in Expo Go the expo-audio one above records). */
  const voice = useRef<VoiceRecorder | null>(null);
  /** The tail of `levels`, for the live red wave on the stage. */
  const [tail, setTail] = useState<number[]>([]);
  const [nativeRec, setNativeRec] = useState({ level: 0, seconds: 0 });
  const recSeconds = nativeAudio() ? nativeRec.seconds : rec.durationMillis / 1000;
  const [selected, setSelected] = useState<string | null>(null);
  const [fine, setFine] = useState(false);
  const [mixing, setMixing] = useState(false);
  /** A short line under the timeline: what the app did by itself (aligned the take…). */
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 5000);
    return () => clearTimeout(t);
  }, [note]);
  /** Rendered previews with effects: take id → the settings they were made with and the file. */
  const [previews, setPreviews] = useState<Record<string, { key: string; uri: string }>>({});
  const [busy, setBusy] = useState<Record<string, string | null>>({});

  const takes = useMemo(() => track?.takes ?? [], [track?.takes]);
  /** The native engine plays EQ / reverb / echo / «Рация» itself, without the server. */
  const live = !!nativeAudio();
  const sel = takes.find((k) => k.id === selected) ?? null;

  useEffect(() => {
    if (track?.status === 'done') load(track);
    setStudioOpen(true);
    return () => {
      setStudioOpen(false);
      setBeatGain(1);
      releaseTakes();
      void setRecordingMode(false);
    };
  }, [track?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const beatLevel = track?.studioBeat ?? 1;
  useEffect(() => setBeatGain(beatLevel), [beatLevel]);

  // Native recorder: sample its level every 100 ms for the meter and the take's waveform.
  useEffect(() => {
    if (!recording) return;
    const started = Date.now();
    const timer = setInterval(() => {
      setTail(levels.current.slice(-90));
      const v = voice.current;
      if (!v) return;
      const level = v.takeLevel();
      levels.current.push(level);
      setNativeRec({ level, seconds: (Date.now() - started) / 1000 });
    }, 100);
    return () => {
      clearInterval(timer);
      setTail([]);
    };
  }, [recording]);

  // Loudness while recording, for the take's waveform and the meter.
  useEffect(() => {
    if (!recording || !rec.isRecording || voice.current) return;
    const db = rec.metering ?? -60;
    levels.current.push(Math.max(0, Math.min(1, (db + 60) / 60)));
  }, [rec.durationMillis]); // eslint-disable-line react-hooks/exhaustive-deps

  // Effects: ask the server for each take's preview a moment after its settings stop changing.
  const keys = useMemo(
    () =>
      track
        ? takes
            .filter((k) => (live ? needsServer(fxOf(k)) : hasFx(fxOf(k))))
            .map((k) => [k, renderKey(track, k, live)] as const)
        : [],
    [takes, track, live],
  );
  useEffect(() => {
    if (!track) return;
    const todo = keys.filter(([k, key]) => previews[k.id]?.key !== key);
    if (!todo.length) return;
    const timer = setTimeout(() => {
      todo.forEach(([k, key]) => {
        setBusy((b) => ({ ...b, [k.id]: 'Обрабатываю на сервере…' }));
        renderPreview(track, k, live ? serverPartOf(fxOf(k)) : undefined)
          .then((uri) => {
            setPreviews((p) => ({ ...p, [k.id]: { key, uri } }));
            setBusy((b) => ({ ...b, [k.id]: null }));
          })
          .catch((e: Error) =>
            setBusy((b) => ({
              ...b,
              [k.id]: /network|fetch|connect/i.test(e.message)
                ? 'Эффекты не применились: сервер не отвечает. Пока играет запись без обработки.'
                : `Эффекты не применились: ${e.message}`,
            })),
          );
      });
    }, 700);
    return () => clearTimeout(timer);
  }, [keys]); // eslint-disable-line react-hooks/exhaustive-deps

  // What plays: the rendered preview when it matches the settings, else the raw take (no effects).
  useEffect(() => {
    if (!track) return;
    const list: TakeSource[] = [];
    takes.forEach((k) => {
      if (!k.on || k.trimEnd <= k.trimStart) return;
      const fx = fxOf(k);
      const pv = previews[k.id];
      if (live) {
        // The phone plays EQ, reverb, echo, «Рация», «Тон голоса», «Дабл» and «Усиление» itself; the
        // server's render (clean-up, compressor, de-esser, tune) replaces the raw take when ready.
        // Until then the raw take plays with the live part, so every slider is heard at once.
        const ready = needsServer(fx) && pv && pv.key === renderKey(track, k, true);
        const uri = ready ? pv.uri : takeUri(k);
        if (uri)
          list.push({
            id: k.id,
            uri,
            fileOffset: ready ? 0 : k.trimStart,
            at: takeIn(k),
            length: k.trimEnd - k.trimStart,
            volume: k.volume,
            fx: liveFxOf(fx),
          });
        return;
      }
      if (hasFx(fx) && pv && pv.key === renderKey(track, k, false)) {
        list.push({ id: k.id, uri: pv.uri, fileOffset: 0, at: takeIn(k), length: k.trimEnd - k.trimStart + tailOf(fx), volume: k.volume });
        return;
      }
      const uri = takeUri(k);
      if (uri) list.push({ id: k.id, uri, fileOffset: k.trimStart, at: takeIn(k), length: k.trimEnd - k.trimStart, volume: k.volume });
    });
    setTakeSources(list);
  }, [takes, previews, track, live]);

  if (!track) {
    return (
      <SafeAreaView style={styles.center}>
        <Text style={type.title}>Трек не найден</Text>
        <PillButton label="Назад" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }

  const tools = toolsOf(track);
  const length = track.duration ?? duration;
  const canMix = !mixing && !recording && takes.some((k) => k.on);
  const noStems = track.demo || !track.jobId || !!problem;

  const startRecording = async () => {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Нет доступа к микрофону', 'Разреши микрофон для Hella Sound (или Expo Go) в Настройках телефона.');
      return;
    }
    try {
      await setRecordingMode(true);
      levels.current = [];
      if (nativeAudio()) {
        // Native: the beat decoded first, then the recorder, then the beat; the take is placed by
        // both latencies.
        if (track.status === 'done') load(track);
        prepareDeck();
        await whenLoaded();
        const v = await VoiceRecorder.create(echoCancel);
        await v.start();
        const t0 = Date.now();
        voice.current = v;
        await play();
        // The file starts at t0; the singer hears the beat late (output) and the mic is late (input).
        const rate = playbackRate(toolsOf(track));
        const sinceStart = (Date.now() - t0) / 1000;
        const late = v.inputLatency + outputLatency();
        setNativeRec({ level: 0, seconds: 0 });
        setRecording({ at: livePosition() - (sinceStart + late) * rate });
        setSelected(null);
        return;
      }
      await recorder.prepareToRecordAsync();
      if (track.status === 'done') load(track);
      await play();
      recorder.record();
      setRecording({ at: livePosition() });
      setSelected(null);
    } catch (e) {
      pause();
      voice.current?.dispose();
      voice.current = null;
      Alert.alert('Не получилось начать запись', (e as Error).message);
    }
  };

  const stopRecording = async () => {
    if (!recording) return;
    const at = recording.at;
    setRecording(null);
    try {
      let seconds: number;
      let uri: string | null;
      const v = voice.current;
      if (v) {
        voice.current = null;
        const out = await v.stop();
        v.dispose();
        pause();
        uri = out?.uri ?? null;
        seconds = out?.seconds || nativeRec.seconds;
      } else {
        seconds = (recorder.getStatus().durationMillis || rec.durationMillis) / 1000;
        await recorder.stop();
        pause();
        uri = recorder.uri;
      }
      if (!uri || seconds < 0.3) return;
      const n = takes.length + 1;
      const take: StudioTake = {
        id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name: `Дубль ${n}`,
        file: keepTake(uri),
        createdAt: Date.now(),
        recordedAt: at,
        nudge: 0,
        duration: seconds,
        // A take can start a moment before the beat (latency): that bit is trimmed off.
        trimStart: Math.min(seconds, Math.max(0, -at)),
        trimEnd: seconds,
        volume: 1,
        on: true,
        preset: 'raw',
        fx: { ...NEUTRAL_FX },
        levels: levels.current.slice(0, 6000),
      };
      addTake(track.id, take);
      setSelected(take.id);
      if (v?.onSpeaker && !v.cancelsEcho)
        setNote('Бит играл из динамика, поэтому он слышен и в записи. Для чистого голоса надень наушники или включи «Глушить бит из динамика».');
      seek(Math.max(0, at));
      // «Голос сам встаёт в долю»: the take's syllables against the beat grid (native engine only).
      if (v && playbackRate(toolsOf(track)) === 1) {
        void alignTake(takeUri(take) ?? uri, take.recordedAt, track.bpm, track.beatOffset ?? 0).then((shift) => {
          if (shift == null) return;
          updateTake(track.id, take.id, { nudge: shift });
          setNote(`${take.name} выровнен по биту: ${shift > 0 ? '+' : ''}${Math.round(shift * 1000)} мс. Поправить можно в «Сдвиг».`);
        });
      }
    } catch (e) {
      Alert.alert('Запись не сохранилась', (e as Error).message);
    }
  };

  const togglePlay = () => {
    if (recording) return void stopRecording();
    if (playing) pause();
    else void play();
  };

  const mixDown = async () => {
    const format = await askFormat();
    if (!format) return;
    if (format === 'wav' && !requirePro('wav')) return;
    if (noStems && !(await confirmVoiceOnly())) return;
    setMixing(true);
    try {
      const e = await renderStudioMix(noStems ? { ...track, jobId: null } : track, format);
      addExport(track.id, e);
      const uri = exportUri(e);
      if (uri) await shareFile(uri, e.format);
    } catch (err) {
      Alert.alert('Не удалось свести', (err as Error).message);
    } finally {
      setMixing(false);
    }
  };

  const setFx = (k: StudioTake, patch: Partial<VocalFx>) =>
    updateTake(track.id, k.id, { fx: { ...fxOf(k), ...patch }, preset: null });

  const deleteTake = (k: StudioTake) =>
    Alert.alert(`Удалить «${k.name}»?`, 'Запись удалится с телефона.', [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить',
        style: 'destructive',
        onPress: () => {
          removeTake(track.id, k.id);
          dropTakeFile(k);
          setSelected(null);
        },
      },
    ]);

  return (
    <Animated.View style={[{ flex: 1, backgroundColor: studio.backgroundBody }, drag.style]}>
    <SafeAreaView edges={['left', 'right']} style={{ flex: 1 }}>
      {/* Grabber instead of a chevron: pull the header down (or tap the bar) to close. */}
      <View {...drag.handlers} style={{ paddingTop: topInset }}>
      <Grabber label="Закрыть студию" onClose={() => router.back()} />
      <View style={styles.top}>
        <View style={{ flex: 1 }}>
          <Text style={[type.title, { fontSize: 26, lineHeight: 30 }]}>Запись</Text>
          <Text numberOfLines={1} style={type.caption}>
            {track.title}
          </Text>
        </View>
        <Clock length={length} recording={!!recording} />
      </View>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {/* The stage takes all free height, so the screen has no empty middle; with a take open it
            gets smaller and the take's settings follow. */}
        <VoiceStage
          track={track}
          takes={takes}
          length={length}
          recording={recording}
          live={{ levels: tail, seconds: recSeconds }}
          style={[styles.stage, sel ? { height: 150 } : { flex: 1, minHeight: 170 }]}
        />
        <Timeline
          track={track}
          takes={takes}
          length={length}
          selected={selected}
          onSelect={setSelected}
          recording={recording}
          recSeconds={recSeconds}
        />

        {note ? (
          <Text accessibilityLiveRegion="polite" style={[type.caption, { fontSize: 12, color: studio.textPrimary, textAlign: 'center' }]}>
            {note}
          </Text>
        ) : null}
        {!takes.length && !recording ? (
          <View style={styles.hint}>
            <Headphones size={18} color={studio.textSecondary} />
            <Text style={[type.caption, { flexShrink: 1 }]}>Надень наушники и нажми запись. Голос ляжет поверх бита.</Text>
          </View>
        ) : null}
        {playbackRate(tools) !== 1 ? (
          <View style={styles.warn}>
            <Text style={[type.caption, { fontSize: 12, color: studio.textPrimary }]}>
              Темп трека изменён. Свести можно только в оригинальном темпе, иначе голос разъедется с битом.
            </Text>
            <PillButton
              small
              label="Вернуть темп 1×"
              onPress={() => useStore.getState().setTools(track.id, { tempo: 1, keepTempo: true })}
            />
          </View>
        ) : null}
        {noStems ? (
          <View style={styles.warn}>
            <Text style={[type.caption, { fontSize: 12, color: studio.textPrimary }]}>
              {problem === 'offline'
                ? 'Сервер не отвечает: записывать и слушать можно, а эффекты и сведение заработают, когда сервер снова будет на связи.'
                : 'Трек не разделён на сервере: записывать можно, бит играет оригиналом, но эффекты и сведение с битом заработают, когда сервер разделит трек.'}
            </Text>
          </View>
        ) : null}

        {sel ? (
          <TakePanel
            track={track}
            take={sel}
            status={busy[sel.id] ?? null}
            fine={fine}
            setFine={setFine}
            onFx={(patch) => setFx(sel, patch)}
            onPreset={(p) => updateTake(track.id, sel.id, { preset: p, fx: presetFx(p) })}
            onPatch={(patch) => updateTake(track.id, sel.id, patch)}
            onDelete={() => deleteTake(sel)}
          />
        ) : takes.length ? (
          <Text style={[type.caption, { textAlign: 'center' }]}>
            Нажми на дубль, чтобы обрезать его, сдвинуть или добавить эффекты.
          </Text>
        ) : null}
      </ScrollView>

      {/* The same white panel as the dock on the home screen. */}
      <DockPanel>
        <View style={[dockCard, styles.settings]}>
          <View style={styles.row}>
            <Text style={styles.setLabel}>Громкость бита</Text>
            <Fader
              accessibilityLabel="Громкость бита в студии"
              value={track.studioBeat ?? 1}
              color={dock.ink}
              onLive={setBeatGain}
              onChange={(v) => updateTrack(track.id, { studioBeat: v })}
              showLevel
              onLight
            />
          </View>
          {live && !recording ? (
            <View style={[styles.row, styles.setLine]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.setLabel}>Записываю без наушников</Text>
                <Text style={styles.setSub}>{echoCancel ? 'Бит из динамика глушится, голос проще' : 'Выключено: голос пишется чисто'}</Text>
              </View>
              <Toggle onLight value={echoCancel} onValueChange={setEchoCancel} accessibilityLabel="Глушить бит из динамика при записи" />
            </View>
          ) : null}
        </View>
        <View style={styles.transportRow}>
          <View style={styles.side}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="В начало"
              disabled={!!recording}
              onPress={() => seek(0)}
              style={({ pressed }) => [styles.tBtn, !!recording && { opacity: 0.4 }, pressed && { opacity: 0.7 }]}
            >
              <SkipBack size={18} color={dock.ink} fill={dock.ink} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={playing ? 'Пауза' : 'Играть'}
              onPress={togglePlay}
              style={({ pressed }) => [styles.tBtn, pressed && { opacity: 0.7 }]}
            >
              {playing ? (
                <Pause size={18} color={dock.ink} fill={dock.ink} />
              ) : (
                <Play size={18} color={dock.ink} fill={dock.ink} style={{ marginLeft: 2 }} />
              )}
            </Pressable>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={recording ? 'Остановить запись' : 'Записать голос'}
            onPress={recording ? stopRecording : startRecording}
            style={({ pressed }) => [styles.recRing, pressed && { opacity: 0.8 }]}
          >
            <View style={recording ? styles.recStop : styles.recDot} />
          </Pressable>
          <View style={[styles.side, { justifyContent: 'flex-end' }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Свести голос с битом в один файл"
              disabled={!canMix}
              onPress={mixDown}
              style={({ pressed }) => [styles.mix, !canMix && styles.mixOff, pressed && { opacity: 0.8 }]}
            >
              <Text style={[styles.mixText, !canMix && { color: dock.textSecondary }]}>{mixing ? 'Свожу…' : 'Свести'}</Text>
            </Pressable>
          </View>
        </View>
      </DockPanel>
    </SafeAreaView>
    </Animated.View>
  );
}

/** The big time of the playhead; red while recording. */
function Clock({ length, recording }: { length: number; recording: boolean }) {
  const position = usePlayer((p) => p.position);
  return (
    <View style={{ alignItems: 'flex-end' }}>
      <Text style={[styles.clock, recording && { color: REC }]}>{formatTime(position)}</Text>
      <Text style={type.caption}>{recording ? 'идёт запись' : `из ${formatTime(length)}`}</Text>
    </View>
  );
}

/** Beat lane on top (tap to move the playhead), one lane per take below, and the playhead. */
const Timeline = memo(function Timeline({
  track,
  takes,
  length,
  selected,
  onSelect,
  recording,
  recSeconds,
}: {
  track: Track;
  takes: StudioTake[];
  length: number;
  selected: string | null;
  onSelect: (id: string) => void;
  recording: { at: number } | null;
  recSeconds: number;
}) {
  const [w, setW] = useState(0);
  const span = Math.max(1, length);
  const x = (sec: number) => (Math.max(0, Math.min(span, sec)) / span) * w;
  const beatBars = useMemo(() => {
    let h = 0;
    for (let i = 0; i < track.id.length; i++) h = (h * 31 + track.id.charCodeAt(i)) | 0;
    return Array.from({ length: 64 }, (_, i) => 0.3 + 0.7 * Math.abs(Math.sin(h + i * 1.7) * Math.cos(i * 0.37)));
  }, [track.id]);

  return (
    <Glass style={styles.timeline}>
      <View onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        <Pressable
          accessibilityRole="adjustable"
          accessibilityLabel="Бит. Нажми, чтобы перейти к месту"
          onPress={(e) => w && seek((e.nativeEvent.locationX / w) * span)}
          style={styles.beatLane}
        >
          {beatBars.map((b, i) => (
            <View key={i} style={[styles.beatBar, { height: `${Math.round(b * 100)}%` }]} />
          ))}
        </Pressable>
        {takes.map((k) => {
          const on = k.id === selected;
          const left = x(takeStart(k));
          const full = x(takeStart(k) + k.duration) - left;
          const keepL = (k.trimStart / Math.max(0.01, k.duration)) * full;
          const keepR = (k.trimEnd / Math.max(0.01, k.duration)) * full;
          const n = Math.max(1, Math.min(k.levels.length, Math.floor(full / 3)));
          const step = k.levels.length / n;
          return (
            <Pressable
              key={k.id}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${k.name}, ${formatTime(takeStart(k))}`}
              onPress={() => onSelect(k.id)}
              style={styles.lane}
            >
              <View
                style={[
                  styles.clip,
                  { left, width: Math.max(4, full), opacity: k.on ? 1 : 0.35 },
                  on && { borderColor: studio.textStrong, borderWidth: 1.5 },
                ]}
              >
                <View style={[styles.cut, { left: 0, width: keepL }]} />
                <View style={[styles.cut, { left: keepR, right: 0 }]} />
                <View style={styles.clipBars}>
                  {Array.from({ length: n }, (_, i) => {
                    const lv = k.levels[Math.floor(i * step)] ?? 0;
                    return <View key={i} style={[styles.clipBar, { height: `${Math.round(10 + lv * 90)}%` }]} />;
                  })}
                </View>
              </View>
              <Text numberOfLines={1} style={[styles.laneName, left + full + 70 < w ? { left: left + full + 8 } : { left: 0, width: Math.max(0, left - 8), textAlign: 'right' }]}>
                {k.name}
                {hasFx(fxOf(k)) ? ' · FX' : ''}
              </Text>
            </Pressable>
          );
        })}
        {recording ? (
          <View style={styles.lane}>
            <View style={[styles.clip, styles.clipRec, { left: x(recording.at), width: Math.max(4, x(recording.at + recSeconds) - x(recording.at)) }]} />
            <Text style={[styles.laneName, { left: x(recording.at) + 4 }]}>● Запись</Text>
          </View>
        ) : null}
        <Playhead x={x} />
      </View>
    </Glass>
  );
});

function Playhead({ x }: { x: (s: number) => number }) {
  const position = usePlayer((p) => p.position);
  return <View pointerEvents="none" style={[styles.playhead, { left: x(position) }]} />;
}

function TakePanel({
  track,
  take,
  status,
  fine,
  setFine,
  onFx,
  onPreset,
  onPatch,
  onDelete,
}: {
  track: Track;
  take: StudioTake;
  status: string | null;
  fine: boolean;
  setFine: (v: boolean) => void;
  onFx: (patch: Partial<VocalFx>) => void;
  onPreset: (p: VocalPresetId) => void;
  onPatch: (patch: Partial<StudioTake>) => void;
  onDelete: () => void;
}) {
  const fx = fxOf(take);
  const d = Math.max(0.01, take.duration);
  return (
    <Glass style={styles.panel}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
        <Text style={[type.title, { fontSize: 20, lineHeight: 24, flex: 1 }]}>{take.name}</Text>
        <PillButton
          small
          variant={take.on ? 'primary' : 'outline'}
          label={take.on ? 'Звучит' : 'Выключен'}
          accessibilityLabel={take.on ? 'Выключить дубль' : 'Включить дубль'}
          onPress={() => onPatch({ on: !take.on })}
        />
        <IconButton label="Удалить дубль" onPress={onDelete}>
          <Trash2 size={16} color={studio.textPrimary} />
        </IconButton>
      </View>
      {status ? <Text style={[type.caption, { fontSize: 12 }]}>{status}</Text> : null}

      <SectionLabel>Дубль</SectionLabel>
      <Row label="Громкость" value={`${Math.round(take.volume * 100)}%`}>
        <Fader
          accessibilityLabel="Громкость дубля"
          value={take.volume / 1.5}
          color={studio.textStrong}
          onLive={(v) => setTakeVolume(take.id, v * 1.5)}
          onChange={(v) => onPatch({ volume: Math.round(v * 150) / 100 })}
        />
      </Row>
      <Row label="Начало" value={`${take.trimStart.toFixed(1)} с`}>
        <Fader
          accessibilityLabel="Обрезать начало дубля"
          value={take.trimStart / d}
          color={studio.textPrimary}
          onChange={(v) => onPatch({ trimStart: Math.min(v * d, take.trimEnd - 0.2) })}
        />
      </Row>
      <Row label="Конец" value={`${take.trimEnd.toFixed(1)} с`}>
        <Fader
          accessibilityLabel="Обрезать конец дубля"
          value={take.trimEnd / d}
          color={studio.textPrimary}
          onChange={(v) => onPatch({ trimEnd: Math.max(v * d, take.trimStart + 0.2) })}
        />
      </Row>
      <Row label="Сдвиг" value={`${take.nudge > 0 ? '+' : ''}${Math.round(take.nudge * 1000)} мс`}>
        <Fader
          accessibilityLabel="Сдвинуть дубль относительно бита"
          value={take.nudge + 0.5}
          color={studio.textPrimary}
          onChange={(v) => onPatch({ nudge: Math.round((v - 0.5) * 100) / 100 })}
        />
      </Row>

      <SectionLabel>Эффекты</SectionLabel>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing[2] }}>
        {VOCAL_PRESETS.map((p) => (
          <PillButton
            key={p.id}
            small
            variant={take.preset === p.id ? 'solid' : 'outline'}
            label={p.label}
            onPress={() => onPreset(p.id)}
          />
        ))}
      </ScrollView>
      {take.preset === 'tune' || fx.tune > 0 ? (
        <Text style={[type.caption, { fontSize: 12 }]}>
          Автотюн подтягивает голос к нотам {tuneKey(track) ? `тональности ${tuneKey(track)}` : 'хроматической гаммы'}.
        </Text>
      ) : null}
      <Pressable accessibilityRole="button" onPress={() => setFine(!fine)} hitSlop={6}>
        <Text style={[type.bodyStrong, { fontSize: 13, color: studio.textSecondary }]}>
          {fine ? 'Скрыть настройки ▴' : 'Тонкая настройка ▾'}
        </Text>
      </Pressable>
      {fine ? (
        <>
          {PARAMS.map((p) => {
            const v = fx[p.key] as number;
            return (
              <Row key={p.key} label={p.label} value={fmtParam(p, v)}>
                <Fader
                  accessibilityLabel={p.label}
                  value={(v - p.min) / (p.max - p.min)}
                  color={studio.textStrong}
                  onChange={(x) => onFx({ [p.key]: Math.round((p.min + x * (p.max - p.min)) / p.step) * p.step })}
                />
              </Row>
            );
          })}
          <PillButton
            small
            variant={fx.radio ? 'solid' : 'outline'}
            label="Рация / телефон"
            onPress={() => onFx({ radio: !fx.radio })}
          />
        </>
      ) : null}
    </Glass>
  );
}

function Row({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <View style={styles.row}>
      <Text numberOfLines={1} style={[type.bodyStrong, styles.rowLabel]}>
        {label}
      </Text>
      {children}
      <Text style={[type.mono, styles.rowValue]}>{value}</Text>
    </View>
  );
}

function askFormat(): Promise<'mp3' | 'wav' | null> {
  return new Promise((resolve) => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: 'Свести в файл', options: ['MP3 (меньше весит)', 'WAV (без сжатия) · Pro', 'Отмена'], cancelButtonIndex: 2 },
        (i) => resolve(i === 0 ? 'mp3' : i === 1 ? 'wav' : null),
      );
    } else {
      Alert.alert('Свести в файл', 'В каком формате?', [
        { text: 'Отмена', style: 'cancel', onPress: () => resolve(null) },
        { text: 'WAV · Pro', onPress: () => resolve('wav') },
        { text: 'MP3', onPress: () => resolve('mp3') },
      ]);
    }
  });
}

function confirmVoiceOnly(): Promise<boolean> {
  return new Promise((resolve) =>
    Alert.alert('Трек не разделён', 'Сервер не знает этот бит, поэтому в файл попадёт только голос. Свести?', [
      { text: 'Отмена', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Только голос', onPress: () => resolve(true) },
    ]),
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing[4] },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: GUTTER, paddingBottom: spacing[2] },
  scroll: { flexGrow: 1, paddingHorizontal: GUTTER, paddingBottom: spacing[4], gap: spacing[3] },
  stage: { marginHorizontal: -GUTTER },
  clock: { ...font.heavy, fontSize: 34, lineHeight: 38, letterSpacing: -0.5, color: studio.textStrong, fontVariant: ['tabular-nums'] },
  timeline: { borderRadius: 20, padding: 10 },
  beatLane: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 2 },
  beatBar: { flex: 1, borderRadius: 2, backgroundColor: `${stem.drums}99` },
  lane: { height: 38, marginTop: 6, justifyContent: 'center' },
  clip: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: `${studio.textPrimary}26`,
    borderWidth: 1,
    borderColor: `${studio.textPrimary}55`,
  },
  clipRec: { backgroundColor: `${REC}66`, borderColor: REC },
  cut: { position: 'absolute', top: 0, bottom: 0, backgroundColor: '#000000AA', zIndex: 1 },
  clipBars: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 1, paddingHorizontal: 2 },
  clipBar: { flex: 1, borderRadius: 1, backgroundColor: studio.textStrong },
  laneName: { ...font.medium, position: 'absolute', top: 11, fontSize: 12, color: studio.textSecondary },
  playhead: { position: 'absolute', top: 0, bottom: 0, width: 2, marginLeft: -1, backgroundColor: studio.textStrong },
  hint: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing[2], paddingVertical: spacing[1] },
  warn: {
    padding: 12,
    gap: 8,
    borderRadius: 16,
    backgroundColor: studio.panelRaised,
  },
  panel: { borderRadius: 20, padding: 14, gap: spacing[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 40 },
  rowLabel: { width: 112, fontSize: 13 },
  rowValue: { width: 58, textAlign: 'right', fontSize: 11 },
  settings: { paddingHorizontal: 14, paddingVertical: 6 },
  setLabel: { ...font.semibold, fontSize: 14, color: dock.textPrimary },
  setSub: { ...font.regular, fontSize: 12, color: dock.textSecondary, marginTop: 1 },
  setLine: { height: 50, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: dock.hairline },
  transportRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  side: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  tBtn: { ...dockCard, width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  recRing: { width: 72, height: 72, borderRadius: 36, borderWidth: 3, borderColor: dock.ink, alignItems: 'center', justifyContent: 'center' },
  recDot: { width: 58, height: 58, borderRadius: 29, backgroundColor: REC },
  recStop: { width: 28, height: 28, borderRadius: 7, backgroundColor: REC },
  mix: { height: 48, paddingHorizontal: 20, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: dock.ink },
  mixOff: { backgroundColor: dock.highlight },
  mixText: { ...font.semibold, fontSize: 15, color: dock.card },
});
