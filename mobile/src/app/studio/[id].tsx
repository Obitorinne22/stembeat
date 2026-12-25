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
import { Headphones, Mic, Pause, Play, SkipBack, Square, Trash2 } from 'lucide-react-native';
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActionSheetIOS, Alert, Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Fader } from '@/components/Fader';
import { Glass } from '@/components/Glass';
import { Grabber } from '@/components/Grabber';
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
import { dock, GUTTER, spacing, stem, studio, type } from '@/theme';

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
  const [nativeRec, setNativeRec] = useState({ level: 0, seconds: 0 });
  const recLevel = nativeAudio() ? nativeRec.level : Math.max(0, Math.min(1, ((rec.metering ?? -60) + 60) / 60));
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
    if (!recording || !voice.current) return;
    const started = Date.now();
    const timer = setInterval(() => {
      const v = voice.current;
      if (!v) return;
      const level = v.takeLevel();
      levels.current.push(level);
      setNativeRec({ level, seconds: (Date.now() - started) / 1000 });
    }, 100);
    return () => clearInterval(timer);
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
    <SafeAreaView edges={['bottom', 'left', 'right']} style={{ flex: 1 }}>
      {/* Grabber instead of a chevron: pull the header down (or tap the bar) to close. */}
      <View {...drag.handlers} style={{ paddingTop: topInset }}>
      <Grabber label="Закрыть студию" onClose={() => router.back()} />
      <View style={styles.top}>
        <View style={{ flex: 1 }}>
          <Text style={[type.title, { fontSize: 22, lineHeight: 26 }]}>Студия</Text>
          <Text numberOfLines={1} style={[type.caption, { fontSize: 12 }]}>
            {track.title}
          </Text>
        </View>
        <PillButton
          small
          variant="outline"
          label={mixing ? 'Свожу…' : 'Свести'}
          accessibilityLabel="Свести голос с битом в один файл"
          disabled={mixing || !!recording || !takes.some((k) => k.on)}
          onPress={mixDown}
        />
      </View>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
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
            <Headphones size={18} color={studio.textPrimary} />
            <Text style={[type.caption, { flex: 1, fontSize: 12, color: studio.textPrimary }]}>
              Надень наушники, поставь курсор на нужное место и нажми запись: бит заиграет, голос запишется поверх.
              Каждая запись станет отдельным дублем.
            </Text>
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

        {live && !recording ? (
          <Pressable
            accessibilityRole="switch"
            accessibilityState={{ checked: echoCancel }}
            accessibilityLabel="Глушить бит из динамика при записи"
            onPress={() => setEchoCancel(!echoCancel)}
            style={styles.echoRow}
          >
            <View style={{ flex: 1 }}>
              <Text style={[type.bodyStrong, { fontSize: 13 }]}>Глушить бит из динамика</Text>
              <Text style={[type.caption, { fontSize: 11 }]}>
                {echoCancel
                  ? 'Без наушников бит не попадёт в запись, но голос станет как в телефонном звонке.'
                  : 'Выключено: голос пишется чисто, как на диктофон. В наушниках это лучший вариант.'}
              </Text>
            </View>
            <View style={[styles.switch, echoCancel && styles.switchOn]}>
              <View style={[styles.knob, echoCancel && styles.knobOn]} />
            </View>
          </Pressable>
        ) : null}

        <View style={styles.row}>
          <Text style={[type.bodyStrong, styles.rowLabel]}>Бит</Text>
          <Fader
            accessibilityLabel="Громкость бита в студии"
            value={track.studioBeat ?? 1}
            color={stem.drums}
            onLive={setBeatGain}
            onChange={(v) => updateTrack(track.id, { studioBeat: v })}
            showLevel
          />
        </View>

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
          <Text style={[type.caption, { textAlign: 'center', marginTop: spacing[4] }]}>
            Нажми на дубль, чтобы обрезать его, сдвинуть или наложить эффекты.
          </Text>
        ) : null}
      </ScrollView>

      {/* White island, like the dock and the track screen's tools (2026-12-24/25 design). */}
      <View style={styles.transport}>
        <View style={styles.transportRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="В начало"
            disabled={!!recording}
            onPress={() => seek(0)}
            style={({ pressed }) => [styles.tBtn, !!recording && { opacity: 0.4 }, pressed && { opacity: 0.7 }]}
          >
            <SkipBack size={16} color={dock.ink} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={playing ? 'Пауза' : 'Играть'}
            onPress={togglePlay}
            style={({ pressed }) => [styles.tBtn, styles.tBtnFilled, pressed && { opacity: 0.8 }]}
          >
            {playing ? (
              <Pause size={16} color={dock.card} fill={dock.card} />
            ) : (
              <Play size={16} color={dock.card} fill={dock.card} style={{ marginLeft: 2 }} />
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={recording ? 'Остановить запись' : 'Записать голос'}
            onPress={recording ? stopRecording : startRecording}
            style={({ pressed }) => [styles.recBtn, recording && styles.recBtnOn, pressed && { opacity: 0.8 }]}
          >
            {recording ? <Square size={20} color="#fff" fill="#fff" /> : <Mic size={24} color="#fff" />}
          </Pressable>
          <View style={{ flex: 1, alignItems: 'flex-end', gap: 4 }}>
            <Clock length={length} onLight />
            {recording ? (
              <View style={styles.meter}>
                <View
                  style={[
                    styles.meterFill,
                    { width: `${Math.round(recLevel * 100)}%` },
                  ]}
                />
              </View>
            ) : (
              <Text style={[type.caption, { fontSize: 11, color: dock.textSecondary }]}>{takes.length ? `дублей: ${takes.length}` : 'нет дублей'}</Text>
            )}
          </View>
        </View>
      </View>
    </SafeAreaView>
    </Animated.View>
  );
}

function Clock({ length, onLight }: { length: number; onLight?: boolean }) {
  const position = usePlayer((p) => p.position);
  return (
    <Text style={[type.num, onLight && { color: dock.textPrimary }]}>
      {formatTime(position)} <Text style={{ color: onLight ? dock.textSecondary : studio.textSecondary }}>/ {formatTime(length)}</Text>
    </Text>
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
              <Text numberOfLines={1} style={[styles.laneName, { left: Math.min(left + 4, Math.max(0, w - 60)) }]}>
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
          color={REC}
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
                  color={REC}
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
  scroll: { paddingHorizontal: GUTTER, paddingBottom: 140, gap: spacing[3] },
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
    backgroundColor: `${REC}33`,
    borderWidth: 1,
    borderColor: `${REC}AA`,
  },
  clipRec: { backgroundColor: `${REC}66`, borderColor: REC },
  cut: { position: 'absolute', top: 0, bottom: 0, backgroundColor: '#000000AA', zIndex: 1 },
  clipBars: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 1, paddingHorizontal: 2 },
  clipBar: { flex: 1, borderRadius: 1, backgroundColor: REC },
  laneName: { ...type.mono, position: 'absolute', top: 2, fontSize: 10, color: studio.textPrimary },
  playhead: { position: 'absolute', top: 0, bottom: 0, width: 2, marginLeft: -1, backgroundColor: studio.textStrong },
  echoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingVertical: spacing[1] },
  switch: { width: 42, height: 24, borderRadius: 12, padding: 2, backgroundColor: 'rgba(255,255,255,0.18)' },
  switchOn: { backgroundColor: REC },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff' },
  knobOn: { transform: [{ translateX: 18 }] },
  hint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: studio.outline,
  },
  warn: {
    padding: 10,
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: studio.red,
    backgroundColor: `${studio.red}1F`,
  },
  panel: { borderRadius: 20, padding: 14, gap: spacing[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 40 },
  rowLabel: { width: 112, fontSize: 13 },
  rowValue: { width: 58, textAlign: 'right', fontSize: 11 },
  transport: {
    position: 'absolute',
    left: spacing[4],
    right: spacing[4],
    bottom: spacing[6],
    borderRadius: 36,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: dock.island,
    shadowColor: dock.shadow,
    shadowOpacity: 0.3,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 4 },
    elevation: 10,
  },
  tBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: dock.hairline,
  },
  tBtnFilled: { backgroundColor: dock.ink, borderColor: dock.ink },
  transportRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  recBtn: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: REC,
    borderWidth: 3,
    borderColor: dock.card,
    shadowColor: REC,
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  recBtnOn: { backgroundColor: '#B51D22' },
  meter: { width: 90, height: 6, borderRadius: 3, backgroundColor: dock.highlight, overflow: 'hidden' },
  meterFill: { height: '100%', backgroundColor: REC },
});
