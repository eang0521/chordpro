import type { ArrangementEntry, KeyName, SectionType } from '../types';
import { transposeKey } from './musicTheory';
import { BEAT_MARK, chordMarkLabel } from './chordSlots';
import { buildRows } from './lyricRows';
import type { BlockMap } from './arrangement';
import { blockIdsOf, deriveFlatSyllables, isKeyChange } from './arrangement';
import { casedSectionName, chartSectionName, isSlidesOnly } from './sectionNames';
import type { TextMeasure } from './pageLayout';
import { CHORD_SIZE_PT, LYRIC_SIZE_PT } from './pageLayout';

export interface ChartToken {
  key: string;
  text: string;
  isWordStart: boolean;
  /** Includes a leading "| " when a bar line comes before the chord. A "/" beat mark on a slot. */
  chordLabel: string | null;
  /** A chord with no lyric under it. */
  isSlot: boolean;
  /** Letters into the syllable the chord sits over (see SyllableToken.chordOffset). */
  chordOffset?: number;
}

export interface ChartHeadingRow {
  kind: 'heading';
  type: SectionType;
  label: string;
}

export interface ChartLineRow {
  kind: 'line';
  key: string;
  tokens: ChartToken[];
  /** Set on a section's last line when the section repeats: printed as "2x" after its chords. */
  repeat?: number;
  /** A blank line before this line, splitting its section into parts. */
  gapBefore?: boolean;
}

export interface ChartKeyChangeRow {
  kind: 'keyChange';
  /** The key the song changes to. */
  key: KeyName;
}

export type ChartRow = ChartHeadingRow | ChartLineRow | ChartKeyChangeRow;

/**
 * Builds the chart as raw per-syllable tokens (text, word-boundary, resolved chord), with no
 * baked-in layout — each renderer (the on-screen preview, the Word export) lays these out in
 * whatever way suits its medium (CSS positioning for the browser, measured tab stops or
 * monospace padding for Word).
 */
export function buildChartRows(blocks: BlockMap, arrangement: ArrangementEntry[], key: KeyName): ChartRow[] {
  const flat = deriveFlatSyllables(blocks, arrangement);
  const rows = buildRows(flat);
  return rows.map((row) => {
    if (row.kind === 'keyChange') {
      return { kind: 'keyChange', key: transposeKey(key, row.keyShift) };
    }
    if (row.kind === 'section') {
      return { kind: 'heading', type: row.section.type, label: row.section.label };
    }
    // The last line of a section occurrence carries the section's repeat count, if it has one.
    const lastIndex = row.indexes[row.indexes.length - 1];
    const next = flat[lastIndex + 1];
    const endsSection = !next || next.localIndex === 0;
    const repeat = endsSection ? blocks[flat[lastIndex].blockId]?.repeat : undefined;
    const tokens = row.indexes.map((i) => {
      const syl = flat[i];
      return {
        key: syl.id,
        text: syl.text,
        isWordStart: syl.isWordStart,
        // Chords are spelled in the key this part of the song is played in.
        chordLabel: chordMarkLabel(syl, key),
        isSlot: !!syl.isChordSlot,
        ...(syl.chord && syl.chordOffset ? { chordOffset: Math.min(syl.chordOffset, syl.text.length) } : {}),
      };
    });
    const first = flat[row.indexes[0]];
    const gapBefore = !!first.gapBefore && first.localIndex > 0;
    return {
      kind: 'line',
      key: row.key,
      tokens,
      ...(repeat && repeat > 1 ? { repeat } : {}),
      ...(gapBefore ? { gapBefore: true } : {}),
    };
  });
}

export interface DocSection {
  label: string;
  type: SectionType;
  lineRows: ChartLineRow[];
  /** Set when the song changes key right before this section: the new key. */
  keyChange?: KeyName;
}

/** Groups the flat chart rows back into one entry per section, since both the Word doc and the
 * on-screen preview put each section's label beside its lyrics/chords rather than above them.
 * Lines before the first heading (or a song with none at all) become a single section with a
 * blank label. */
