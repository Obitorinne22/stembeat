export function timeAgo(ts: number, now = Date.now()) {
  const min = Math.round((now - ts) / 60000);
  if (min < 1) return 'только что';
  if (min < 60) return `${min} мин назад`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} ч назад`;
  const d = Math.round(h / 24);
  if (d === 1) return 'вчера';
  return `${d} ${plural(d, 'день', 'дня', 'дней')} назад`;
}

export function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/** «A minor» → «Am», «F# major» → «F#» for compact rows. */
export function shortKey(key: string | null) {
  if (!key) return '—';
  const [note, mode] = key.split(' ');
  return mode?.startsWith('min') ? `${note}m` : note;
}

/** Counters like the big streaming apps: «950», «10,6 тыс.», «1,1 млн». */
export function compact(n: number) {
  const f = (v: number) => (v >= 100 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, '').replace('.', ','));
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${f(n / 1000)} тыс.`;
  return `${f(n / 1_000_000)} млн`;
}
