// How a lyric line too long for the page is broken: shared by the lyric book and lyric sheets.

/** Words into lines no wider than `width`, each as full as it'll go. */
export function wrap(text: string, width: number, measure: (t: string) => number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next) > width) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

// How much a break after punctuation is worth, against lines of uneven length (see wrapLyric).
const PUNCTUATION_BREAK = 0.2;
// Punctuation left off the end of a line that was broken there: a pause the break already shows.
const TRAILING_PAUSE = /[,;:.\u2013\u2014-]+$/;

/** A line's first letter capitalized, after any opening quote or bracket. */
export function capitalizeFirst(text: string): string {
  return text.replace(/^([^\p{L}]*)(\p{L})/u, (_, before: string, letter: string) => before + letter.toUpperCase());
}

/**
 * A lyric line too long for `width` as the fewest lines it can be, each starting at the margin
 * with a capital letter. Where it breaks is chosen, not just the last word that fits: after a
 * comma or other punctuation if there's one near enough the middle, otherwise where the lines come
 * out most even. A comma (or similar pause) at a break is left off; a question or exclamation mark
 * stays.
 */
export function wrapLyric(text: string, width: number, measure: (t: string) => number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 2 || measure(words.join(' ')) <= width) return [words.join(' ')];
  const piece = (from: number, to: number) => words.slice(from, to).join(' ');
  const n = words.length;
  // The fewest lines it fits in, as filling each line would give.
  const count = wrap(text, width, measure).length;
  const target = measure(words.join(' ')) / count;
  // best[k][i]: the lowest cost of words 0..i in k lines, and where its last line starts.
  const best: { cost: number; from: number }[][] = Array.from({ length: count + 1 }, () => new Array(n + 1).fill(null).map(() => ({ cost: Infinity, from: -1 })));
  best[0][0] = { cost: 0, from: -1 };
  for (let k = 1; k <= count; k++) {
    for (let i = 1; i <= n; i++) {
      for (let j = k - 1; j < i; j++) {
        if (best[k - 1][j].cost === Infinity) continue;
        const w = measure(piece(j, i));
        // A single word wider than the page has to go on a line of its own.
        if (w > width && i - j > 1) continue;
        const uneven = ((w - target) / width) ** 2;
        const pause = i < n && /[,;:.!?\u2013\u2014-]$/.test(words[i - 1]) ? PUNCTUATION_BREAK : 0;
        const cost = best[k - 1][j].cost + uneven - pause;
        if (cost < best[k][i].cost) best[k][i] = { cost, from: j };
      }
    }
  }
  if (best[count][n].cost === Infinity) return wrap(text, width, measure);
  const starts: number[] = [];
  for (let k = count, i = n; k > 0; i = best[k][i].from, k--) starts.unshift(best[k][i].from);
  return starts.map((from, k) => {
    const line = piece(from, k + 1 < starts.length ? starts[k + 1] : n);
    if (k + 1 === starts.length) return k ? capitalizeFirst(line) : line;
    const trimmed = line.replace(TRAILING_PAUSE, '') || line;
    return k ? capitalizeFirst(trimmed) : trimmed;
  });
}
