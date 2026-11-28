// Starts processing for a picked file and keeps the track's progress in the store up to date.
// Without a reachable server it runs a local demo (fake progress, the original plays) so the UI still works.
import { STEM_ORDER, type StemId } from '@/theme';
import { apiUrl, createJob, serverHint, getJob, serverAvailable, serverProbe, type UploadFile } from './api';
import { keepSource, sourceUri } from './files';
import type { PresetId } from './presets';
import { isPro } from './pro';
import { useStore } from './store';

const POLL_MS = 1500;
const timers = new Map<string, ReturnType<typeof setInterval>>();

const titleFromFile = (name: string) => {
  const base = name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();
  // Camera names (IMG 1234, VID 2026…, RPReplay…) say nothing: call it what it is.
  if (/^(img|vid|mov|rpreplay|screen ?recording|trim)\b/i.test(base)) return 'Звук из видео';
  return base || 'Новый трек';
};

/**
 * `cover`: a stored cover file name (a frame of the video the track came from).
 *
 * The track appears (and its progress screen opens) at once; the server check and the upload run
 * behind it. Before, nothing was on screen for up to half a minute while a sleeping cloud server
 * woke up and the file went up, which looked like a frozen black app (user report, 2026-11-28).
 */
export async function startProcessing(
  file: UploadFile,
  preset: PresetId | null,
  cover?: string,
  { serverOk = false, demo = false }: { serverOk?: boolean; demo?: boolean } = {},
): Promise<string> {
  const { addTrack, updateTrack } = useStore.getState();
  const sourceFile = keepSource(file.uri, file.name);
  const track = addTrack({ title: titleFromFile(file.name), sourceName: file.name, demo: false, preset, sourceFile });
  updateTrack(track.id, { stage: 'Отправляем трек на сервер', ...(cover ? { cover } : {}) });
  void (async () => {
    try {
      if (demo || (!serverOk && !(await serverAvailable()))) {
        updateTrack(track.id, { demo: true });
        runDemo(track.id);
        return;
      }
      // «Максимум» is Pro: a Free account that had it picked earlier splits «Чисто».
      const q = useStore.getState().splitQuality;
      const job = await createJob(file, q === 'best' && !isPro() ? 'clean' : q);
      updateTrack(track.id, { jobId: job.id, status: job.status, stage: job.stage });
      poll(track.id, job.id);
    } catch (e) {
      updateTrack(track.id, { status: 'failed', error: (e as Error)?.message ?? String(e), stage: 'Не удалось загрузить' });
    }
  })();
  return track.id;
}

/**
 * Split a track that has no stems (opened as a demo while the server was away, or the server lost
 * it): upload the kept original again. Throws with a message for the user when it cannot.
 */
export async function resplit(trackId: string): Promise<void> {
  const { tracks, updateTrack } = useStore.getState();
  const t = tracks.find((x) => x.id === trackId);
  if (!t) return;
  const uri = sourceUri(t);
  if (!uri) throw new Error('Исходный файл не сохранился. Загрузи трек заново кнопкой «+».');
  const probe = await serverProbe();
  if (!probe.ok) {
    throw new Error(
      `Телефон не достучался до сервера по адресу ${apiUrl()}: ${probe.reason}.\n\n${serverHint()} Быстрая проверка: открой в Safari на телефоне ${apiUrl()}/health.`,
    );
  }
  let job;
  try {
    const q = useStore.getState().splitQuality;
    job = await createJob({ uri, name: t.sourceName }, q === 'best' && !isPro() ? 'clean' : q);
  } catch (e) {
    throw new Error(`Сервер на связи, но файл не загрузился: ${(e as Error).message}`);
  }
  updateTrack(trackId, {
    demo: false,
    jobId: job.id,
    status: job.status,
    progress: 0,
    stage: job.stage,
    stemsReady: [],
    error: null,
  });
  poll(trackId, job.id);
}

/** Re-attach polling after an app restart for tracks still in progress. */
export function resumePending() {
  for (const t of useStore.getState().tracks) {
    if (t.status !== 'queued' && t.status !== 'running') continue;
    if (t.demo) runDemo(t.id);
    else if (t.jobId) poll(t.id, t.jobId);
    // The app closed while the file was still going up: say so instead of «в очереди» forever.
    else
      useStore.getState().updateTrack(t.id, {
        status: 'failed',
        stage: 'Не удалось загрузить',
        error: 'Загрузка прервалась. Загрузи трек ещё раз',
      });
  }
}

export function stopTracking(trackId: string) {
  const timer = timers.get(trackId);
  if (timer) clearInterval(timer);
  timers.delete(trackId);
}

function poll(trackId: string, jobId: string) {
  stopTracking(trackId);
  const tick = async () => {
    try {
      const j = await getJob(jobId);
      useStore.getState().updateTrack(trackId, {
        status: j.status,
        progress: j.progress,
        stage: j.stage,
        stemsReady: j.stems_ready,
        bpm: j.bpm,
        beatOffset: j.beat_offset ?? null,
        key: j.key,
        duration: j.duration,
        error: j.error,
      });
      if (j.status === 'done' || j.status === 'failed') stopTracking(trackId);
    } catch {
      // Network blip: keep polling.
    }
  };
  tick();
  timers.set(trackId, setInterval(tick, POLL_MS));
}

const DEMO_STAGES: [number, string][] = [
  [0.05, 'Загружаем трек'],
  [0.2, 'Слушаем трек'],
  [0.45, 'Вытаскиваем вокал'],
  [0.65, 'Отделяем ударные'],
  [0.85, 'Отделяем бас'],
  [1, 'Считаем темп и тональность'],
];

function runDemo(trackId: string) {
  stopTracking(trackId);
  const timer = setInterval(() => {
    const { tracks, updateTrack } = useStore.getState();
    const t = tracks.find((x) => x.id === trackId);
    if (!t) return stopTracking(trackId);
    const progress = Math.min(1, t.progress + 0.02);
    const stage = DEMO_STAGES.find(([p]) => progress <= p)?.[1] ?? 'Готово';
    const ready: StemId[] = STEM_ORDER.filter((_, i) => progress >= 0.45 + i * 0.2 || progress >= 1);
    if (progress >= 1) {
      updateTrack(trackId, {
        progress: 1,
        status: 'done',
        stage: 'Готово',
        stemsReady: [...STEM_ORDER],
        bpm: 92,
        key: 'A minor',
        duration: 222,
      });
      stopTracking(trackId);
    } else {
      updateTrack(trackId, { progress, status: 'running', stage, stemsReady: ready });
    }
  }, 250);
  timers.set(trackId, timer);
}
