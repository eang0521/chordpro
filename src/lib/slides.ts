import type { ArrangementEntry, Block, SectionSlideEdit, SongCredits, SongSlideEdits } from '../types';
import type { BlockMap } from './arrangement';
import { creditLines } from './credits';
import { lyricLines } from './lyricsText';
import { shownSectionName } from './sectionNames';

/** The most lyric lines one slide holds. */
export const MAX_SLIDE_LINES = 4;

/** One slide, as the room sees it. */
export type Slide =
  | { kind: 'title'; key: string; song: number; title: string; credits: string[] }
  | {
      kind: 'lyrics';
      key: string;
      song: number;
      /** The section it's from ("Verse 1", "Chorus"), for the operator's list. */
      section: string;
      /** Which time through a section it's from, counting from 0 in its song: slides of one
       * section sung once share it. */
      group: number;
      lines: string[];
    }
  /** The screen dark, between songs. */
  | { kind: 'blank'; key: string; song: number };

/** A song to make slides of: its sections, in the order they're sung, repeats included. */
export interface SlideSong {
  title: string;
  blocks: BlockMap;
  arrangement: ArrangementEntry[];
  credits?: SongCredits;
  /** Its slides as edited for a set, as reflow text (see parseReflow); unset for the slides made
   * from its words. */
  customSlides?: string;
  /** Sections whose slides were edited on the song's page, by block id: used wherever the section
   * is sung, unless `customSlides` replaces the lot. */
  sectionEdits?: SongSlideEdits;
  /** Its place in the set, for saving an edit to its slides. */
  entry?: number;
}

/** A lyric line as it goes on a slide: all capitals, without commas or periods (or the other
 * marks that end a phrase: semicolons, colons, ellipses). */
export function slideLine(line: string): string {
  return line
    .replace(/[.,;:…]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/**
 * How many lines go on each slide, for a part of a section `count` lines long: as few slides as
 * hold it, as evenly filled as they can be. An even count is split between pairs of lines (a
 * six-line verse goes 4 + 2, not 3 + 3), so a rhyming couplet stays on one slide.
 */
export function slideSizes(count: number, max = MAX_SLIDE_LINES): number[] {
  if (count <= 0) return [];
  if (count <= max) return [count];
  const unit = count % 2 === 0 && max % 2 === 0 ? 2 : 1;
  const units = count / unit;
  const perSlide = max / unit;
  const slides = Math.ceil(units / perSlide);
  const base = Math.floor(units / slides);
  const extra = units % slides;
  return Array.from({ length: slides }, (_, i) => (base + (i < extra ? 1 : 0)) * unit);
}

/** Lyrics are this size on every slide, in points on a 1920 × 1080 slide (as ProPresenter
 * measures them), and scaled with the screen. */
export const SLIDE_FONT_PT = 90;
/** A song's title on its title slide, and the writers and copyright under it. */
export const SLIDE_TITLE_PT = 110;
export const SLIDE_CREDIT_PT = 30;
export const SLIDE_WIDTH = 1920;
export const SLIDE_HEIGHT = 1080;

/** A size in points as CSS for a slide (a size container): its share of a 1080-high slide, or of a
 * 1920-wide one on a squarer screen (4:3), whichever is smaller. */
export function slideFontSize(pt: number): string {
  return `min(${((pt / SLIDE_HEIGHT) * 100).toFixed(3)}cqh, ${((pt / SLIDE_WIDTH) * 100).toFixed(3)}cqw)`;
}

/** Longer than this (in letters), a lyric line is shown as two: as many capitals as fit across 92%
 * of the slide at SLIDE_FONT_PT (at 0.6 of the size each, letters and spaces on average: real
 * lines come out about 0.55, so a line of wide letters still fits; one that doesn't wraps). */
export const MAX_SLIDE_LINE_LENGTH = Math.floor((SLIDE_WIDTH * 0.92) / (SLIDE_FONT_PT * 0.6));

/**
 * A lyric line as the lines a slide shows: as it is, or a long one ("Come, thou long expected
 * Jesus, born to set thy people free") in two, at the comma (or semicolon) nearest its middle, or
 * else the space nearest it. Each half is split again if it's still too long.
 */
export function splitLongLine(line: string, max = MAX_SLIDE_LINE_LENGTH): string[] {
  const text = line.trim();
  if (slideLine(text).length <= max) return [text];
  const middle = text.length / 2;
  const nearest = (pattern: RegExp) => {
    let best = -1;
    for (const m of text.matchAll(pattern)) {
      const at = m.index + m[0].length;
      // Neither half a scrap of a word or two.
      if (at < text.length * 0.25 || at > text.length * 0.75) continue;
      if (best < 0 || Math.abs(at - middle) < Math.abs(best - middle)) best = at;
    }
    return best;
  };
  let at = nearest(/[,;:]\s+/g);
  if (at < 0) at = nearest(/\s+/g);
  if (at < 0) return [text];
  return [...splitLongLine(text.slice(0, at), max), ...splitLongLine(text.slice(at), max)];
}

/**
 * Lyric lines, each as the one or more lines it shows as, onto as few slides as hold them, as evenly
 * as they can be: a line split in two always has both halves on one slide.
 */
function packLines(groups: string[][], max = MAX_SLIDE_LINES): string[][] {
  const total = groups.reduce((n, g) => n + g.length, 0);
  if (total === 0) return [];
  // No line split: pairs of lines stay together (see slideSizes).
  if (groups.every((g) => g.length === 1)) {
    const lines = groups.flat();
    let at = 0;
    return slideSizes(lines.length, max).map((size) => lines.slice(at, (at += size)));
  }
  const pack = (cap: number) => {
    const slides: string[][] = [];
    for (const group of groups) {
      const last = slides[slides.length - 1];
      if (last && last.length + group.length <= cap) last.push(...group);
      else slides.push([...group]);
    }
    return slides;
  };
  const biggest = Math.max(...groups.map((g) => g.length));
  for (let count = Math.ceil(total / max); count <= groups.length; count++) {
    // The smallest slide size that fits them on this many slides, for slides as even as can be.
    for (let cap = Math.max(Math.ceil(total / count), Math.min(biggest, max)); cap <= max; cap++) {
      const slides = pack(cap);
      if (slides.length <= count) return slides;
    }
  }
  return pack(max);
}

/** A section's lines in slide-sized pieces: each part (split by a blank line) starts a new slide. */
function sectionSlides(lines: string[]): string[][] {
  const parts: string[][][] = [[]];
  for (const line of lines) {
    if (line === '') parts.push([]);
    else {
      const shown = splitLongLine(line).map(slideLine).filter(Boolean);
      if (shown.length) parts[parts.length - 1].push(shown);
    }
  }
  return parts.flatMap((groups) => packLines(groups));
}

/** A section's words, as an edit to its slides remembers them (see SectionSlideEdit). */
function sectionWords(block: Block): string {
  return lyricLines(block).join('\n');
}

/** A section's slides as text: each line as shown, a blank line between slides. */
function piecesText(pieces: string[][]): string {
  return pieces.map((lines) => lines.join('\n')).join('\n\n');
}

/** Slides typed as text: a blank line starts a new one, and lines are shown as typed (all capitals,
 * without commas or periods), never split or moved. */
function piecesOf(text: string): string[][] {
  const pieces: string[][] = [[]];
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) pieces.push([]);
    else {
      const line = slideLine(raw);
      if (line) pieces[pieces.length - 1].push(line);
    }
  }
  return pieces.filter((p) => p.length > 0);
}

