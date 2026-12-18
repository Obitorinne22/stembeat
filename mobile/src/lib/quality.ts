// How carefully the server splits a track (POST /jobs field `quality`, backend app/jobs.py).
// «Максимум» is the default for everyone, Free included (decided 2026-12-18): «Быстро» and «Чисто»
// left audible buzz and ripple in drums and «Остальное» on bass-heavy tracks, and a Free split must not
// sound broken. «Чисто» keeps only the lead voice in «Вокал» and moves backing vocals, ad-libs and
// vocal samples into «Остальное» (a female sample in the beat vanished with the rapper, user report
// 2026-11-28); «Максимум» does the same on the more accurate four-network model.

export type SplitQuality = 'fast' | 'clean' | 'best';

export const DEFAULT_QUALITY: SplitQuality = 'best';

export const QUALITY_OPTIONS: { id: SplitQuality; label: string; time: string; hint: string }[] = [
  {
    id: 'fast',
    label: 'Быстро',
    time: '~2 мин',
    hint: 'Весь голос, включая бэки и вокальные семплы бита, уходит в «Вокал». Больше призвуков между дорожками.',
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
    time: '~3–4 мин',
    hint: 'Как «Чисто», но на точной модели из четырёх нейросетей: меньше призвуков между дорожками. Дольше всего.',
  },
];
