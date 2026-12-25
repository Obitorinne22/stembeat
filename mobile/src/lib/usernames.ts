// Free nicknames to offer when the wanted one is taken. Pure, so tests can run it without the app.

export const MAX_USERNAME = 24;

/** Nicknames that look like `base`, best first; the caller asks the server which of them are free. */
export function similarUsernames(base: string, random: () => number = Math.random): string[] {
  // «dj_max7» offers dj_max…, not dj_max71; a nickname of digits alone stays as it is.
  const stem = base.replace(/[0-9_.]+$/, '') || base;
  const fit = (tail: string, word = stem) => word.slice(0, MAX_USERNAME - tail.length) + tail;
  const number = (from: number, to: number) => String(from + Math.floor(random() * (to - from)));
  const all = [fit('_music'), fit('.beats'), fit('', `the${stem}`), fit(number(10, 99)), fit(number(100, 999)), fit(`_${number(1000, 9999)}`)];
  return [...new Set(all)].filter((x) => x !== base && x.length >= 3);
}
