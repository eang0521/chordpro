import type { ArrangementEntry, SongCredits } from '../types';
import type { BlockMap } from './arrangement';
import { creditLines } from './credits';
import { lyricLines } from './lyricsText';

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
export const SLIDE_FONT_PT = 72;
export const SLIDE_WIDTH = 1920;
export const SLIDE_HEIGHT = 1080;

/** The lyric size as CSS for a slide (a size container): its share of a 1080-high slide, or of a
 * 1920-wide one on a squarer screen (4:3), whichever is smaller. */
export const SLIDE_FONT_SIZE = `min(${((SLIDE_FONT_PT / SLIDE_HEIGHT) * 100).toFixed(3)}cqh, ${((SLIDE_FONT_PT / SLIDE_WIDTH) * 100).toFixed(3)}cqw)`;

/** Longer than this (in letters), a lyric line is shown as two: as many capitals as fit across 92%
 * of the slide at SLIDE_FONT_PT (at 0.62 of the size each, letters and spaces on average, a little
 * wide for safety). */
export const MAX_SLIDE_LINE_LENGTH = Math.floor((SLIDE_WIDTH * 0.92) / (SLIDE_FONT_PT * 0.62));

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

/** A section's lines in slide-sized pieces: each part (split by a blank line) starts a new slide. */
function sectionSlides(lines: string[]): string[][] {
  const parts: string[][] = [[]];
  for (const line of lines) {
    if (line === '') parts.push([]);
    else parts[parts.length - 1].push(...splitLongLine(line).map(slideLine));
  }
  return parts.flatMap((part) => {
    const kept = part.filter(Boolean);
    let at = 0;
    return slideSizes(kept.length).map((size) => kept.slice(at, (at += size)));
  });
}

/**
 * One song's slides: its title, then every section with words in the order it's sung, each time
 * it's sung (a section played twice in a row gets its slides twice), then a blank slide. Sections
 * with no words (an intro, a turn) have none.
 */
export function songSlides(song: SlideSong, songIndex = 0): Slide[] {
  const slides: Slide[] = [
    { kind: 'title', key: `${songIndex}-title`, song: songIndex, title: song.title.trim() || 'Untitled', credits: creditLines(song.credits) },
  ];
  song.arrangement.forEach((entry, occurrence) => {
    if (typeof entry !== 'string') return; // a key change
    const block = song.blocks[entry];
    if (!block) return;
    const pieces = sectionSlides(lyricLines(block));
    const times = Math.max(1, block.repeat ?? 1);
    for (let time = 0; time < times; time++) {
      pieces.forEach((lines, i) =>
        slides.push({ kind: 'lyrics', key: `${songIndex}-${occurrence}-${time}-${i}`, song: songIndex, section: block.label.trim(), lines }),
      );
    }
  });
  slides.push({ kind: 'blank', key: `${songIndex}-blank`, song: songIndex });
  return slides;
}

/** A whole set's slides, song after song, a blank slide between each. */
export function setSlides(songs: SlideSong[]): Slide[] {
  return songs.flatMap((song, i) => songSlides(song, i));
}