export function groupIntoSections(rows: ChartRow[]): DocSection[] {
  const sections: DocSection[] = [];
  let current: DocSection | null = null;
  let keyChange: KeyName | undefined;
  function start(label: string, type: SectionType) {
    current = { label, type, lineRows: [], ...(keyChange ? { keyChange } : {}) };
    sections.push(current);
    keyChange = undefined;
  }
  rows.forEach((row) => {
    if (row.kind === 'keyChange') {
      keyChange = row.key;
    } else if (row.kind === 'heading') {
      start(row.label, row.type);
    } else {
      // A key change always starts a new section, even an unlabeled one, so it has somewhere to print.
      if (!current || keyChange) start('', 'other');
      current!.lineRows.push(row);
    }
  });
  return sections;
}

/** Every chord in a section, in order (with bar lines and beat marks), ignoring where it sits. */
function chordSequence(section: DocSection): string {
  return section.lineRows
    .flatMap((row) => row.tokens.map((t) => t.chordLabel).filter((label): label is string => !!label))
    .join(' ');
}

/** A line with its chords taken off: chords with no lyric under them go altogether. */
function withoutChords(row: ChartLineRow): ChartLineRow {
  return {
    ...row,
    tokens: row.tokens.filter((t) => !t.isSlot).map(({ chordOffset: _offset, ...t }) => ({ ...t, chordLabel: null })),
  };
}

export interface CollapsedSections {
  sections: DocSection[];
  /** Labels of the later verses whose chords differ from the first verse's. */
  differing: string[];
  /** The first verse's label, the one that keeps its chords. */
  firstVerse: string;
}

/**
 * Chords on the first verse only: every later verse prints just its lyrics, to save room on a
 * half sheet. A verse whose chords aren't the same as the first verse's (in the same order) is
 * collapsed too, but named in `differing` so the player can be told.
 */
export function collapseVerseChords(sections: DocSection[]): CollapsedSections {
  const first = sections.find((s) => s.type === 'verse' && s.lineRows.length > 0);
  if (!first) return { sections, differing: [], firstVerse: '' };
  const firstChords = chordSequence(first);
  const differing: string[] = [];
  const collapsed = sections.map((section) => {
    if (section.type !== 'verse' || section === first) return section;
    const label = section.label || 'A verse';
    if (chordSequence(section) !== firstChords && !differing.includes(label)) differing.push(label);
    // A line that was all chords (a turn) has nothing left to print.
    return { ...section, lineRows: section.lineRows.map(withoutChords).filter((row) => row.tokens.length > 0) };
  });
  return { sections: collapsed, differing, firstVerse: first.label || 'the first verse' };
}

/**
 * The chart's sections with no chords, for lyric sheets: every line's chords taken off, lines
 * and sections that were only chords (a turn, an intro) left out, and without `sectionNames`
 * no section labels either.
 */
export function lyricsOnlySections(sections: DocSection[], sectionNames: boolean): DocSection[] {
  return sections
    .map((section) => ({
      ...section,
      label: sectionNames ? section.label : '',
      lineRows: section.lineRows.map(withoutChords).filter((row) => row.tokens.some((t) => t.text.trim())),
    }))
    .filter((section) => section.lineRows.length > 0);
}

/** The arrangement without its slides-only sections (a short chorus only the slides show), unless
 * that would leave nothing to print. */
export function chartArrangement(blocks: BlockMap, arrangement: ArrangementEntry[]): ArrangementEntry[] {
  const kept = arrangement.filter((e) => isKeyChange(e) || !blocks[e] || !isSlidesOnly(blocks[e]));
  return blockIdsOf(kept).length > 0 ? kept : arrangement;
}

