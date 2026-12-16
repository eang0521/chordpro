import type { ArrangementEntry, Block, Chord, KeyName, SyllableToken } from '../types';
import type { BlockMap } from './arrangement';
import { isKeyChange, keyShiftBefore } from './arrangement';
import { makeId } from './id';
import { diatonicChord, isMinorKey, transposeKey } from './musicTheory';

/** How a tag ends: as the lines were written, or on another chord every time but the last. */
export type TagEnding = 'as-written' | 'six' | 'four' | 'flat-six';

export interface TagOptions {
  /** The section whose last lines are repeated, by its place in the arrangement. */
  sourceAt: number;
  /** How many of its last lines. */
  lines: number;
  /** How many times the tag is sung (2+ for an ending that resolves the last time). */
  times: number;
  /** Where the tag goes in the arrangement, for the key it's played in. */
  insertAt: number;
  ending: TagEnding;
}

/** A section's lines: its syllables split where each line starts. */
export function linesOf(block: Block): SyllableToken[][] {
  const lines: SyllableToken[][] = [];
  block.syllables.forEach((tok, i) => {
    if (i === 0 || tok.isLineStart) lines.push([]);
    lines[lines.length - 1].push(tok);
  });
  return lines;
}

/** Lines with words in them (not a line of chords only, such as a turnaround). */
export function lyricLineCount(block: Block): number {
  return linesOf(block).filter((line) => line.some((t) => !t.isChordSlot && t.text.trim())).length;
}

/** The chord a tag ends on in place of the written one, in the key it's played in. */
export function endingChord(ending: Exclude<TagEnding, 'as-written'>, key: KeyName): Chord {
  if (ending === 'four') return diatonicChord(4, key);
  // In a minor key the "deceptive" 6 is already the major six (VI), the same as the flat six.
  if (ending === 'flat-six' && !isMinorKey(key)) return { root: { degree: 6, accidental: -1 }, suffix: '' };
  return diatonicChord(6, key);
}

/** The key played at a place in the arrangement, after any key changes before it. */
export function keyAt(songKey: KeyName, arrangement: ArrangementEntry[], at: number): KeyName {
  return transposeKey(songKey, keyShiftBefore(arrangement, at));
}

/** The section a new tag repeats by default: the last one before where it's added. */
export function defaultTagSource(arrangement: ArrangementEntry[], at: number): number | null {
  for (let i = Math.min(at, arrangement.length) - 1; i >= 0; i--) if (!isKeyChange(arrangement[i])) return i;
  return null;
}

/**
 * A new "Tag" section: the last lines of a section copied, chords and all. With an ending other
 * than as written, the tag's last chord becomes that chord, and the written one is kept as its
 * "last time" chord, so the chart reads "Am (last time C)".
 */
export function makeTag(blocks: BlockMap, arrangement: ArrangementEntry[], songKey: KeyName, options: TagOptions): Block | null {
  const entry = arrangement[options.sourceAt];
  if (entry === undefined || isKeyChange(entry)) return null;
  const source = blocks[entry];
  if (!source) return null;
  const lines = linesOf(source);
  // Count back over lines with words; a chord-only line at the very end (a turnaround) comes too.
  let from = lines.length;
  let counted = 0;
  while (from > 0 && counted < options.lines) {
    from--;
    if (lines[from].some((t) => !t.isChordSlot && t.text.trim())) counted++;
  }
  const picked = lines.slice(from);
  if (picked.length === 0) return null;

  const id = makeId();
  const syllables: SyllableToken[] = picked.flat().map((tok, i) => {
    const { keyShift: _shift, keyChange: _change, ...rest } = tok;
    const copy: SyllableToken = { ...rest, id: makeId(), blockId: id, localIndex: i, ...(i === 0 ? { isLineStart: true } : {}) };
    if (i === 0) delete copy.gapBefore;
    delete copy.lastTimeChord;
    return copy;
  });

  if (options.ending !== 'as-written') {
    // The tag's last chord is the one it resolves on.
    const last = [...syllables].reverse().find((t) => t.chord);
    if (last?.chord) {
      const key = keyAt(songKey, arrangement, options.insertAt);
      const written = last.chord;
      last.chord = endingChord(options.ending, key);
      if (options.times > 1) last.lastTimeChord = written;
    }
  }

  return {
    id,
    type: 'other',
    label: 'Tag',
    ...(options.times > 1 ? { repeat: options.times } : {}),
    syllables,
  };
}
