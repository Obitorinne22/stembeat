// Starts processing for a picked file and keeps the track's progress in the store up to date.
// Without a reachable server the track fails with the reason and «Попробовать снова»: nothing is
// ever shown as «Готово» unless the server really split it.
import { ApiError, apiUrl, cancelJob, createJob, serverHint, getJob, serverProbe, type UploadFile } from './api';
import { note } from './crashlog';
import { keepSource, sourceUri } from './files';
import { NO_SERVER_ERROR, pollVerdict } from './pollPolicy';
import type { PresetId } from './presets';
import { requirePro } from './pro';
import { useStore } from './store';
import { tr, trServer } from '@/lib/i18n';

const POLL_MS = 1500;
const timers = new Map<string, ReturnType<typeof setInterval>>();
/** Uploads on their way, by track: «Отменить» or a delete meanwhile takes the entry out. */
const sending = new Map<string, symbol>();

/** The upload is over: true when the user still wants it. Otherwise the new job is dropped on the server. */
function stillWanted(trackId: string, mine: symbol, jobId?: string): boolean {
  if (sending.get(trackId) === mine) {
    sending.delete(trackId);
    return true;
  }
  if (jobId) void cancelJob(jobId).catch(() => {});
  return false;
}

export const titleFromFile = (name: string) => {
  const base = name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();
  // Camera names (IMG 1234, VID 2026…, RPReplay…) say nothing: call it what it is.
  if (/^(img|vid|mov|rpreplay|screen ?recording|trim)\b/i.test(base)) return tr('Звук из видео');
  return base || tr('Новый трек');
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
  updateTrack(track.id, { stage: tr('Отправляем трек на сервер'), ...(cover ? { cover } : {}) });
  const mine = Symbol(track.id);
  sending.set(track.id, mine);
  void (async () => {
    try {
      if (!serverOk) {
        const probe = await serverProbe();
        if (!sending.has(track.id)) return;
        if (!probe.ok) {
          sending.delete(track.id);
          updateTrack(track.id, { status: 'failed', stage: tr('Сервер недоступен'), error: tr(NO_SERVER_ERROR) });
          return;
        }
      }
      const job = await createJob(file, useStore.getState().splitQuality);
      if (!stillWanted(track.id, mine, job.id)) return;
      updateTrack(track.id, { jobId: job.id, status: job.status, stage: trServer(job.stage) });
      poll(track.id, job.id);
    } catch (e) {
      if (!stillWanted(track.id, mine)) return;
      updateTrack(track.id, { status: 'failed', error: (e as Error)?.message ?? String(e), stage: tr('Не удалось загрузить') });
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
  if (!uri) throw new Error(tr('Исходный файл не сохранился. Загрузи трек заново кнопкой «+».'));
  const probe = await serverProbe();
  if (!probe.ok) {
    throw new Error(
      tr('Телефон не достучался до сервера по адресу {0}: {reason}.\n\n{2} Быстрая проверка: открой в Safari на телефоне {3}/health.', { 0: apiUrl(), reason: probe.reason, 2: serverHint(), 3: apiUrl() }),
    );
  }
  let job;
  try {
    job = await createJob({ uri, name: t.sourceName }, useStore.getState().splitQuality);
  } catch (e) {
    if (openLimitScreen(e)) throw new Error((e as Error).message);
    throw new Error(tr('Сервер на связи, но файл не загрузился: {message}', { message: (e as Error).message }));
  }
  updateTrack(trackId, {
    demo: false,
    jobId: job.id,
    status: job.status,
    progress: 0,
    stage: trServer(job.stage),
    stemsReady: [],
    error: null,
  });
  poll(trackId, job.id);
}

/**
 * «Разделить на дорожки» in the player (2026-12-25): send a track that so far was only listened to.
 * It keeps `plain` until the server is done, so a failure leaves it playable as before with a calm
 * note (`splitError`) instead of a red error card. The caller has already checked the limit, the
 * session and the server.
 */
export function splitPlain(trackId: string): void {
  const { tracks, updateTrack } = useStore.getState();
  const t = tracks.find((x) => x.id === trackId);
  if (!t) return;
  const uri = sourceUri(t);
  if (!uri) {
    updateTrack(trackId, { splitError: tr('Файл трека не нашёлся в телефоне. Загрузи его заново.') });
    return;
  }
  note('разделение из плеера: отправка');
  updateTrack(trackId, {
    status: 'queued',
    progress: 0,
    stage: tr('Отправляем трек на сервер'),
    stemsReady: [],
    error: null,
    splitError: null,
  });
  const mine = Symbol(trackId);
  sending.set(trackId, mine);
  void (async () => {
    try {
      const job = await createJob({ uri, name: t.sourceName }, useStore.getState().splitQuality);
      if (!stillWanted(trackId, mine, job.id)) return note('разделение: отменено во время отправки');
      note(`разделение: файл принят, ${job.status}`);
      updateTrack(trackId, { jobId: job.id, status: job.status, stage: trServer(job.stage) });
      poll(trackId, job.id);
    } catch (e) {
      if (!stillWanted(trackId, mine)) return;
      note('разделение: отправка не удалась');
      if (openLimitScreen(e)) return failSplit(trackId, tr('Лимит на сегодня исчерпан.'));
      failSplit(trackId, tr('Не получилось отправить трек. Проверь интернет и попробуй ещё раз.'));
    }
  })();
}

/**
 * The split did not work out. A track that was playing as a plain file goes back to that, with a
 * short calm note; a track uploaded to be split (Студия, DJ) shows the failure as before.
 */
function failSplit(trackId: string, error: string, stage = tr('Не получилось')) {
  const { tracks, updateTrack } = useStore.getState();
  const t = tracks.find((x) => x.id === trackId);
  if (t?.plain) updateTrack(trackId, { status: 'done', progress: 1, stage: '', jobId: null, splitError: error });
  else updateTrack(trackId, { status: 'failed', stage, error });
}

const wasPlain = (id: string) => !!useStore.getState().tracks.find((t) => t.id === id)?.plain;

/** The server's Free daily limit (429 with «сегодня»): show «Лимит на сегодня исчерпан, Pro скоро». */
function openLimitScreen(e: unknown): boolean {
  if (!(e instanceof ApiError) || e.status !== 429 || !/сегодня/i.test(e.raw)) return false;
  requirePro('limit');
  return true;
}

/** Re-attach polling after an app restart for tracks still in progress. */
export function resumePending() {
  for (const t of useStore.getState().tracks) {
    if (t.status !== 'queued' && t.status !== 'running') continue;
    if (t.jobId && !t.demo) poll(t.id, t.jobId);
    // The app closed while the file was still going up: say so instead of «в очереди» forever.
    else failSplit(t.id, tr('Загрузка прервалась. Попробуй разделить ещё раз.'), tr('Не удалось загрузить'));
  }
}

export function stopTracking(trackId: string) {
  const timer = timers.get(trackId);
  if (timer) clearInterval(timer);
  timers.delete(trackId);
  sending.delete(trackId);
}

function poll(trackId: string, jobId: string) {
  stopTracking(trackId);
  let offlineSince: number | null = null;
  let lastStatus = '';
  const tick = async () => {
    if (timers.get(trackId) !== timer) return;
    try {
      const j = await getJob(jobId);
      // «Отменить» while this answer was on its way: it must not bring the split back.
      if (timers.get(trackId) !== timer) return;
      offlineSince = null;
      if (j.status !== lastStatus) {
        lastStatus = j.status;
        note(`разделение: ${j.status} ${Math.round((Number(j.progress) || 0) * 100)}%`);
      }
      useStore.getState().updateTrack(trackId, {
        status: j.status,
        // A status without a number (old server, odd reply) must not show «NaN%» anywhere.
        progress: Number.isFinite(j.progress) ? Math.max(0, Math.min(1, j.progress)) : (useStore.getState().tracks.find((t) => t.id === trackId)?.progress ?? 0),
        stage: trServer(j.stage),
        stemsReady: j.stems_ready,
        bpm: j.bpm,
        beatOffset: j.beat_offset ?? null,
        key: j.key,
        duration: j.duration,
        error: j.error ? trServer(j.error) : j.error,
        // Stems are there: the track is no longer a plain one.
        ...(j.status === 'done' ? { plain: undefined, splitError: null } : {}),
      });
      if (j.status === 'failed' && wasPlain(trackId)) failSplit(trackId, tr('Не получилось разделить этот трек. Попробуй ещё раз.'));
      if (j.status === 'done' || j.status === 'failed') stopTracking(trackId);
    } catch (e) {
      if (timers.get(trackId) !== timer) return;
      // A network blip keeps polling; a job the server lost (404) or a refused session stops it
      // with the reason, instead of «в очереди» forever.
      const now = Date.now();
      // Statuses 5xx are a server that answers but struggles: treated like a blip.
      const status = e instanceof ApiError && e.status < 500 ? e.status : null;
      if (status === null) offlineSince ??= now;
      const verdict = pollVerdict(status, offlineSince, now);
      if (verdict.stop) {
        stopTracking(trackId);
        failSplit(trackId, wasPlain(trackId) ? tr('Связь с сервером пропала. Попробуй разделить ещё раз.') : tr(verdict.error));
      }
    }
  };
  const timer = setInterval(tick, POLL_MS);
  timers.set(trackId, timer);
  void tick();
}