/** The chart's sections as they print, with the verse chords collapsed when `collapse` is set. */
export function chartSections(
  blocks: BlockMap,
  arrangement: ArrangementEntry[],
  key: KeyName,
  collapse = false,
): CollapsedSections {
  const sections = groupIntoSections(buildChartRows(blocks, chartArrangement(blocks, arrangement), key)).map((s) =>
    s.label ? { ...s, label: chartSectionName(s.label) } : s,
  );
  return collapse ? collapseVerseChords(sections) : { sections, differing: [], firstVerse: '' };
}

/** What the collapse note says about verses whose chords don't match the first's, or null. */
export function differingVersesText({ differing, firstVerse }: CollapsedSections): string | null {
  if (differing.length === 0) return null;
  const names = differing.length === 1 ? differing[0] : `${differing.slice(0, -1).join(', ')} and ${differing[differing.length - 1]}`;
  const verb = differing.length === 1 ? 'has' : 'have';
  return `${names} ${verb} different chords from ${firstVerse}, but only ${firstVerse}'s chords are printed.`;
}

// Short section labels for a half sheet, so the label column takes less of the page.
const SHORT_LABELS: [RegExp, string][] = [
  [/^pre[- ]?chorus\b/i, 'Pre-Ch.'],
  [/^chorus\b/i, 'Ch.'],
  [/^verse\b/i, 'V'],
  [/^bridge\b/i, 'Br.'],
  [/^intro\b/i, 'Int.'],
  [/^instrumental\b/i, 'Inst.'],
  [/^interlude\b/i, 'Inter.'],
  [/^outro\b/i, 'Out.'],
];

/** "Verse 1" as "V1", "Chorus" as "Ch.", "Bridge 2" as "Br. 2", "Intro" as "Int."; a label it
 * doesn't know ("Tag") stays as it is. */
export function shortSectionLabel(label: string): string {
  const trimmed = label.trim();
  for (const [pattern, short] of SHORT_LABELS) {
    const match = pattern.exec(trimmed);
    if (!match) continue;
    const rest = trimmed.slice(match[0].length).trim();
    // A verse's number goes right after the V ("V1"); the others keep a space ("Ch. 2").
    return short === 'V' ? `V${rest}` : rest ? `${short} ${rest}` : short;
  }
  return label;
}

/** The sections with their labels shortened (see shortSectionLabel). */
export function withShortLabels(sections: DocSection[]): DocSection[] {
  return sections.map((s) => (s.label ? { ...s, label: casedSectionName(shortSectionLabel(s.label)) } : s));
}

export interface SectionDisplayRow {
  key: string;
  section: DocSection;
  row: ChartLineRow | null;
  isFirstInSection: boolean;
  isLastInSection: boolean;
}

/** Every key the song is played in, in order: just the song's key unless it changes key partway. */
export function songKeys(sections: DocSection[], songKey: KeyName): KeyName[] {
  const keys: KeyName[] = [songKey];
  sections.forEach((s) => {
    if (s.keyChange && s.keyChange !== keys[keys.length - 1]) keys.push(s.keyChange);
  });
  return keys;
}

/** `songKeys` straight from the song's blocks and arrangement. */
export function songKeysOf(blocks: BlockMap, arrangement: ArrangementEntry[], songKey: KeyName): KeyName[] {
  return songKeys(groupIntoSections(buildChartRows(blocks, arrangement, songKey)), songKey);
}

/** The key a capoed guitarist's chord shapes are in: `capo` semitones below the key played. */
export function capoShapeKey(key: KeyName, capo = 0): KeyName {
  return capo ? transposeKey(key, -capo) : key;
}

/**
 * The page header's key: "Key of C", or every key the song is played in, in order, when it
 * changes key partway ("Key: F-G"). Key changes print only here, not in the chart itself.
 * With a capo, `sections` and `songKey` are in the chord shapes' key, and the header gives the
 * key played and the shapes: "Key of Eb-F (C-D, capo 3)".
 */