/** A section's slides, made from its words, as text to edit. */
export function madeSectionText(block: Block): string {
  return piecesText(sectionSlides(lyricLines(block)));
}

/** Whether a section's slides are edited: 'stale' when its words have changed since, so the edit is
 * let go of and its slides are made from its words again. */
export function sectionEditState(block: Block, edits?: SongSlideEdits): 'none' | 'edited' | 'stale' {
  const edit = edits?.[block.id];
  if (!edit) return 'none';
  return edit.from === sectionWords(block) ? 'edited' : 'stale';
}

/** A section's slides: as edited, unless its words have changed since, or made from its words. */
function sectionPieces(block: Block, edits?: SongSlideEdits): string[][] {
  const edit = edits?.[block.id];
  if (edit && edit.from === sectionWords(block)) return piecesOf(edit.text);
  return sectionSlides(lyricLines(block));
}

/** An edit to a section's slides, typed as `text`: undefined when that's just the slides made
 * from its words. */
export function sectionEdit(block: Block, text: string): SectionSlideEdit | undefined {
  return text === madeSectionText(block) ? undefined : { text, from: sectionWords(block) };
}

/** A song's edits with one section's changed (undefined: back to the slides made from its words),
 * or undefined once none are left. */
export function withSectionEdit(edits: SongSlideEdits | undefined, blockId: string, edit: SectionSlideEdit | undefined): SongSlideEdits | undefined {
  const { [blockId]: _old, ...rest } = edits ?? {};
  const next = edit ? { ...rest, [blockId]: edit } : rest;
  return Object.keys(next).length ? next : undefined;
}

/** The sections of a song with words, each once, in the order they're first sung. */
export function songSections(song: Pick<SlideSong, 'blocks' | 'arrangement'>): Block[] {
  const seen = new Set<string>();
  const sections: Block[] = [];
  for (const entry of song.arrangement) {
    if (typeof entry !== 'string' || seen.has(entry)) continue;
    seen.add(entry);
    const block = song.blocks[entry];
    if (block && lyricLines(block).some((l) => l.trim())) sections.push(block);
  }
  return sections;
}

