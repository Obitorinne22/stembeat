// «Проверка»: what the app sees right now. The server address and whether it answers, whether the
// server has the open track, and what the four stem players are doing. Made so a screenshot of this
// screen is enough to tell why the faders do not change the sound (user reports, 2026-11-12).
import { router, useLocalSearchParams } from 'expo-router';
import { X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Glass } from '@/components/Glass';
import { SectionLabel } from '@/components/ui';
import { clearCrashLog, useCrashLog } from '@/lib/crashlog';
import { apiUrl, canChooseServer, chooseServer, jobState, serverKind, serverProbe, type ServerKind } from '@/lib/api';
import { playerReport, usePlayer } from '@/lib/player';
import { canSplitLocally, measurePhone, type Accel, type LocalModel, type PhoneSpeed } from '@/lib/localSplit';
import { effectiveMix, useStore, type Track } from '@/lib/store';
import { lastRecording } from '@/lib/voiceRecorder';
import { VoiceSession } from '../../modules/voice-session';
import { GUTTER, spacing, stem, STEM_LABEL, studio, type, themed } from '@/theme';
import { locale, tr } from '@/lib/i18n';

type Check = 'wait' | 'yes' | 'no';

export default function Diag() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const nowPlayingId = useStore((s) => s.nowPlayingId);
  const track = useStore((s) => s.tracks.find((t) => t.id === (id ?? nowPlayingId)));
  const player = usePlayer();
  const crashes = useCrashLog((c) => c.entries);
  const [server, setServer] = useState<Check>('wait');
  const [why, setWhy] = useState('');
  const [job, setJob] = useState<'wait' | 'ok' | 'gone' | 'offline' | 'none'>('wait');
  const [report, setReport] = useState(playerReport);
  const [where, setWhere] = useState<ServerKind>(serverKind);
  const jobId = track?.jobId ?? null;

  useEffect(() => {
    let alive = true;
    const run = async () => {
      const probe = await serverProbe();
      if (!alive) return;
      setServer(probe.ok ? 'yes' : 'no');
      setWhy(probe.ok ? '' : probe.reason);
      const state = jobId ? await jobState(jobId) : 'none';
      if (alive) setJob(state);
    };
    void run();
    const net = setInterval(run, 4000);
    const local = setInterval(() => setReport(playerReport()), 500);
    return () => {
      alive = false;
      clearInterval(net);
      clearInterval(local);
    };
  }, [jobId, where]);

  const pick = (next: ServerKind) => {
    if (next === where) return;
    setServer('wait');
    setWhy('');
    setJob('wait');
    void chooseServer(next).then(() => setWhere(next));
  };

  const loaded = track && player.trackId === track.id;
  const mix = track ? effectiveMix(track) : null;
  const allLoaded = report.stems.length === 4 && report.stems.every((s) => s.loaded);

  // One plain sentence: the first thing that is wrong, in the order it has to be fixed.
  let verdict = tr('Всё в порядке: дорожки загружены, ползунки должны менять звук.');
  if (server === 'no') verdict =
      where === 'cloud'
        ? tr('Телефон не видит облачный сервер. Проверь интернет и попробуй ещё раз через минуту.')
        : tr('Телефон не видит сервер на ПК. Запусти start-server.bat, проверь Wi-Fi и запусти Expo без --tunnel.');
  else if (!track) verdict = tr('Открой трек и зайди сюда с его экрана.');
  else if (track.demo) verdict = tr('Трек открыт без разделения (демо): играет оригинал. Нажми «Разделить заново» на экране трека.');
  else if (track.status !== 'done') verdict = tr('Трек ещё обрабатывается или обработка не удалась.');
  else if (job === 'gone') verdict = tr('Сервер не знает этот трек. Нажми «Разделить заново» на экране трека.');
  else if (!loaded) verdict = tr('Трек не загружен в плеер. Открой его экран и нажми «Играть».');
  else if (report.original) verdict = tr('Играет оригинал, а не дорожки. Закрой трек и открой его снова.');
  else if (!allLoaded) verdict = tr('Дорожки ещё не загрузились с сервера. Если так больше 10 секунд, пришли скрин этого экрана.');

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <View style={styles.head}>
        <Text style={type.title}>{tr('Проверка')}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Закрыть')} onPress={() => router.back()} hitSlop={12}>
          <X size={24} color={studio.textPrimary} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <Glass strong style={styles.card}>
          <Text style={[type.bodyStrong, { fontSize: 15 }]}>{verdict}</Text>
        </Glass>

        <SectionLabel>{tr('Сервер')}</SectionLabel>
        <Glass style={styles.card}>
          {canChooseServer ? (
            <View style={styles.switch}>
              {(['cloud', 'pc'] as const).map((k) => (
                <Pressable
                  key={k}
                  accessibilityRole="button"
                  accessibilityState={{ selected: where === k }}
                  onPress={() => pick(k)}
                  style={[styles.option, where === k && styles.optionOn]}
                >
                  <Text style={[type.bodyStrong, { fontSize: 13, color: where === k ? studio.backgroundBody : studio.textPrimary }]}>
                    {k === 'cloud' ? tr('Облако') : tr('Мой ПК')}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <Row k={tr('Где')} v={where === 'cloud' ? tr('облако') : tr('компьютер (start-server.bat)')} />
          <Row k={tr('Адрес')} v={apiUrl()} />
          <Row k={tr('Отвечает')} v={yesNo(server)} bad={server === 'no'} />
          {why ? <Row k={tr('Причина')} v={why} bad /> : null}
        </Glass>

        <SectionLabel>{tr('Трек')}</SectionLabel>
        <Glass style={styles.card}>
          <Row k={tr('Название')} v={track?.title ?? tr('нет')} />
          <Row k={tr('Режим')} v={!track ? '—' : track.demo ? tr('демо, без разделения') : track.localStems ? tr('разделён в телефоне') : tr('разделён на сервере')} bad={!!track?.demo} />
          <Row k={tr('Состояние')} v={track ? `${track.status}${track.error ? ` · ${track.error}` : ''}` : '—'} bad={track?.status === 'failed'} />
          <Row k={tr('Номер на сервере')} v={jobId ? jobId.slice(0, 12) : tr('нет')} />
          <Row
            k={tr('Сервер знает трек')}
            v={job === 'wait' ? tr('проверяю…') : job === 'ok' ? tr('да') : job === 'gone' ? tr('нет') : job === 'offline' ? tr('сервер молчит') : '—'}
            bad={job === 'gone' || job === 'offline'}
          />
        </Glass>

        <SectionLabel>{tr('Разделение в телефоне')}</SectionLabel>
        <PhoneSplit track={track ?? null} />

        <SectionLabel>{tr('Плеер')}</SectionLabel>
        <Glass style={styles.card}>
          <Row k={tr('Загружен этот трек')} v={loaded ? tr('да') : tr('нет')} bad={!loaded} />
          <Row k={tr('Играет')} v={player.playing ? tr('да') : tr('нет')} />
          <Row k={tr('Источник звука')} v={report.original ? tr('оригинал') : report.stems.length ? tr('4 дорожки') : tr('нет')} bad={report.original} />
          {report.color ? <Row k={tr('Эффекты с сервера')} v={report.color} /> : null}
          {report.stems.map((s) => (
            <Row
              key={s.id}
              dot={stem[s.id]}
              k={STEM_LABEL[s.id]}
              v={tr('{0} · {1} с · звук {2}% (нужно {3}%)', { 0: s.loaded ? tr('загружена') : tr('не загружена'), 1: Math.round(s.duration), 2: Math.round(s.volume * 100), 3: Math.round((mix?.[s.id] ?? 0) * 100) })}
              bad={!s.loaded}
            />
          ))}
        </Glass>

        <SectionLabel>{tr('Запись голоса')}</SectionLabel>
        <Glass style={styles.card}>
          {(() => {
            const now = (() => {
              try {
                return VoiceSession?.route() ?? null;
              } catch {
                return null;
              }
            })();
            const last = lastRecording;
            const r = last?.route;
            const bt = (t?: string) => !!t && /bluetooth/i.test(t);
            return (
              <>
                <Row k={tr('Модуль записи')} v={VoiceSession ? tr('есть') : tr('нет (Expo Go или Android)')} />
                {now ? <Row k={tr('Сейчас звук идёт в')} v={now.output || '—'} /> : null}
                {last ? (
                  <>
                    <Row k={tr('Последний дубль: микрофон')} v={r ? `${r.input || '—'}` : tr('неизвестно')} bad={bt(r?.inputType)} />
                    {r ? <Row k={tr('Бит играл в')} v={r.output || '—'} /> : null}
                    {r ? <Row k={tr('Частота')} v={tr('{0} Гц', { 0: Math.round(r.sampleRate) })} bad={r.sampleRate > 0 && r.sampleRate < 44000} /> : null}
                    <Row k={tr('Эхоподавление')} v={last.echoCancel ? tr('вкл') : tr('выкл')} />
                    {r ? <Row k={tr('Задержка вход / выход')} v={tr('{0} / {1} мс', { 0: Math.round(r.inputLatency * 1000), 1: Math.round(r.outputLatency * 1000) })} /> : null}
                  </>
                ) : (
                  <Row k={tr('Последний дубль')} v={tr('ещё не записывали')} />
                )}
              </>
            );
          })()}
        </Glass>

        <SectionLabel>{tr('Сбои')}</SectionLabel>
        <Glass style={styles.card}>
          {crashes.length ? (
            crashes.slice(0, 12).map((c, i) => (
              <Row
                key={`${c.at}-${i}`}
                k={`${new Date(c.at).toLocaleString(locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${CRASH_KIND[c.kind]}`}
                v={`${c.message}\n${c.where}`}
                bad={c.kind !== 'memory'}
              />
            ))
          ) : (
            <Row k={tr('Записей нет')} v={tr('Если приложение закроется само или покажет ошибку, здесь появится, где и почему.')} />
          )}
          {crashes.length ? (
            <Pressable accessibilityRole="button" onPress={clearCrashLog} hitSlop={8} style={{ alignSelf: 'flex-end', paddingTop: 6 }}>
              <Text style={[type.caption, { fontSize: 12, textDecorationLine: 'underline' }]}>{tr('Очистить')}</Text>
            </Pressable>
          ) : null}
        </Glass>
      </ScrollView>
    </SafeAreaView>
  );
}

/** Trial (2026-12-26): can this build split in the phone, how fast is this phone, how long did it take. */
function PhoneSplit({ track }: { track: Track | null }) {
  const [busy, setBusy] = useState(false);
  const [speeds, setSpeeds] = useState<(PhoneSpeed | { model: LocalModel; accel: Accel; error: string })[]>([]);
  const can = canSplitLocally('scnet');
  const label = (m: string, a: string) => `${m === 'scnet-large' ? tr('качество') : tr('быстро')}${a === 'npu' ? tr(' · ускоритель') : ''}`;
  const measure = async () => {
    setBusy(true);
    setSpeeds([]);
    const runs: [LocalModel, Accel][] = [['scnet', 'cpu'], ['scnet', 'npu'], ['scnet-large', 'cpu'], ['scnet-large', 'npu']];
    for (const [m, a] of runs) {
      if (!canSplitLocally(m)) continue;
      try {
        const r = await measurePhone(m, a);
        setSpeeds((x) => [...x, r]);
      } catch (e) {
        setSpeeds((x) => [...x, { model: m, accel: a, error: String((e as Error)?.message ?? e).slice(0, 80) }]);
      }
    }
    setBusy(false);
  };
  const done = track?.localStems;
  return (
    <Glass style={styles.card}>
      <Row k={tr('В этой сборке')} v={can ? tr('есть') : tr('нет (Expo Go или сборка без разделителя)')} bad={!can} />
      {done ? (
        <Row
          k={tr('Этот трек')}
          v={tr('{0}: {1} с на трек {2} с', { 0: label(done.model, done.accel), 1: Math.round(done.seconds), 2: Math.round(track?.duration ?? 0) })}
        />
      ) : null}
      {speeds.map((r) => (
        <Row
          key={`${r.model}-${r.accel}`}
          k={label(r.model, r.accel)}
          v={'error' in r ? r.error : tr('отрезок 11 с за {0} с · трек 3 мин ≈ {1} с', { 0: r.perSegment.toFixed(1), 1: Math.round(r.perTrack) })}
          bad={'error' in r}
        />
      ))}
      {can ? (
        <Pressable accessibilityRole="button" disabled={busy} onPress={measure} hitSlop={8} style={{ alignSelf: 'flex-end', paddingTop: 6 }}>
          <Text style={[type.caption, { fontSize: 12, textDecorationLine: 'underline' }]}>{busy ? tr('Меряю…') : tr('Проверить скорость')}</Text>
        </Pressable>
      ) : null}
    </Glass>
  );
}

const CRASH_KIND = { get error() { return tr('ошибка'); }, get fatal() { return tr('ошибка (поймана)'); }, get screen() { return tr('экран'); }, get closed() { return tr('вылет'); }, get memory() { return tr('память'); }, get freeze() { return tr('зависание'); } } as const;

const yesNo = (c: Check) => (c === 'wait' ? tr('проверяю…') : c === 'yes' ? tr('да') : tr('нет'));

function Row({ k, v, bad, dot }: { k: string; v: string; bad?: boolean; dot?: string }) {
  return (
    <View style={styles.row}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, width: 132 }}>
        {dot ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} /> : null}
        <Text style={[type.caption, { fontSize: 12 }]}>{k}</Text>
      </View>
      <Text selectable style={[type.body, { flex: 1, fontSize: 13, color: bad ? stem.drums : studio.textPrimary }]}>
        {v}
      </Text>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: GUTTER, paddingVertical: spacing[3] },
  body: { paddingHorizontal: GUTTER, paddingBottom: spacing[6], gap: spacing[2] },
  card: { borderRadius: 18, padding: 14, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing[2] },
  switch: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  option: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: studio.textPrimary },
  optionOn: { backgroundColor: studio.textPrimary },
}));