export function keyHeaderText(sections: DocSection[], songKey: KeyName, capo = 0): string {
  const keys = songKeys(sections, songKey);
  if (capo) return `Key of ${keys.map((k) => transposeKey(k, capo)).join('-')} (${keys.join('-')}, capo ${capo})`;
  return keys.length === 1 ? `Key of ${songKey}` : `Key: ${keys.join('-')}`;
}

/** The label at the top right of each page of a multi-page chart, level with the key header:
 * "p. 1 of 3" on the first page, then "Song Name, p. 2 of 3" so a loose page can be put back.
 * Null for a single-page chart. */
export function pageLabelText(title: string, pageIndex: number, pageCount: number): string | null {
  if (pageCount < 2) return null;
  const page = `p. ${pageIndex + 1} of ${pageCount}`;
  return pageIndex === 0 ? page : `${continuedTitle(title)}, ${page}`;
}

/** How later pages name the song ahead of their page number. */
export function continuedTitle(title: string): string {
  return title.trim() || 'Untitled';
}

/** Flattens sections into one entry per line-row (or a single blank entry for a label-only
 * section), so a renderer can lay out a fixed-width label column beside the lyrics/chords —
 * showing the label only on the section's first row, so it visually spans the section the same
 * way a table cell's label sits beside multiple lines of content in the Word doc. */
export function flattenSections(sections: DocSection[]): SectionDisplayRow[] {
  return sections.flatMap((section, si): SectionDisplayRow[] => {
    if (section.lineRows.length === 0) {
      return [{ key: `s${si}`, section, row: null, isFirstInSection: true, isLastInSection: true }];
    }
    return section.lineRows.map((row, i) => ({
      key: row.key,
      section,
      row,
      isFirstInSection: i === 0,
      isLastInSection: i === section.lineRows.length - 1,
    }));
  });
}

export interface PlacedLine {
  lyricLine: string;
  /** Each chord's left edge, in points from the start of the line (where unindented lyrics start). */
  chords: { offsetPt: number; label: string }[];
  /** How far in the lyrics start, in points, when the line opens with a chord before its first
   * word (see LEAD_IN_PT). */
  indentPt?: number;
}

/** True for a line of chords with no lyrics (a turn, an intro...), which prints as a single
 * line of chords where the lyrics would go instead of chords over a blank lyric line. */
export function isChordOnly(line: PlacedLine): boolean {
  return line.lyricLine.trim() === '' && line.chords.length > 0;
}

const CHORD_MIN_GAP_PT = 4; // keeps a wide chord from running into the next one
// Chords after a line's last word are spaced out like counted beats ("G   C   | Csus   | C").
const SLOT_GAP_PT = 14;
// Room on each side of a chord that sits before a word or syllable rather than on it.
const SLOT_PAD_PT = 1.5;
// "/" beat marks sit closer to the chord they count and to each other ("G / / / | C / / /"); a bar
// line still gets the full gap, so the measures stay apart.
const BEAT_GAP_PT = 7;
// A line that starts with a chord before its first word ("[A] Before the throne") starts its words
// this far in whatever the chord, so "A" and "Asus" lines line up. A longer chord just overlaps the
// start of the words a little.
const LEAD_IN_PT = 15;
// A line too wide for the page continues on the next line this far in, so it reads as the rest
// of the same line rather than a new one.
export const CONTINUATION_INDENT_PT = 18;

/** True for a "/" beat mark's label (with or without a bar line before it). */
function isBeatLabel(label: string): boolean {
  return label.replace(/^\|\s*/, '') === BEAT_MARK;
}

// Most spaces to add on each side of a gap when spreading lyrics apart for a chord.
const MAX_SPREAD_SPACES = 40;

/**
 * Widens the lyrics before a syllable until it starts at least at `minPt`, so its chord can sit
 * over it without running into the chord before. Inside a word the syllables are split with a
 * hyphen padded by the same number of spaces on each side, at least one ("e   -   ter - nal");
 * between words the gap just gets more spaces.
 */
