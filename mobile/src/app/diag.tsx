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
import { effectiveMix, useStore } from '@/lib/store';
import { lastRecording } from '@/lib/voiceRecorder';
import { VoiceSession } from '../../modules/voice-session';
import { GUTTER, spacing, stem, STEM_LABEL, studio, type } from '@/theme';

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
  let verdict = 'Всё в порядке: дорожки загружены, ползунки должны менять звук.';
  if (server === 'no') verdict =
      where === 'cloud'
        ? 'Телефон не видит облачный сервер. Проверь интернет и попробуй ещё раз через минуту.'
        : 'Телефон не видит сервер на ПК. Запусти start-server.bat, проверь Wi-Fi и запусти Expo без --tunnel.';
  else if (!track) verdict = 'Открой трек и зайди сюда с его экрана.';
  else if (track.demo) verdict = 'Трек открыт без разделения (демо): играет оригинал. Нажми «Разделить заново» на экране трека.';
  else if (track.status !== 'done') verdict = 'Трек ещё обрабатывается или обработка не удалась.';
  else if (job === 'gone') verdict = 'Сервер не знает этот трек. Нажми «Разделить заново» на экране трека.';
  else if (!loaded) verdict = 'Трек не загружен в плеер. Открой его экран и нажми «Играть».';
  else if (report.original) verdict = 'Играет оригинал, а не дорожки. Закрой трек и открой его снова.';
  else if (!allLoaded) verdict = 'Дорожки ещё не загрузились с сервера. Если так больше 10 секунд, пришли скрин этого экрана.';

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <View style={styles.head}>
        <Text style={type.title}>Проверка</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Закрыть" onPress={() => router.back()} hitSlop={12}>
          <X size={24} color={studio.textPrimary} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <Glass strong style={styles.card}>
          <Text style={[type.bodyStrong, { fontSize: 15 }]}>{verdict}</Text>
        </Glass>

        <SectionLabel>Сервер</SectionLabel>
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
                    {k === 'cloud' ? 'Облако' : 'Мой ПК'}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <Row k="Где" v={where === 'cloud' ? 'облако' : 'компьютер (start-server.bat)'} />
          <Row k="Адрес" v={apiUrl()} />
          <Row k="Отвечает" v={yesNo(server)} bad={server === 'no'} />
          {why ? <Row k="Причина" v={why} bad /> : null}
        </Glass>

        <SectionLabel>Трек</SectionLabel>
        <Glass style={styles.card}>
          <Row k="Название" v={track?.title ?? 'нет'} />
          <Row k="Режим" v={!track ? '—' : track.demo ? 'демо, без разделения' : 'разделён на сервере'} bad={!!track?.demo} />
          <Row k="Состояние" v={track ? `${track.status}${track.error ? ` · ${track.error}` : ''}` : '—'} bad={track?.status === 'failed'} />
          <Row k="Номер на сервере" v={jobId ? jobId.slice(0, 12) : 'нет'} />
          <Row
            k="Сервер знает трек"
            v={job === 'wait' ? 'проверяю…' : job === 'ok' ? 'да' : job === 'gone' ? 'нет' : job === 'offline' ? 'сервер молчит' : '—'}
            bad={job === 'gone' || job === 'offline'}
          />
        </Glass>

        <SectionLabel>Плеер</SectionLabel>
        <Glass style={styles.card}>
          <Row k="Загружен этот трек" v={loaded ? 'да' : 'нет'} bad={!loaded} />
          <Row k="Играет" v={player.playing ? 'да' : 'нет'} />
          <Row k="Источник звука" v={report.original ? 'оригинал' : report.stems.length ? '4 дорожки' : 'нет'} bad={report.original} />
          {report.color ? <Row k="Эффекты с сервера" v={report.color} /> : null}
          {report.stems.map((s) => (
            <Row
              key={s.id}
              dot={stem[s.id]}
              k={STEM_LABEL[s.id]}
              v={`${s.loaded ? 'загружена' : 'не загружена'} · ${Math.round(s.duration)} с · звук ${Math.round(s.volume * 100)}% (нужно ${Math.round((mix?.[s.id] ?? 0) * 100)}%)`}
              bad={!s.loaded}
            />
          ))}
        </Glass>

        <SectionLabel>Запись голоса</SectionLabel>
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
                <Row k="Модуль записи" v={VoiceSession ? 'есть' : 'нет (Expo Go или Android)'} />
                {now ? <Row k="Сейчас звук идёт в" v={now.output || '—'} /> : null}
                {last ? (
                  <>
                    <Row k="Последний дубль: микрофон" v={r ? `${r.input || '—'}` : 'неизвестно'} bad={bt(r?.inputType)} />
                    {r ? <Row k="Бит играл в" v={r.output || '—'} /> : null}
                    {r ? <Row k="Частота" v={`${Math.round(r.sampleRate)} Гц`} bad={r.sampleRate > 0 && r.sampleRate < 44000} /> : null}
                    <Row k="Эхоподавление" v={last.echoCancel ? 'вкл' : 'выкл'} />
                    {r ? <Row k="Задержка вход / выход" v={`${Math.round(r.inputLatency * 1000)} / ${Math.round(r.outputLatency * 1000)} мс`} /> : null}
                  </>
                ) : (
                  <Row k="Последний дубль" v="ещё не записывали" />
                )}
              </>
            );
          })()}
        </Glass>

        <SectionLabel>Сбои</SectionLabel>
        <Glass style={styles.card}>
          {crashes.length ? (
            crashes.slice(0, 12).map((c, i) => (
              <Row
                key={`${c.at}-${i}`}
                k={`${new Date(c.at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${CRASH_KIND[c.kind]}`}
                v={`${c.message}\n${c.where}`}
                bad={c.kind !== 'memory'}
              />
            ))
          ) : (
            <Row k="Записей нет" v="Если приложение закроется само или покажет ошибку, здесь появится, где и почему." />
          )}
          {crashes.length ? (
            <Pressable accessibilityRole="button" onPress={clearCrashLog} hitSlop={8} style={{ alignSelf: 'flex-end', paddingTop: 6 }}>
              <Text style={[type.caption, { fontSize: 12, textDecorationLine: 'underline' }]}>Очистить</Text>
            </Pressable>
          ) : null}
        </Glass>
      </ScrollView>
    </SafeAreaView>
  );
}

const CRASH_KIND = { error: 'ошибка', fatal: 'ошибка (поймана)', screen: 'экран', closed: 'вылет', memory: 'память' } as const;

const yesNo = (c: Check) => (c === 'wait' ? 'проверяю…' : c === 'yes' ? 'да' : 'нет');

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

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: GUTTER, paddingVertical: spacing[3] },
  body: { paddingHorizontal: GUTTER, paddingBottom: spacing[6], gap: spacing[2] },
  card: { borderRadius: 18, padding: 14, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing[2] },
  switch: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  option: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: studio.textPrimary },
  optionOn: { backgroundColor: studio.textPrimary },
});
