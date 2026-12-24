/** How a set's lyrics print: a folded lyric book; its half pages one to each half sheet; or, not
 * as a book, the chord charts' layout with no chords on full letter sheets, single- or
 * double-sided. */
export type LyricsFormat = 'booklet' | 'half' | 'letter' | 'letter-double' | 'half-two-up';

const LYRICS_FORMATS: LyricsFormat[] = ['booklet', 'half', 'letter', 'letter-double', 'half-two-up'];

/** The order a set's songs print in, and the contents that go with them. */
export interface SongListOptions {
  /** The songs in the set's order, or A to Z by title. Numbered in that order either way. */
  order: 'set' | 'alphabetical';
  /** The contents (after a booklet's cover): A to Z by title, in the order printed, or none. */
  contents: 'alphabetical' | 'book' | 'none';
  /** A QR code for the set's share link low on the cover (or a loose contents page), to scan and
   * open the set on a phone. */
  qrCode: boolean;
  /** The contents at the back instead of the front (in a booklet, when they fit on one page). */
  contentsOnBack: boolean;
}

/** How a set's booklets (the lyric book and the chart booklet) are put together, and the paper
 * its lyrics print on. */
export interface BookOptions extends SongListOptions {
  /** How the lyrics print (see LyricsFormat). */
  lyricsFormat: LyricsFormat;
}

export const DEFAULT_BOOK_OPTIONS: BookOptions = { order: 'set', contents: 'alphabetical', qrCode: false, contentsOnBack: false, lyricsFormat: 'booklet' };

/** How a set's charts go together on loose sheets, full or half: kept apart from the booklets'
 * options, so contents chosen for a book don't turn up with the charts. */
export interface ChartSheetOptions extends SongListOptions {
  /** Each song's number before its title. Always so with contents, which list the numbers. */
  numbered: boolean;
}

export const DEFAULT_CHART_SHEET_OPTIONS: ChartSheetOptions = { order: 'set', contents: 'none', qrCode: false, contentsOnBack: false, numbered: false };

/** Whether the songs print with their numbers (see ChartSheetOptions.numbered). */
export const isNumbered = (options: ChartSheetOptions) => options.numbered || options.contents !== 'none';

/** A song in the contents, with its number. */
export interface ContentsEntry {
  title: string;
  number: number;
}

const byTitle = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', ignorePunctuation: true });
const titleOf = (title: string) => title.trim() || 'Untitled';

/** The songs in the book's order (see BookOptions.order). */
export function inBookOrder<T extends { title: string }>(songs: T[], options: SongListOptions): T[] {
  if (options.order === 'set') return songs;
  return songs
    .map((song, i) => ({ song, i }))
    .sort((a, b) => byTitle(titleOf(a.song.title), titleOf(b.song.title)) || a.i - b.i)
    .map(({ song }) => song);
}

/** The book's contents, for songs already in the book's order: each title with its number. */
export function bookContents(titles: string[], options: SongListOptions): ContentsEntry[] {
  if (options.contents === 'none') return [];
  const entries = titles.map((title, i) => ({ title: titleOf(title), number: i + 1 }));
  return options.contents === 'book' ? entries : entries.sort((a, b) => byTitle(a.title, b.title) || a.number - b.number);
}

/** Reads the saved options for charts on loose sheets, anything missing or unknown as the default. */
export function readChartSheetOptions(raw: unknown): ChartSheetOptions {
  const value = (raw ?? {}) as Partial<Record<keyof ChartSheetOptions, unknown>>;
  return {
    order: value.order === 'alphabetical' ? 'alphabetical' : 'set',
    contents: value.contents === 'alphabetical' || value.contents === 'book' ? value.contents : 'none',
    qrCode: value.qrCode === true,
    contentsOnBack: value.contentsOnBack === true,
    numbered: value.numbered === true,
  };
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
