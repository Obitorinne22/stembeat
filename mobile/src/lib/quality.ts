// How carefully the server splits a track (POST /jobs field `quality`, backend app/jobs.py).
// «Чисто» is the default: Demucs puts every voice into «Вокал», so a female sample in the beat
// vanished with the rapper (user report, 2026-11-28). The lead vocal step keeps only the lead voice
// in «Вокал» and moves backing vocals, ad-libs and vocal samples into «Остальное».

export type SplitQuality = 'fast' | 'clean' | 'best';

export const DEFAULT_QUALITY: SplitQuality = 'clean';

export const QUALITY_OPTIONS: { id: SplitQuality; label: string; time: string; hint: string }[] = [
  {
    id: 'fast',
    label: 'Быстро',
    time: '~2 мин',
    hint: 'Весь голос, включая бэки и вокальные семплы бита, уходит в «Вокал».',
  },
  {
    id: 'clean',
    label: 'Чисто',
    time: '~3 мин',
    hint: 'В «Вокале» только ведущий голос. Бэки, адлибы и вокальные семплы остаются в бите («Остальное»).',
  },
  {
    id: 'best',
    label: 'Максимум',
    time: '~9 мин',
    hint: 'Как «Чисто», но на точной модели из четырёх нейросетей: меньше призвуков между дорожками. Долго.',
  },
];
