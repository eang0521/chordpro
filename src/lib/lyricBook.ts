import type { PDFFont, PDFPage } from 'pdf-lib';
import type { SetSongDocument } from './setStore';
import { creditLines } from './credits';
import { lyricSections } from './lyricsText';

/** What the lyric book takes from the set's lyrics options. */
export interface LyricBookOptions {
  /** Each section's name before it (or beside it, when a song is squeezed to fit). */
  sectionNames: boolean;
}
import { embedFonts, type PdfDocument, type PdfLib, type PdfStyle } from './pdfDoc';
import type { MadePdf } from '../hooks/usePdfOutput';
import { bookContents, DEFAULT_BOOK_OPTIONS, inBookOrder, type BookOptions } from './bookOptions';

// A book page is a half letter sheet (5.5 x 8.5in), in points; two sit side by side on a letter
// sheet turned landscape, which is folded in half.
const PAGE_W = 5.5 * 72;
const PAGE_H = 8.5 * 72;
const SHEET_W = 11 * 72;
const SHEET_H = 8.5 * 72;

const MARGIN_SIDE = 36;
const MARGIN_TOP = 40;
const MARGIN_BOTTOM = 40;
const CONTENT_W = PAGE_W - 2 * MARGIN_SIDE;
const CONTENT_H = PAGE_H - MARGIN_TOP - MARGIN_BOTTOM;

const TITLE_SIZE = 14;
const TITLE_LINE = 18;
const CREDIT_SIZE = 7.5;
const CREDIT_LINE = 9.5;
const NAME_SIZE = 8.5;
const NAME_LINE = 12;
const LYRIC_SIZE = 13;
const LYRIC_LINE = 16.5;
// Labels beside the lyrics (see Fit): the lyrics start this far in, the label in the space.
const LABEL_COLUMN = 24;
const SECTION_GAP = 12;
const SPLIT_GAP = 7;
const SONG_GAP = 20;
const AFTER_HEADER = 6;
// The contents (see makeLyricBook).
// The set's name on the cover.
const COVER_NAME_SIZE = 36;
const CONTENTS_HEADING = 18;
const CONTENTS_SIZE = 13;
const CONTENTS_ROW = 19;
// The share link's QR code at the foot of the cover (see bookFront), with a line above it.
const QR_SIZE = 96;
const QR_CAPTION_SIZE = 9;
const QR_CAPTION_LINE = 14;
const QR_GAP = 16;

/**
 * Which book page goes where when printing a booklet of `pageCount` pages (a multiple of 4):
 * each printed side of each sheet, in printing order (front, back, front, back...), as its
 * [left, right] page indexes. Folded and nested, the sheets read 1, 2, 3... For 24 pages the
 * first sheet's front is 24 and 1, its back 2 and 23; the next sheet's front 22 and 3, and so on.
 */
export function bookletSides(pageCount: number): [number, number][] {
  const sides: [number, number][] = [];
  for (let i = 0; i < pageCount / 4; i++) {
    sides.push([pageCount - 1 - 2 * i, 2 * i]);
    sides.push([2 * i + 1, pageCount - 2 - 2 * i]);
  }
  return sides;
}

/** Something to draw on a book page, `height` points tall, top down. */
type Line =
  | { kind: 'title'; text: string; number: number }
  | { kind: 'credit'; text: string }
  | { kind: 'name'; text: string }
  | { kind: 'lyric'; text: string; indent: number; size: number; height: number; label?: string; italic?: boolean }
  | { kind: 'gap'; height: number };

const lineHeight = (line: Line) =>
  line.kind === 'title'
    ? TITLE_LINE
    : line.kind === 'credit'
      ? CREDIT_LINE
      : line.kind === 'name'
        ? NAME_LINE
        : line.height;