function spreadTo(lyricLine: string, minPt: number, withinWord: boolean, measure: TextMeasure): string {
  for (let k = 1; k <= MAX_SPREAD_SPACES; k++) {
    const gap = ' '.repeat(k);
    const candidate = withinWord ? `${lyricLine}${gap}-${gap}` : lyricLine + gap;
    if (measure(candidate, LYRIC_SIZE_PT, 'bold') >= minPt) return candidate;
  }
  return withinWord ? `${lyricLine} - ` : lyricLine;
}

/** Positions each chord at the true rendered width of the bold lyric text before its syllable,
 * so it lands above the right letter in any (proportional) font. When a chord would run into the
 * one before it, the lyrics are spread apart (see `spreadTo`) so every chord stays over its own
 * syllable. Shared by the preview, the Word export (as tab stops) and the PDF. `baseIndentPt`
 * starts the whole line (lyrics and chords) that far in: the continuation of a wrapped line. */
export function placeChords(tokens: ChartToken[], measure: TextMeasure, repeat?: number, baseIndentPt = 0): PlacedLine {
  let lyricLine = '';
  const chords: PlacedLine['chords'] = [];
  let nextFreePt = baseIndentPt;
  // Where the next syllable may start: past a chord that comes before it (a chord slot), so that
  // chord clearly reads as before the syllable rather than on it.
  let lyricsFromPt = 0;
  // How far in the words start: LEAD_IN_PT past the base indent once a chord before the first
  // word has been placed.
  let indentPt = baseIndentPt;
  let pendingIndent = 0;
  // Lyric widths are measured from the line's start, so they include the indent.
  const lyricWidth = (text: string) => indentPt + measure(text, LYRIC_SIZE_PT, 'bold');
  const indentedMeasure: TextMeasure = (text, sizePt, style) => indentPt + measure(text, sizePt, style);
  // Index of the line's last syllable with lyrics: slots after it are trailing chords.
  const lastLyric = tokens.reduce((last, tok, i) => (!tok.isSlot && tok.text ? i : last), -1);
  // The trailing chord or beat mark just placed: where it ends, and whether it was a beat mark.
  let prevTrailing: { end: number; beat: boolean } | null = null;
  tokens.forEach((tok, i) => {
    if (tok.isSlot) {
      // A chord with no lyric under it. Before a word or syllable — at the start of the line,
      // between words ("...ies [C/E] Your"), or inside a word ("i [C] magine") — it starts just
      // past the previous word and the lyrics open up after it. After the line's last word it's a
      // trailing chord, spaced out like counted beats.
      if (!tok.chordLabel) return;
      const trailing = i > lastLyric;
      const beat = isBeatLabel(tok.chordLabel);
      const tight = trailing && prevTrailing && (beat || prevTrailing.beat) && !tok.chordLabel.startsWith('|');
      const wordsEnd = lyricLine ? lyricWidth(lyricLine) : 0;
      const free = tight && prevTrailing ? prevTrailing.end + BEAT_GAP_PT : nextFreePt;
      const at = Math.max(lyricLine ? wordsEnd + (trailing ? SLOT_GAP_PT : SLOT_PAD_PT) : baseIndentPt, free);
      const end = at + measure(tok.chordLabel, CHORD_SIZE_PT, 'italic');
      chords.push({ offsetPt: at, label: tok.chordLabel });
      nextFreePt = end + (trailing ? SLOT_GAP_PT : CHORD_MIN_GAP_PT);
      prevTrailing = trailing ? { end, beat } : null;
      // Before the line's first word, the words start at the lead-in; elsewhere, just past the chord.
      if (!trailing && lyricLine) lyricsFromPt = end + SLOT_PAD_PT;
      if (!trailing && !lyricLine) pendingIndent = baseIndentPt + LEAD_IN_PT;
      return;
    }
    // Inside a word, a gap opened in the lyrics gets a hyphen ("e - ter - nal", "i - magine").
    const withinWord = !tok.isWordStart && lyricLine !== '';
    if (tok.isWordStart && i !== 0 && lyricLine) lyricLine += ' ';
    if (pendingIndent && !lyricLine) {
      indentPt = pendingIndent;
      pendingIndent = 0;
    }
    // Not enough room after the previous chord (or a chord slot just before): spread the lyrics
    // instead of pushing this syllable's chord off it.
    // A chord written partway into the syllable ("J[E]esus") sits over that letter, not its start.
    const before = tok.chordLabel && tok.chordOffset ? tok.text.slice(0, tok.chordOffset) : '';
    const beforeWidth = before
      ? lyricWidth(lyricLine + before) - lyricWidth(lyricLine)
      : 0;
    const startAt = Math.max(lyricsFromPt, tok.chordLabel ? nextFreePt - beforeWidth : 0);
    if (lyricWidth(lyricLine) < startAt) lyricLine = spreadTo(lyricLine, startAt, withinWord, indentedMeasure);
    lyricsFromPt = 0;
    if (tok.chordLabel) {
      const at = Math.max(lyricWidth(lyricLine + before), nextFreePt);
      chords.push({ offsetPt: at, label: tok.chordLabel });
      nextFreePt = at + measure(tok.chordLabel, CHORD_SIZE_PT, 'italic') + CHORD_MIN_GAP_PT;
    }
    lyricLine += tok.text;
  });
  if (repeat && repeat > 1) {
    // "2x" after everything else on the line, spaced like a trailing chord, so the player sees it
    // as they reach the end of the section.
    const label = `${repeat}x`;
    const last = chords[chords.length - 1];
    const lyricsEnd = lyricLine.trim() ? lyricWidth(lyricLine) + SLOT_GAP_PT : 0;
    const chordsEnd = last ? last.offsetPt + measure(last.label, CHORD_SIZE_PT, 'italic') + SLOT_GAP_PT : 0;
    chords.push({ offsetPt: Math.max(lyricsEnd, chordsEnd), label });
  }
  return { lyricLine, chords, ...(indentPt ? { indentPt } : {}) };
}

