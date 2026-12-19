import { bookSlots, generateSongsPdf, songPages, type PdfSong } from './pdfDoc';
import type { SetSongDocument } from './setStore';
import { DEFAULT_PRINT_OPTIONS, type PrintOptions } from './pageLayout';
import type { MadePdf } from '../hooks/usePdfOutput';
import { bookContents, DEFAULT_BOOK_OPTIONS, inBookOrder, type BookOptions } from './bookOptions';

/** A set's name as a file name: without the characters Windows and macOS don't allow in one. */
const safeName = (title: string) => title.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim() || 'Untitled set';

/** A set's songs as one PDF, in order, each in its own font and spacing, and with its capo if it
 * has one, all on the sheet `printOptions` gives (each song fitting to the page, or not, as it's
 * set to). On half sheets as a booklet, the charts are numbered and behind a cover and contents,
 * like the lyric book, in the order `book` gives, with `qrUrl`'s QR code on the cover if given.
 * Named after the set. */
export async function makeSetPdf(
  name: string,
  setSongs: SetSongDocument[],
  printOptions: PrintOptions,
  book: BookOptions = DEFAULT_BOOK_OPTIONS,
  /** A booklet's cover QR code: the set's share link. */
  qrUrl?: string,
): Promise<MadePdf> {
  const title = name.trim() || 'Untitled set';
  const asBooklet = printOptions.paper === 'half' && printOptions.booklet;
  const songs = asBooklet ? inBookOrder(setSongs, book) : setSongs;
  const safe = safeName(title);
  const pdfSongs = (numbered: boolean): PdfSong[] =>
    songs.map((doc, i) => ({
      title: numbered ? `${i + 1}. ${doc.title.trim() || 'Untitled'}` : doc.title,
      key: doc.key,
      blocks: doc.blocks,
      arrangement: doc.arrangement,
      fontId: doc.chartFontId,
      lineSpacing: doc.lineSpacing,
      credits: doc.credits,
      capo: doc.capo,
      printOptions: { ...printOptions, twoUp: printOptions.twoUp && !printOptions.booklet, fitToPage: doc.printOptions.fitToPage },
    }));

  if (asBooklet) {
    // A folded booklet, like the lyric book: a cover and contents by song number, then the charts,
    // numbered as in the set, a song longer than a page starting on a left-hand page.
    const [{ bookletPdf }, { pdfLib, doc, pageCounts }] = await Promise.all([import('./lyricBook'), songPages(title, pdfSongs(true))]);
    const blob = await bookletPdf(pdfLib, title, `${title}: charts`, bookContents(songs.map((s) => s.title), book), doc, bookSlots(pageCounts, false), qrUrl, book.contentsOnBack);
    return { blob, filename: `${safe} - chart book.pdf` };
  }
  const blob = await generateSongsPdf(title, pdfSongs(false));
  return { blob, filename: `${safe}.pdf` };
}

/** How a set's lyric sheets print: the chord charts' layout with no chords. */
export interface LyricSheetOptions {
  /** Each section's name beside it; without, choruses are set in italics. */
  sectionNames: boolean;
  /** Printed on both sides: a blank where it takes for a song longer than a page to be open at once. */
  doubleSided: boolean;
  /** Half pages, two side by side on each letter sheet, to cut in half. */
  twoUp?: boolean;
}

const lyricSheetSongs = (songs: SetSongDocument[], options: LyricSheetOptions): PdfSong[] =>
  songs.map((doc) => ({
    title: doc.title,
    key: doc.key,
    blocks: doc.blocks,
    arrangement: doc.arrangement,
    fontId: doc.chartFontId,
    lineSpacing: doc.lineSpacing,
    credits: doc.credits,
    // As roomy as fits, up to the most a chart spaces its lines: the chart's own spacing was set
    // with chords in it.
    printOptions: options.twoUp
      ? { ...DEFAULT_PRINT_OPTIONS, paper: 'half', twoUp: true, booklet: false, fitToPage: true, doubleSided: false }
      : { ...DEFAULT_PRINT_OPTIONS, paper: 'letter', twoUp: false, fitToPage: true, doubleSided: options.doubleSided },
    lyricsOnly: { sectionNames: options.sectionNames },
  }));

/** A set's lyrics on full letter sheets (or half pages two to a sheet), a song to a page (or more), laid out like its chord
 * charts but with no chords and no key: to sing from, or hand out. Named after the set. */
export async function makeSetLyricSheets(name: string, songs: SetSongDocument[], options: LyricSheetOptions): Promise<MadePdf> {
  const title = name.trim() || 'Untitled set';
  const safe = safeName(title);
  const blob = await generateSongsPdf(`${title}: lyrics`, lyricSheetSongs(songs, options));
  return { blob, filename: `${safe} - lyrics.pdf` };
}

/** The same lyric sheets as a Word document, to edit before printing. */
export async function makeSetLyricSheetsWordDoc(name: string, songs: SetSongDocument[], options: LyricSheetOptions): Promise<MadePdf> {
  const title = name.trim() || 'Untitled set';
  const safe = safeName(title);
  const { generateSongsWordDoc } = await import('./wordDoc');
  const blob = await generateSongsWordDoc(
    lyricSheetSongs(songs, { ...options, twoUp: false }).map((song) => ({ ...song, fitToPage: true })),
  );
  return { blob, filename: `${safe} - lyrics.docx` };
}

/** A set's charts as one Word document, in order, each song on letter pages of its own in its key,
 * font and spacing, with its capo if it has one. Named after the set. */
export async function makeSetWordDoc(name: string, songs: SetSongDocument[]): Promise<MadePdf> {
  const title = name.trim() || 'Untitled set';
  const safe = safeName(title);
  const { generateSongsWordDoc } = await import('./wordDoc');
  const blob = await generateSongsWordDoc(
    songs.map((doc) => ({
      title: doc.title,
      key: doc.key,
      blocks: doc.blocks,
      arrangement: doc.arrangement,
      fontId: doc.chartFontId,
      lineSpacing: doc.lineSpacing,
      credits: doc.credits,
      capo: doc.capo,
      fitToPage: doc.printOptions.fitToPage,
    })),
  );
  return { blob, filename: `${safe}.docx` };
}
