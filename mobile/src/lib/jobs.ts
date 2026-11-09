// Starts processing for a picked file and keeps the track's progress in the store up to date.
// Without a reachable server it runs a local demo (fake progress, the original plays) so the UI still works.
import { STEM_ORDER, type StemId } from '@/theme';
import { createJob, getJob, serverAvailable, type UploadFile } from './api';
import { keepSource } from './files';
import type { PresetId } from './presets';
import { useStore } from './store';

const POLL_MS = 1500;
const timers = new Map<string, ReturnType<typeof setInterval>>();

const titleFromFile = (name: string) => name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || 'Новый трек';

export async function startProcessing(file: UploadFile, preset: PresetId | null): Promise<string> {
  const { addTrack, updateTrack } = useStore.getState();
  const sourceFile = keepSource(file.uri, file.name);
  const demo = !(await serverAvailable());
  const track = addTrack({ title: titleFromFile(file.name), sourceName: file.name, demo, preset, sourceFile });

  if (demo) {
    runDemo(track.id);
    return track.id;
  }

  try {
    const job = await createJob(file);
    updateTrack(track.id, { jobId: job.id, status: job.status, stage: job.stage });
    poll(track.id, job.id);
  } catch (e) {
    updateTrack(track.id, { status: 'failed', error: (e as Error).message, stage: 'Не удалось загрузить' });
  }
  return track.id;
}

/** Re-attach polling after an app restart for tracks still in progress. */
export function resumePending() {
  for (const t of useStore.getState().tracks) {
    if (t.status !== 'queued' && t.status !== 'running') continue;
    if (t.demo) runDemo(t.id);
    else if (t.jobId) poll(t.id, t.jobId);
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