/** Words into lines no wider than `width`, each as full as it'll go. */
function wrap(text: string, width: number, measure: (t: string) => number): string[] {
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

/** A run of lines kept on one page if it can be (a song's heading and first section, a section). */
type Group = Line[];

/**
 * How tightly a song is set, to fit it on one page if it can be (see fitSong). Each step is
 * tried only when the ones before it aren't enough, least noticeable first.
 */
interface Fit {
  /** Less space between lines and sections. */
  tight: boolean;
  /** How many pairs of lines are joined into one ("…Calvary, He declares…"), shortest first. */
  joins: number;
  /** Each section's name as a short label beside its first line ("V1", "C") instead of a line
   * of its own. */
  labels: boolean;
  /** Slightly smaller lyrics. */
  small: boolean;
}

const AS_WRITTEN: Fit = { tight: false, joins: 0, labels: false, small: false };

/** A section name as a short label: "Verse 1" → "V1", "Chorus" → "C", "Pre-Chorus 2" → "PC2". */
export function shortLabel(name: string): string {
  return name
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((word) => (/^\d+$/.test(word) ? word : word[0].toUpperCase()))
    .join('');
}

/** Two lines as one: the first keeps its own punctuation, or gets a comma. */
export function joinLines(first: string, second: string): string {
  return /[,.;:!?…—–-]$/.test(first.trim()) ? `${first.trim()} ${second.trim()}` : `${first.trim()}, ${second.trim()}`;
}

/** The pairs of lines that could be joined: within a section, lines 1 and 2, 3 and 4 and so on
 * (counting again after a blank line), where the joined line fits across the page; shortest
 * first. */
function joinable(sections: { lines: string[] }[], fits: (text: string) => boolean): { section: number; line: number; width: number }[] {
  const pairs: { section: number; line: number; width: number; text: string }[] = [];
  sections.forEach((section, s) => {
    let run = 0;
    section.lines.forEach((text, i) => {
      if (!text) {
        run = 0;
        return;
      }
      if (run % 2 === 1 && section.lines[i - 1]) {
        const joined = joinLines(section.lines[i - 1], text);
        if (fits(joined)) pairs.push({ section: s, line: i - 1, width: joined.length, text: joined });
      }
      run++;
    });
  });
  return pairs.sort((a, b) => a.width - b.width);
}

/** A song as groups: its title, number and credits with its first section, then each section. */
function songGroups(
  song: SetSongDocument,
  number: number,
  options: LyricBookOptions,
  fonts: Record<PdfStyle, PDFFont>,
  clean: (t: string) => string,
  fit: Fit = AS_WRITTEN,
): { groups: Group[]; joinable: number } {
  const size = fit.small ? LYRIC_SIZE - 1 : LYRIC_SIZE;
  const height = fit.small ? 14.5 : fit.tight ? 15.5 : LYRIC_LINE;
  const sectionGap = fit.tight ? 7 : SECTION_GAP;
  const splitGap = fit.tight ? 4 : SPLIT_GAP;
  // With no section names, choruses are told apart by being in italics: measured in whichever of
  // the two is wider, so a line fits either way.
  const italicChoruses = !options.sectionNames;
  const measureLyric = (t: string) =>
    Math.max(fonts[''].widthOfTextAtSize(clean(t), size), italicChoruses ? fonts.italic.widthOfTextAtSize(clean(t), size) : 0);
  const measureCredit = (t: string) => fonts.italic.widthOfTextAtSize(clean(t), CREDIT_SIZE);
  const header: Group = [{ kind: 'title', text: song.title.trim() || 'Untitled', number }];
  for (const credit of creditLines(song.credits)) wrap(credit, CONTENT_W, measureCredit).forEach((l) => header.push({ kind: 'credit', text: l }));
  header.push({ kind: 'gap', height: fit.tight ? 3 : AFTER_HEADER });

  // As the set's charts play it: each chorus and turn once (and any section once) unless the
  // charts write them out every time, to save paper.
  const sections = lyricSections(song.blocks, song.arrangement, { sectionNames: options.sectionNames, repeats: song.chorusOnce === false });
  const labels = fit.labels && sections.some((s) => s.name);
  const lyricLeft = labels ? LABEL_COLUMN : 0;
  const lyricWidth = CONTENT_W - lyricLeft;
  const pairs = joinable(sections, (t) => measureLyric(t) <= lyricWidth);
  const joined = new Map<string, string>();
  for (const pair of pairs.slice(0, fit.joins)) joined.set(`${pair.section}:${pair.line}`, joinLines(sections[pair.section].lines[pair.line], sections[pair.section].lines[pair.line + 1]));

  const groups: Group[] = sections.map((section, s) => {
    const group: Group = s > 0 ? [{ kind: 'gap', height: sectionGap }] : [];
    if (section.name && !labels) group.push({ kind: 'name', text: section.name });
    let label = labels && section.name ? shortLabel(section.name) : undefined;
    for (let i = 0; i < section.lines.length; i++) {
      let text = section.lines[i];
      const pair = joined.get(`${s}:${i}`);
      if (pair) {
        text = pair;
        i++;
      }
      if (!text) {
        group.push({ kind: 'gap', height: splitGap });
        continue;
      }
      wrapLyric(text, lyricWidth, measureLyric).forEach((l) => {
        group.push({ kind: 'lyric', text: l, indent: lyricLeft, size, height, label, ...(italicChoruses && section.type === 'chorus' ? { italic: true } : {}) });
        label = undefined;
      });
    }
    return group;
  });
  if (groups.length === 0) return { groups: [[...header, { kind: 'lyric', text: '(No lyrics)', indent: 0, size, height }]], joinable: 0 };
  groups[0] = [...header, ...groups[0]];
  return { groups, joinable: pairs.length };
}

const groupsHeight = (groups: Group[]) => groups.reduce((sum, g) => sum + g.reduce((h, l) => h + lineHeight(l), 0), 0);

/**
 * A song set to fit on one page if it can be: as written if it fits; otherwise with tighter
 * spacing, then also joining pairs of short lines (as few as it takes), then also with short
 * section labels beside the lyrics, then also slightly smaller lyrics. A song that won't fit
 * even so is set as written (and runs on to the facing page).
 */
function fitSong(make: (fit: Fit) => { groups: Group[]; joinable: number }): Group[] {
  const asWritten = make(AS_WRITTEN);
  if (groupsHeight(asWritten.groups) <= CONTENT_H) return asWritten.groups;
  const steps: Omit<Fit, 'joins'>[] = [
    { tight: true, labels: false, small: false },
    { tight: true, labels: true, small: false },
    { tight: true, labels: true, small: true },
  ];
  for (const step of steps) {
    const pairs = make({ ...step, joins: 0 }).joinable;
    for (let joins = 0; joins <= pairs; joins++) {
      const tried = make({ ...step, joins }).groups;
      if (groupsHeight(tried) <= CONTENT_H) return tried;
    }
  }
  return asWritten.groups;
}

/** Lays the songs out on book pages. Each song that fits on a page has a page of its own. One
 * that doesn't (even squeezed, see fitSong) runs on to the next page, kept within one spread
 * (two facing pages: book pages 2 and 3, 4 and 5...) so it can be read without turning a page:
 * from a left-hand page, or else from the space left at the foot of the left-hand page before it,
 * or else from the next spread, leaving a right-hand page blank. A song longer than a spread
 * just starts on the next page. A section is never split unless it's longer than a page. Returns
 * each page's lines and the page each song starts on. Page index 0 is the songs' first page, a
 * left-hand one, so a spread starts at an even index. */
function paginate(songs: Group[][]): { pages: Line[][]; starts: number[] } {
  const pages: Line[][] = [];
  const starts: number[] = [];
  let used = 0;
  const newPage = () => {
    pages.push([]);
    used = 0;
  };
  const place = (lines: Line[]) => {
    for (const line of lines) {
      // A page never starts with a gap.
      if (line.kind === 'gap' && used === 0) continue;
      const h = lineHeight(line);
      if (used + h > CONTENT_H && used > 0) {
        newPage();
        if (line.kind === 'gap') continue;
      }
      pages[pages.length - 1].push(line);
      used += h;
    }
  };
  const height = (lines: Line[]) => lines.reduce((sum, l) => sum + lineHeight(l), 0);
  /** Places a song from where the last page has got to; the page it starts on. */
  const placeSong = (groups: Group[]) => {
    let start = 0;
    groups.forEach((group, g) => {
      let lines = group;
      if (g === 0 && used > 0) lines = [{ kind: 'gap', height: SONG_GAP }, ...group];
      // Too little room left: a new page, unless it wouldn't fit on a whole page anyway.
      if (used + height(lines) > CONTENT_H && used > 0 && height(group) <= CONTENT_H) {
        newPage();
        lines = group;
      }
      if (g === 0) start = pages.length - 1;
      place(lines);
    });
    return start;
  };
  const spread = (index: number) => Math.floor(index / 2);
  songs.forEach((groups) => {
    const total = groupsHeight(groups);
    // On a left-hand page, or one page: from the top of a page of its own.
    if (total <= CONTENT_H || pages.length % 2 === 0 || total > 2 * CONTENT_H) {
      newPage();
      starts.push(placeSong(groups));
      return;
    }
    // Two pages, and the next page is a right-hand one: in the left-hand page's space, if it fits
    // there and on the facing page.
    const last = pages.length - 1;
    const before = { lastLength: pages[last].length, used };
    const start = placeSong(groups);
    if (start === last && spread(pages.length - 1) === spread(last)) {
      starts.push(start);
      return;
    }
    pages.length = last + 1;
    pages[last].length = before.lastLength;
    used = before.used;
    // Else from the next spread, leaving the right-hand page blank.
    newPage();
    newPage();
    starts.push(placeSong(groups));
  });
  return { pages, starts };
}

/** What the book pages are drawn with: its font, and drawing and measuring text in it. */
async function bookPen(pdfLib: PdfLib, doc: PdfDocument) {
  const { default: fontkit } = await import('@pdf-lib/fontkit');
  doc.registerFontkit(fontkit);
  const fonts = await embedFonts(doc, 'atkinson');
  const supported = new Set(fonts[''].getCharacterSet());
  const clean = (text: string) =>
    [...text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"')].map((c) => (supported.has(c.codePointAt(0)!) ? c : '?')).join('');
  const black = pdfLib.rgb(0.1, 0.1, 0.1);
  const grey = pdfLib.rgb(0.38, 0.38, 0.38);
  const draw = (page: PDFPage, text: string, x: number, baseline: number, size: number, style: PdfStyle, color = black) =>
    page.drawText(clean(text), { x, y: PAGE_H - baseline, size, font: fonts[style], color });
  const width = (text: string, size: number, style: PdfStyle) => fonts[style].widthOfTextAtSize(clean(text), size);
  const baselineIn = (top: number, h: number, size: number) => top + (h - size) / 2 + size * 0.8;
  return { fonts, clean, draw, width, baselineIn, grey };
}

/**
 * A book's first pages: the cover, with the book's name; then the contents (see bookContents),
 * if it has any, big enough to find a song quickly, on the cover if they fit or on pages of
 * their own. With `qrUrl`, its QR code goes at the foot of the cover, the contents there making
 * room for it. The booklet adds a blank after them if they're an even number of pages (see
 * bookletPdf), so what follows starts on a left-hand page and each song's facing pages still face.
 * With `onBack`, contents that fit on one page go on a page of their own, the last one made, for
 * the booklet's back page (`back` set); longer ones stay at the front.
 */
async function bookFront(
  pdfLib: PdfLib,
  title: string,
  contents: { title: string; number: number }[],
  qrUrl?: string,
  onBack = false,
): Promise<{ doc: PdfDocument; back: boolean }> {
  const doc = await pdfLib.PDFDocument.create();
  const { draw, width, baselineIn, grey } = await bookPen(pdfLib, doc);
  // The set's name, large and centered, on as many lines as it takes: wrapped as narrow as it goes
  // in that many lines, so they come out even. Smaller only if one word is wider than the page.
  const widestWord = Math.max(1, ...title.split(/\s+/).map((w) => width(w, COVER_NAME_SIZE, 'bold')));
  const nameSize = Math.min(COVER_NAME_SIZE, (CONTENT_W / widestWord) * COVER_NAME_SIZE);
  const measureName = (t: string) => width(t, nameSize, 'bold');
  const nameLineCount = wrap(title, CONTENT_W, measureName).length;
  let nameWidth = CONTENT_W;
  while (nameWidth > 40 && wrap(title, nameWidth - 4, measureName).length === nameLineCount) nameWidth -= 4;
  const nameLines = wrap(title, nameWidth, measureName);
  const nameLine = nameSize * 1.2;
  const nameH = nameLines.length * nameLine;
  const coverTop = PAGE_H * 0.2;
  // Where the cover's contents must end: above the QR code, if it has one.
  const qrTop = PAGE_H - MARGIN_BOTTOM - QR_SIZE - QR_CAPTION_LINE;
  const coverBottom = qrUrl ? qrTop - QR_GAP : PAGE_H - MARGIN_BOTTOM;
  const coverRows = Math.floor((coverBottom - (coverTop + nameH + 28)) / CONTENTS_ROW);
  const headingH = CONTENTS_HEADING + 12;
  const pageRows = Math.floor((PAGE_H - MARGIN_BOTTOM - MARGIN_TOP - headingH) / CONTENTS_ROW);
  const back = onBack && contents.length > 0 && contents.length <= pageRows;
  const onCover = !back && contents.length <= coverRows;

  const cover = doc.addPage([PAGE_W, PAGE_H]);
  // Alone on the cover, a name of several lines stays centered on where one line would be.
  const nameTop = onCover && contents.length > 0 ? coverTop : PAGE_H * 0.38 - (nameH - nameLine) / 2;
  nameLines.forEach((line, i) =>
    draw(cover, line, (PAGE_W - measureName(line)) / 2, baselineIn(nameTop + i * nameLine, nameLine, nameSize), nameSize, 'bold'),
  );
  if (qrUrl) {
    const caption = 'Scan to open this set';
    draw(cover, caption, (PAGE_W - width(caption, QR_CAPTION_SIZE, '')) / 2, baselineIn(qrTop, QR_CAPTION_LINE, QR_CAPTION_SIZE), QR_CAPTION_SIZE, '', grey);
    await drawQr(pdfLib, cover, qrUrl, (PAGE_W - QR_SIZE) / 2, qrTop + QR_CAPTION_LINE, QR_SIZE);
  }
  let page = cover;
  let top = coverTop + nameH + 28;
  if (!onCover) {
    page = doc.addPage([PAGE_W, PAGE_H]);
    top = MARGIN_TOP;
    draw(page, 'Contents', MARGIN_SIDE, baselineIn(top, CONTENTS_HEADING * 1.3, CONTENTS_HEADING), CONTENTS_HEADING, 'bold');
    top += headingH;
  }
  for (const entry of contents) {
    if (top + CONTENTS_ROW > (page === cover ? coverBottom : PAGE_H - MARGIN_BOTTOM)) {
      page = doc.addPage([PAGE_W, PAGE_H]);
      top = MARGIN_TOP;
    }
    const number = String(entry.number);
    const numberX = PAGE_W - MARGIN_SIDE - width(number, CONTENTS_SIZE, 'bold');
    let label = entry.title;
    while (label.length > 4 && width(label, CONTENTS_SIZE, '') > numberX - MARGIN_SIDE - 16) label = `${label.slice(0, -2)}…`;
    const baseline = baselineIn(top, CONTENTS_ROW, CONTENTS_SIZE);
    draw(page, label, MARGIN_SIDE, baseline, CONTENTS_SIZE, '');
    // Dots from the title to its number.
    const dotsFrom = MARGIN_SIDE + width(label, CONTENTS_SIZE, '') + 6;
    const dotsTo = numberX - 6;
    let dots = '.';
    while (width(`${dots} .`, CONTENTS_SIZE, '') <= dotsTo - dotsFrom) dots += ' .';
    if (width(dots, CONTENTS_SIZE, '') <= dotsTo - dotsFrom) draw(page, dots, dotsTo - width(dots, CONTENTS_SIZE, ''), baseline, CONTENTS_SIZE, '', grey);
    draw(page, number, numberX, baseline, CONTENTS_SIZE, 'bold');
    top += CONTENTS_ROW;
  }
  return { doc, back };
}

/** `url` as a QR code `size` points square, its top left corner `top` down the page from its
 * top: black squares drawn on the page itself, so it prints sharp. No quiet zone of its own:
 * the page around it is blank. */
async function drawQr(pdfLib: PdfLib, page: PDFPage, url: string, x: number, top: number, size: number) {
  const { default: QRCode } = await import('qrcode');
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const n = modules.size;
  const cell = size / n;
  const color = pdfLib.rgb(0, 0, 0);
  for (let row = 0; row < n; row++) {
    // Each run of dark squares in a row as one rectangle.
    for (let col = 0; col < n; ) {
      if (!modules.get(row, col)) {
        col++;
        continue;
      }
      const start = col;
      while (col < n && modules.get(row, col)) col++;
      page.drawRectangle({ x: x + start * cell, y: PAGE_H - top - (row + 1) * cell, width: (col - start) * cell, height: cell, color });
    }
  }
}

/**
 * A booklet to print: a cover named `title` and its contents (see bookFront), then `body`'s half pages in `slots` order (a page
 * index, or null for a blank), two to each side of a letter sheet in booklet order (see
 * bookletSides), blank pages at the end making a multiple of 4. With `qrUrl`, the cover has its QR code;
 * with `contentsOnBack`, the contents go on the back page if they fit on one (see bookFront).
 * With `halfSheets`, it isn't folded: each half page is a page of its own, in reading order, with
 * no blanks, the contents on the back coming last.
 */
export async function bookletPdf(
  pdfLib: PdfLib,
  title: string,
  documentTitle: string,
  contents: { title: string; number: number }[],
  body: PdfDocument,
  slots: (number | null)[],
  qrUrl?: string,
  contentsOnBack = false,
  halfSheets = false,
): Promise<Blob> {
  const { doc: front, back } = await bookFront(pdfLib, title, contents, qrUrl, contentsOnBack);
  const out = await pdfLib.PDFDocument.create();
  out.setTitle(documentTitle);
  // Saved first: subset fonts are only finished when the document is saved (see twoUp in pdfDoc).
  const frontPages = await out.embedPdf(await front.save(), front.getPageIndices());
  const backPage = back ? frontPages.pop() : undefined;
  if (halfSheets) {
    const bodyPages = body.getPageCount() > 0 ? await out.embedPdf(await body.save(), body.getPageIndices()) : [];
    const inOrder = [...frontPages, ...slots.flatMap((slot) => (slot === null ? [] : [bodyPages[slot]])), ...(backPage ? [backPage] : [])];
    for (const half of inOrder) out.addPage([PAGE_W, PAGE_H]).drawPage(half, { x: 0, y: 0 });
    const bytes = await out.save();
    return new Blob([bytes as BlobPart], { type: 'application/pdf' });
  }
  const bodyPages = body.getPageCount() > 0 ? await out.embedPdf(await body.save(), body.getPageIndices()) : [];
  // A blank after an even number of front pages, so the body starts on a left-hand page. Left
  // empty rather than embedded: pdf-lib can't embed a page with nothing drawn on it.
  const frontBlank = frontPages.length % 2 === 0 ? [null] : [];
  const pages = [...frontPages, ...frontBlank, ...slots.map((slot) => (slot === null ? null : bodyPages[slot]))];
  const pageCount = Math.ceil((pages.length + (backPage ? 1 : 0)) / 4) * 4;
  // The back page: the last one, after any blanks that make up the sheets.
  if (backPage) pages[pageCount - 1] = backPage;
  for (const [left, right] of bookletSides(pageCount)) {
    const side = out.addPage([SHEET_W, SHEET_H]);
    if (pages[left]) side.drawPage(pages[left], { x: 0, y: 0 });
    if (pages[right]) side.drawPage(pages[right], { x: SHEET_W / 2, y: 0 });
  }
  const bytes = await out.save();
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}

/**
 * A set's lyrics as a booklet to print: half-letter pages, two to each side of a letter sheet in
 * booklet order (see bookletSides), to print double-sided (flipping on the short edge), fold and
 * staple, or on half sheets one page each (BookOptions.lyricsFormat 'half'). The cover and contents come first (see bookFront); then the songs, numbered in the
 * book's order (see BookOptions). The pages themselves aren't numbered. Choruses and turns are
 * written once unless the set's charts write them out every time.
 */
export async function makeLyricBook(
  name: string,
  setSongs: SetSongDocument[],
  options: LyricBookOptions,
  book: BookOptions = DEFAULT_BOOK_OPTIONS,
  /** The cover's QR code: the set's share link. */
  qrUrl?: string,
): Promise<MadePdf> {
  const songs = inBookOrder(setSongs, book);
  const pdfLib = await import('pdf-lib');
  const title = name.trim() || 'Untitled set';

  const pagesDoc = await pdfLib.PDFDocument.create();
  const { fonts, clean, draw, baselineIn, grey } = await bookPen(pdfLib, pagesDoc);
  const laidOut = paginate(songs.map((song, i) => fitSong((fit) => songGroups(song, i + 1, options, fonts, clean, fit))));

  // A blank book page (see paginate) is an empty slot: pdf-lib can't embed a page with nothing on it.
  const slots: (number | null)[] = [];
  laidOut.pages.forEach((lines) => {
    if (lines.length === 0) {
      slots.push(null);
      return;
    }
    slots.push(pagesDoc.getPageCount());
    const page = pagesDoc.addPage([PAGE_W, PAGE_H]);
    let y = MARGIN_TOP;
    for (const line of lines) {
      const h = lineHeight(line);
      if (line.kind === 'title') {
        const text = `${line.number}. ${line.text}`;
        draw(page, text, MARGIN_SIDE, baselineIn(y, h, TITLE_SIZE), TITLE_SIZE, 'bold');
      } else if (line.kind === 'credit') {
        draw(page, line.text, MARGIN_SIDE, baselineIn(y, h, CREDIT_SIZE), CREDIT_SIZE, 'italic', grey);
      } else if (line.kind === 'name') {
        draw(page, line.text, MARGIN_SIDE, baselineIn(y, h, NAME_SIZE), NAME_SIZE, 'bold', grey);
      } else if (line.kind === 'lyric') {
        if (line.label) draw(page, line.label, MARGIN_SIDE, baselineIn(y, h, line.size), Math.min(NAME_SIZE + 0.5, line.size), 'bold', grey);
        draw(page, line.text, MARGIN_SIDE + line.indent, baselineIn(y, h, line.size), line.size, line.italic ? 'italic' : '');
      }
      y += h;
    }
  });

  const contents = bookContents(songs.map((song) => song.title), book);
  const blob = await bookletPdf(pdfLib, title, `${title}: lyrics`, contents, pagesDoc, slots, qrUrl, book.contentsOnBack, book.lyricsFormat === 'half');
  const safe = title.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim() || 'Untitled set';
  return { blob, filename: `${safe} - ${book.lyricsFormat === 'half' ? 'lyric sheets' : 'lyric book'}.pdf` };
}
