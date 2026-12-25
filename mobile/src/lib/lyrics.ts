// «Текст песни» in Студия: the words of the verse, a line each. Typed or pasted by hand, or heard by
// the server from a take («Распознать текст»); recognised lines know where they are sung (`at`, seconds
// on the beat), so the screen lights the current line and scrolls with the song, like synced lyrics.

/** One line of the song. `at`: when it is sung, seconds on the beat; absent for typed lines. */
export type LyricLine = { text: string; at?: number };

/** What the server answers: lines with times from the start of the take's used part. */
export type HeardLine = { start: number; end: number; text: string };

export const lyricsText = (lines: LyricLine[] | undefined) => (lines ?? []).map((l) => l.text).join('\n');

/**
 * The edited text as lines, keeping the time of every line that is still there (same words, same
 * order), so fixing one word does not lose the sync of the rest.
 */
export function linesFromText(text: string, prev: LyricLine[] | undefined): LyricLine[] {
  const rows = text.replace(/\r/g, '').split('\n').map((s) => s.replace(/\s+$/, ''));
  while (rows.length && !rows[rows.length - 1].trim()) rows.pop();
  const old = prev ?? [];
  let from = 0;
  return rows.map((row) => {
    const key = norm(row);
    for (let j = from; j < old.length && key; j++) {
      if (norm(old[j].text) === key) {
        from = j + 1;
        return old[j].at != null ? { text: row, at: old[j].at } : { text: row };
      }
    }
    return { text: row };
  });
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Heard lines placed on the beat: `takeAt` = where the take's used part starts on the beat. */
export function placeHeard(heard: HeardLine[], takeAt: number): LyricLine[] {
  return heard.filter((h) => h.text.trim()).map((h) => ({ text: h.text.trim(), at: Math.max(0, takeAt + h.start) }));
}

/** Adds heard lines to the song; when every line has a time, they go in singing order. */
export function addLines(lines: LyricLine[] | undefined, more: LyricLine[]): LyricLine[] {
  const all = [...(lines ?? []).filter((l) => l.text.trim()), ...more];
  if (all.every((l) => l.at != null)) return all.sort((a, b) => a.at! - b.at!);
  return all;
}

export const isSynced = (lines: LyricLine[] | undefined) => !!lines?.some((l) => l.at != null);

/** The line being sung at `position`: the last timed line that has started; -1 before the first. */
export function currentLine(lines: LyricLine[], position: number): number {
  let cur = -1;
  for (let i = 0; i < lines.length; i++) {
    const at = lines[i].at;
    if (at == null) continue;
    if (at <= position + 0.15) cur = i;
    else break;
  }
  return cur;
}