/** How far a placed line reaches: the end of its lyrics or of its last chord, whichever is further. */
function placedWidth(line: PlacedLine, measure: TextMeasure): number {
  const lyrics = line.lyricLine.trim() ? (line.indentPt ?? 0) + measure(line.lyricLine, LYRIC_SIZE_PT, 'bold') : 0;
  const last = line.chords[line.chords.length - 1];
  return Math.max(lyrics, last ? last.offsetPt + measure(last.label, CHORD_SIZE_PT, 'italic') : 0);
}

// Breaking a line just after punctuation ("...every shadow, / runs away") reads as a phrase, so
// it's worth this much unevenness between the pieces (see layoutLine).
const PUNCTUATION_BREAK_BONUS = 0.08;

// Breaking at a bar line keeps each measure whole ("| G / / / | C / / /" splits between the
// measures, not inside one). Worth far more unevenness than punctuation: when a bar line is
// anywhere a break could go, the line breaks there.
const BAR_BREAK_BONUS = 0.6;

/** True when the word starts with a bar line before its chord. */
function startsMeasure(word: ChartToken[] | undefined): boolean {
  return !!word?.[0]?.chordLabel?.startsWith('| ');
}

/** True when a word ends with punctuation that a line reads well breaking after. */
function endsPhrase(word: ChartToken[]): boolean {
  const last = [...word].reverse().find((tok) => !tok.isSlot && tok.text.trim());
  return !!last && /[,;:.!?)\u2014\u2013]["'\u2019\u201d]?\s*$/.test(last.text);
}

/**
 * Lays out one chart line within `maxWidthPt` (the page width beside the label column). A line
 * too wide for the page breaks at word boundaries into as few lines as it can, each with its own
 * chords, judged by its width after chords are placed and lyrics spread. The breaks are chosen
 * so the pieces come out as even as possible (no word or two left on a line of their own),
 * preferring a break at a bar line (an instrumental splits between measures) or after
 * punctuation, and every piece after the first is indented (see
 * CONTINUATION_INDENT_PT). The preview, Word and PDF all use this, so they wrap the same lines
 * and Fit to page measures what actually prints. A section's repeat mark goes on the last piece.
 * A single word wider than the page stays whole.
 */
