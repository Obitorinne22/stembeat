import type { StemId } from '@/theme';

export type PresetId = 'original' | 'beat' | 'minus' | 'acapella';

export type Mix = Record<StemId, number>; // 0..1 per stem

export const PRESETS: { id: PresetId; label: string; hint: string; mix: Mix }[] = [
  { id: 'original', label: 'Оригинал', hint: 'Всё как в треке', mix: { vocals: 1, drums: 1, bass: 1, other: 1 } },
  { id: 'beat', label: 'Бит', hint: 'Убираем вокал', mix: { vocals: 0, drums: 1, bass: 1, other: 1 } },
  // «Минус» keeps a quiet guide vocal so it differs from «Бит».
  { id: 'minus', label: 'Минус', hint: 'Вокал тихо, для пения', mix: { vocals: 0.1, drums: 1, bass: 1, other: 1 } },
  { id: 'acapella', label: 'Акапелла', hint: 'Только голос', mix: { vocals: 1, drums: 0, bass: 0, other: 0 } },
];

/** Goals offered on the home screen before a track is uploaded. */
export const GOALS: { preset: PresetId | 'nodrums'; title: string; sub: string; mix: Mix }[] = [
  { preset: 'beat', title: 'Бит', sub: 'Убираем вокал', mix: PRESETS[1].mix },
  { preset: 'minus', title: 'Минус', sub: 'Вокал тихо, для пения', mix: PRESETS[2].mix },
  { preset: 'acapella', title: 'Акапелла', sub: 'Только голос', mix: PRESETS[3].mix },
  // Was «Без барабанов» (Hella Sound concept drops the drums preset): opens the track with the full
  // mix and no preset, so the user builds their own on the console.
  { preset: 'nodrums', title: 'Свой микс', sub: 'Сам решишь, что оставить', mix: { vocals: 1, drums: 1, bass: 1, other: 1 } },
];

export function presetById(id: PresetId) {
  return PRESETS.find((p) => p.id === id)!;
}

/** The preset that matches a mix exactly, if any (so moving a fader deselects the preset). */
export function matchPreset(mix: Mix): PresetId | null {
  const hit = PRESETS.find((p) =>
    (Object.keys(p.mix) as StemId[]).every((k) => Math.abs(p.mix[k] - mix[k]) < 0.005),
  );
  return hit?.id ?? null;
}
