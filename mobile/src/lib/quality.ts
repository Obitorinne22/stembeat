import { tr } from '@/lib/i18n';
// How carefully the server splits a track (POST /jobs field `quality`, backend app/jobs.py).
// «Максимум» is the default for everyone, Free included (decided 2026-12-18): «Быстро» and «Чисто»
// left audible buzz and ripple in drums and «Остальное» on bass-heavy tracks, and a Free split must not
// sound broken. Every voice (lead, doubles, ad-libs, backing) stays in «Вокал» in all three: moving
// backing voices into «Остальное» (2026-11-28) left singing in «Бит» (user reports 2026-11-28 and
// 2026-12-21), so the server does it only with STEMBEAT_BACKING_TO_BEAT=1.

export type SplitQuality = 'fast' | 'clean' | 'best';

export const DEFAULT_QUALITY: SplitQuality = 'best';

export const QUALITY_OPTIONS: { id: SplitQuality; label: string; time: string; hint: string }[] = [
  {
    id: 'fast',
    get label() { return tr('Быстро'); },
    get time() { return tr('~2 мин'); },
    get hint() { return tr('Самое быстрое разделение. Больше призвуков между дорожками.'); },
  },
  {
    id: 'clean',
    get label() { return tr('Чисто'); },
    get time() { return tr('~3 мин'); },
    get hint() { return tr('Два прохода нейросети: меньше призвуков, чем «Быстро». Весь голос, с бэками и адлибами, в «Вокале».'); },
  },
  {
    id: 'best',
    get label() { return tr('Максимум'); },
    get time() { return tr('~3–4 мин'); },
    get hint() { return tr('Точная модель из четырёх нейросетей: меньше всего призвуков между дорожками. Дольше всего.'); },
  },
];
