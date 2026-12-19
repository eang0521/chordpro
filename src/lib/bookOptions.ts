/** How a set's lyrics print: a folded lyric book; its half pages one to each half sheet; or, not
 * as a book, the chord charts' layout with no chords on full letter sheets, single- or
 * double-sided. */
export type LyricsFormat = 'booklet' | 'half' | 'letter' | 'letter-double' | 'half-two-up';

const LYRICS_FORMATS: LyricsFormat[] = ['booklet', 'half', 'letter', 'letter-double', 'half-two-up'];

/** How a set's booklets (the lyric book and the chart booklet) are put together, and the paper
 * its lyrics print on. */
export interface BookOptions {
  /** The songs in the set's order, or A to Z by title. Numbered in that order either way. */
  order: 'set' | 'alphabetical';
  /** The contents after the cover: A to Z by title, in the book's own order, or none. */
  contents: 'alphabetical' | 'book' | 'none';
  /** A QR code for the set's share link low on the cover, to scan and open the set on a phone. */
  qrCode: boolean;
  /** The contents on the back page instead of after the cover, when they fit on one page. */
  contentsOnBack: boolean;
  /** How the lyrics print (see LyricsFormat). */
  lyricsFormat: LyricsFormat;
}

export const DEFAULT_BOOK_OPTIONS: BookOptions = { order: 'set', contents: 'alphabetical', qrCode: false, contentsOnBack: false, lyricsFormat: 'booklet' };

const byTitle = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', ignorePunctuation: true });
const titleOf = (title: string) => title.trim() || 'Untitled';

/** The songs in the book's order (see BookOptions.order). */
export function inBookOrder<T extends { title: string }>(songs: T[], options: BookOptions): T[] {
  if (options.order === 'set') return songs;
  return songs
    .map((song, i) => ({ song, i }))
    .sort((a, b) => byTitle(titleOf(a.song.title), titleOf(b.song.title)) || a.i - b.i)
    .map(({ song }) => song);
}

/** The book's contents, for songs already in the book's order: each title with its number. */
export function bookContents(titles: string[], options: BookOptions): { title: string; number: number }[] {
  if (options.contents === 'none') return [];
  const entries = titles.map((title, i) => ({ title: titleOf(title), number: i + 1 }));
  return options.contents === 'book' ? entries : entries.sort((a, b) => byTitle(a.title, b.title) || a.number - b.number);
}

/** Reads saved options, anything missing or unknown as the default. */
export function readBookOptions(raw: unknown): BookOptions {
  const value = (raw ?? {}) as Partial<Record<keyof BookOptions | 'lyricsHalfSheets', unknown>>;
  return {
    order: value.order === 'alphabetical' ? 'alphabetical' : 'set',
    contents: value.contents === 'book' || value.contents === 'none' ? value.contents : 'alphabetical',
    qrCode: value.qrCode === true,
    contentsOnBack: value.contentsOnBack === true,
    // Saved before there were full sheets: half sheets, or the booklet.
    lyricsFormat: LYRICS_FORMATS.includes(value.lyricsFormat as LyricsFormat)
      ? (value.lyricsFormat as LyricsFormat)
      : value.lyricsHalfSheets === true
        ? 'half'
        : 'booklet',
  };
}