export function layoutLine(
  tokens: ChartToken[],
  measure: TextMeasure,
  maxWidthPt: number,
  repeat?: number,
  // Decides where the line breaks, when that must match another output measured differently (the
  // PDF breaks lines by the browser's measurements so it wraps exactly where the preview does).
  breakMeasure: TextMeasure = measure,
): PlacedLine[] {
  const widthOf = (piece: ChartToken[], pieceRepeat: number | undefined, indent: number) =>
    placedWidth(placeChords(piece, breakMeasure, pieceRepeat, indent), breakMeasure);
  // Most lines fit as they are: lay them out once.
  if (widthOf(tokens, repeat, 0) <= maxWidthPt) return [placeChords(tokens, measure, repeat)];

  const words: ChartToken[][] = [];
  tokens.forEach((tok, i) => {
    if (i === 0 || tok.isWordStart) words.push([tok]);
    else words[words.length - 1].push(tok);
  });
  if (words.length === 0) return [placeChords([], measure, repeat)];
  const n = words.length;

  // How far the words from..to-1 reach as one piece: the first piece at the margin, the rest
  // indented, the last with the repeat mark. Memoized, as the search below asks again and again.
  const widths = new Map<string, number>();
  const pieceWidth = (from: number, to: number) => {
    const id = `${from}:${to}`;
    if (!widths.has(id)) {
      widths.set(id, widthOf(words.slice(from, to).flat(), to === n ? repeat : undefined, from === 0 ? 0 : CONTINUATION_INDENT_PT));
    }
    return widths.get(id)!;
  };
  // A piece is allowed if it fits, or if it's a single word too wide for any line.
  const allowed = (from: number, to: number) => to - from === 1 || pieceWidth(from, to) <= maxWidthPt;
  // How badly a piece fills its line: its unused room, as a share of the line, squared, so two
  // half-full lines cost less than a full one and a nearly empty one.
  const cost = (from: number, to: number) => {
    const slack = Math.max(0, maxWidthPt - pieceWidth(from, to)) / maxWidthPt;
    if (to === n) return slack * slack;
    const bonus = startsMeasure(words[to]) ? BAR_BREAK_BONUS : endsPhrase(words[to - 1]) ? PUNCTUATION_BREAK_BONUS : 0;
    return slack * slack - bonus;
  };

  // best[k][j]: the cheapest way to set the first j words as k pieces, and where its last piece
  // starts. The fewest pieces that can hold the line is the answer; among ways to break it into
  // that many, the cheapest.
  type Step = { cost: number; from: number } | null;
  const best: Step[][] = [[{ cost: 0, from: 0 }, ...Array<Step>(n).fill(null)]];
  for (let k = 1; k <= n; k++) {
    const row: Step[] = Array<Step>(n + 1).fill(null);
    for (let j = k; j <= n; j++) {
      for (let i = k - 1; i < j; i++) {
        const prev = best[k - 1][i];
        if (!prev || !allowed(i, j)) continue;
        const total = prev.cost + cost(i, j);
        if (!row[j] || total < row[j]!.cost) row[j] = { cost: total, from: i };
      }
    }
    best.push(row);
    if (row[n]) break;
  }

  const pieces: [number, number][] = [];
  for (let k = best.length - 1, j = n; k > 0; k--) {
    const from = best[k][j]!.from;
    pieces.unshift([from, j]);
    j = from;
  }
  return pieces.map(([from, to], i) =>
    placeChords(words.slice(from, to).flat(), measure, to === n ? repeat : undefined, i === 0 ? 0 : CONTINUATION_INDENT_PT),
  );
}
