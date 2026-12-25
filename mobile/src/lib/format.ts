import { lang, plural, tr } from '@/lib/i18n';

export function timeAgo(ts: number, now = Date.now()) {
  const min = Math.round((now - ts) / 60000);
  if (min < 1) return tr('только что');
  if (min < 60) return tr('{min} мин назад', { min });
  const h = Math.round(min / 60);
  if (h < 24) return tr('{h} ч назад', { h });
  const d = Math.round(h / 24);
  if (d === 1) return tr('вчера');
  return tr('{d} {1} назад', { d, 1: plural(d, 'день', 'дня', 'дней') });
}

export { plural };

/** «A minor» → «Am», «F# major» → «F#» for compact rows. */
export function shortKey(key: string | null) {
  if (!key) return '—';
  const [note, mode] = key.split(' ');
  return mode?.startsWith('min') ? `${note}m` : note;
}

const DOT_LANGS = ['en', 'zh', 'ja', 'ko', 'hi'];

/** Counters like the big streaming apps: «950», «10,6 тыс.», «1,1 млн». */
export function compact(n: number) {
  const f = (v: number) => (v >= 100 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, '').replace('.', DOT_LANGS.includes(lang()) ? '.' : ','));
  if (n < 1000) return String(n);
  if (n < 1_000_000) return tr('{0} тыс.', { 0: f(n / 1000) });
  return tr('{0} млн', { 0: f(n / 1_000_000) });
}
