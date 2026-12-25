// Starts processing for a picked file and keeps the track's progress in the store up to date.
// Without a reachable server the track fails with the reason and «Попробовать снова»: nothing is
// ever shown as «Готово» unless the server really split it.
import { ApiError, apiUrl, createJob, serverHint, getJob, serverProbe, type UploadFile } from './api';
import { keepSource, sourceUri } from './files';
import { NO_SERVER_ERROR, pollVerdict } from './pollPolicy';
import type { PresetId } from './presets';
import { requirePro } from './pro';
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
  { serverOk = false }: { serverOk?: boolean } = {},
): Promise<string> {
  const { addTrack, updateTrack } = useStore.getState();
  const sourceFile = keepSource(file.uri, file.name);
  const track = addTrack({ title: titleFromFile(file.name), sourceName: file.name, demo: false, preset, sourceFile });
  updateTrack(track.id, { stage: 'Отправляем трек на сервер', ...(cover ? { cover } : {}) });
  void (async () => {
    try {
      if (!serverOk) {
        const probe = await serverProbe();
        if (!probe.ok) {
          updateTrack(track.id, { status: 'failed', stage: 'Сервер недоступен', error: NO_SERVER_ERROR });
          return;
        }
      }
      const job = await createJob(file, useStore.getState().splitQuality);
      updateTrack(track.id, { jobId: job.id, status: job.status, stage: job.stage });
      poll(track.id, job.id);
    } catch (e) {
      updateTrack(track.id, { status: 'failed', error: (e as Error)?.message ?? String(e), stage: 'Не удалось загрузить' });
      openLimitScreen(e);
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
    job = await createJob({ uri, name: t.sourceName }, useStore.getState().splitQuality);
  } catch (e) {
    if (openLimitScreen(e)) throw new Error((e as Error).message);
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

/** The server's Free daily limit (429 with «сегодня»): show «Лимит на сегодня исчерпан, Pro скоро». */
function openLimitScreen(e: unknown): boolean {
  if (!(e instanceof ApiError) || e.status !== 429 || !/сегодня/i.test(e.message)) return false;
  requirePro('limit');
  return true;
}

/** Re-attach polling after an app restart for tracks still in progress. */
export function resumePending() {
  for (const t of useStore.getState().tracks) {
    if (t.status !== 'queued' && t.status !== 'running') continue;
    if (t.jobId && !t.demo) poll(t.id, t.jobId);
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
  let offlineSince: number | null = null;
  const tick = async () => {
    if (!timers.has(trackId)) return; // stopped while a request was in flight
    try {
      const j = await getJob(jobId);
      offlineSince = null;
      useStore.getState().updateTrack(trackId, {
        status: j.status,
        // A status without a number (old server, odd reply) must not show «NaN%» anywhere.
        progress: Number.isFinite(j.progress) ? Math.max(0, Math.min(1, j.progress)) : (useStore.getState().tracks.find((t) => t.id === trackId)?.progress ?? 0),
        stage: j.stage,
        stemsReady: j.stems_ready,
        bpm: j.bpm,
        beatOffset: j.beat_offset ?? null,
        key: j.key,
        duration: j.duration,
        error: j.error,
      });
      if (j.status === 'done' || j.status === 'failed') stopTracking(trackId);
    } catch (e) {
      // A network blip keeps polling; a job the server lost (404) or a refused session stops it
      // with the reason, instead of «в очереди» forever.
      const now = Date.now();
      // Statuses 5xx are a server that answers but struggles: treated like a blip.
      const status = e instanceof ApiError && e.status < 500 ? e.status : null;
      if (status === null) offlineSince ??= now;
      const verdict = pollVerdict(status, offlineSince, now);
      if (verdict.stop) {
        stopTracking(trackId);
        useStore.getState().updateTrack(trackId, { status: 'failed', stage: 'Не получилось', error: verdict.error });
      }
    }
  };
  timers.set(trackId, setInterval(tick, POLL_MS));
  void tick();
}