/** A section's slides as edited text, shown as slides (for previews). */
export function sectionPreview(block: Block, text: string, songIndex = 0): LyricSlide[] {
  return piecesOf(text).map((lines, i) => ({ kind: 'lyrics', key: `${songIndex}-${block.id}-${i}`, song: songIndex, section: shownSectionName(block.label), group: 0, lines }));
}

/**
 * One song's slides: its title, then every section with words in the order it's sung, each time
 * it's sung (a section played twice in a row gets its slides twice), then a blank slide. Sections
 * with no words (an intro, a turn) have none.
 */
export function songSlides(song: SlideSong, songIndex = 0): Slide[] {
  return [
    { kind: 'title', key: `${songIndex}-title`, song: songIndex, title: song.title.trim() || 'Untitled', credits: creditLines(song.credits) },
    ...(song.customSlides !== undefined ? parseReflow(song.customSlides, songIndex) : lyricSlides(song, songIndex)),
    { kind: 'blank', key: `${songIndex}-blank`, song: songIndex },
  ];
}

type LyricSlide = Extract<Slide, { kind: 'lyrics' }>;

/** The lyric slides made from a song's words: every section with words in the order it's sung,
 * each time it's sung (a section played twice in a row twice). Sections with no words (an intro,
 * a turn) have none. */
function lyricSlides(song: SlideSong, songIndex: number): LyricSlide[] {
  const slides: LyricSlide[] = [];
  let group = 0;
  song.arrangement.forEach((entry, occurrence) => {
    if (typeof entry !== 'string') return; // a key change
    const block = song.blocks[entry];
    if (!block) return;
    const pieces = sectionPieces(block, song.sectionEdits);
    if (pieces.length === 0) return;
    const times = Math.max(1, block.repeat ?? 1);
    for (let time = 0; time < times; time++, group++) {
      pieces.forEach((lines, i) =>
        slides.push({ kind: 'lyrics', key: `${songIndex}-${occurrence}-${time}-${i}`, song: songIndex, section: shownSectionName(block.label), group, lines }),
      );
    }
  });
  return slides;
}

/**
 * A song's lyric slides as text to edit, the way ProPresenter's reflow editor shows them: each
 * section starts with its name in brackets ("[Chorus]"), and a blank line starts a new slide.
 */
export function reflowText(song: SlideSong): string {
  const out: string[] = [];
  let group = -1;
  for (const slide of lyricSlides(song, 0)) {
    if (out.length) out.push('');
    if (slide.group !== group) {
      group = slide.group;
      if (slide.section) out.push(`[${slide.section}]`);
    }
    out.push(...slide.lines);
  }
  return out.join('\n');
}

/** A line of reflow text naming a section: "[Verse 1]". */
const SECTION_LINE = /^\s*\[(.*)\]\s*$/;

/**
 * Reflow text (see reflowText) as slides: a blank line, or a section's name in brackets, starts a
 * new slide. Lines are shown as every slide shows them (all capitals, no commas or periods), and
 * as typed otherwise: they aren't split or moved, so each slide is just as it was written.
 */
export function parseReflow(text: string, songIndex = 0): LyricSlide[] {
  const slides: LyricSlide[] = [];
  let section = '';
  let group = -1;
  let lines: string[] = [];
  const flush = () => {
    if (lines.length) {
      slides.push({ kind: 'lyrics', key: `${songIndex}-edited-${slides.length}`, song: songIndex, section, group: Math.max(group, 0), lines });
    }
    lines = [];
  };
  for (const raw of text.split(/\r?\n/)) {
    const named = SECTION_LINE.exec(raw);
    if (named) {
      flush();
      section = named[1].trim();
      group++;
    } else if (!raw.trim()) {
      flush();
    } else {
      const line = slideLine(raw);
      if (line) lines.push(line);
    }
  }
  flush();
  return slides;
}

/** What may not fit on an edited slide, for a note beside it; null when it's fine. */
export function slideWarning(slide: Slide): string | null {
  if (slide.kind !== 'lyrics') return null;
  // At SLIDE_FONT_PT, about 8 lines fill the screen top to bottom.
  if (slide.lines.length * SLIDE_FONT_PT * 1.25 > SLIDE_HEIGHT * 0.95) return `${slide.lines.length} lines: won't fit`;
  if (slide.lines.length > MAX_SLIDE_LINES) return `${slide.lines.length} lines: crowded`;
  if (slide.lines.some((l) => l.length > MAX_SLIDE_LINE_LENGTH)) return 'A line will wrap';
  return null;
}

/** A whole set's slides, song after song, a blank slide between each. */
export function setSlides(songs: SlideSong[]): Slide[] {
  return songs.flatMap((song, i) => songSlides(song, i));
}

