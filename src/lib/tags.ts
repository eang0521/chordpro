import type { ArrangementEntry, Block, Chord, KeyName, SyllableToken } from '../types';
import type { BlockMap } from './arrangement';
import { isKeyChange, keyShiftBefore } from './arrangement';
import { makeId } from './id';
import { diatonicChord, isMinorKey, transposeKey } from './musicTheory';

/** How the section before a tag ends: as written, or on another chord (the deceptive 6, say),
 * which the tag then resolves. */
export type TagEnding = 'as-written' | 'six' | 'four' | 'flat-six';

export interface TagOptions {
  /** The section whose last lines are repeated, by its place in the arrangement. */
  sourceAt: number;
  /** How many of its last lines. */
  lines: number;
  /** How many times the tag is sung. */
  times: number;
  /** Where the tag goes in the arrangement, for the key it's played in. */
  insertAt: number;
  ending: TagEnding;
  /** Where in those lines the tag starts: a syllable's place in them (see tagLines), at a word
   * that needn't start a line. Unset: the first. */
  startAt?: number;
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

/** The last lines of the tag's section that it can repeat, `options.lines` of them with words (a
 * chord-only line at the very end, a turnaround, comes too), as lines of syllables. */
export function tagLines(blocks: BlockMap, arrangement: ArrangementEntry[], options: Pick<TagOptions, 'sourceAt' | 'lines'>): SyllableToken[][] {
  const entry = arrangement[options.sourceAt];
  if (entry === undefined || isKeyChange(entry)) return [];
  const source = blocks[entry];
  if (!source) return [];
  const lines = linesOf(source);
  // Count back over lines with words; a chord-only line at the very end (a turnaround) comes too.
  let from = lines.length;
  let counted = 0;
  while (from > 0 && counted < options.lines) {
    from--;
    if (lines[from].some((t) => !t.isChordSlot && t.text.trim())) counted++;
  }
  return lines.slice(from);
}

/**
 * A new "Tag" section: the last lines of a section copied, chords and all, from `startAt` on.
 * Started mid-line, its first word takes the chord already playing there. It ends as written:
 * another ending goes on the section before it (see tagLeadIn), which the tag resolves.
 */
export function makeTag(blocks: BlockMap, arrangement: ArrangementEntry[], options: TagOptions): Block | null {
  const all = tagLines(blocks, arrangement, options).flat();
  const startAt = Math.min(Math.max(0, options.startAt ?? 0), all.length - 1);
  const picked = all.slice(startAt);
  if (picked.length === 0) return null;
  // The chord sounding where it starts, when the tag starts between chords.
  const sounding = picked[0].chord ? null : [...all.slice(0, startAt)].reverse().find((t) => t.chord)?.chord;

  const id = makeId();
  const syllables: SyllableToken[] = picked.map((tok, i) => {
    const { keyShift: _shift, keyChange: _change, ...rest } = tok;
    const copy: SyllableToken = { ...rest, id: makeId(), blockId: id, localIndex: i, ...(i === 0 ? { isLineStart: true } : {}) };
    if (i === 0) {
      delete copy.gapBefore;
      copy.isWordStart = true;
      if (sounding) copy.chord = sounding;
    }
    delete copy.lastTimeChord;
    return copy;
  });

  return {
    id,
    type: 'other',
    label: 'Tag',
    ...(options.times > 1 ? { repeat: options.times } : {}),
    syllables,
  };
}

/** The section played right before a place in the arrangement, by its place, or null. */
function sectionBefore(arrangement: ArrangementEntry[], at: number): number | null {
  for (let i = Math.min(at, arrangement.length) - 1; i >= 0; i--) if (!isKeyChange(arrangement[i])) return i;
  return null;
}

/**
 * The section before a new tag, ending on the tag's ending chord in place of its last one: the
 * deceptive turn the tag then resolves. Played more than once, it keeps its written chord and
 * takes the new one as its "last time" chord ("C (last time Am)"), since only the time right
 * before the tag turns. Null for an ending as written, or with nothing before the tag.
 */
export function tagLeadIn(blocks: BlockMap, arrangement: ArrangementEntry[], songKey: KeyName, options: TagOptions): Block | null {
  if (options.ending === 'as-written') return null;
  const at = sectionBefore(arrangement, options.insertAt);
  if (at === null) return null;
  const block = blocks[arrangement[at] as string];
  if (!block) return null;
  const lastIndex = block.syllables.map((t) => !!t.chord).lastIndexOf(true);
  if (lastIndex < 0) return null;
  const turn = endingChord(options.ending, keyAt(songKey, arrangement, at));
  const plays = arrangement.filter((e) => e === block.id).length * Math.max(1, block.repeat ?? 1);
  const syllables = block.syllables.map((t, i) => {
    if (i !== lastIndex) return t;
    return plays > 1 ? { ...t, lastTimeChord: turn } : { ...t, chord: turn, lastTimeChord: undefined };
  });
  return { ...block, syllables };
}

/** The chord a section ends on, or null: what a tag after it turns away from. */
export function lastChordOf(block: Block | undefined): Chord | null {
  return block ? ([...block.syllables].reverse().find((t) => t.chord)?.chord ?? null) : null;
}

/** The section before a new tag (see tagLeadIn), if any. */
export function blockBeforeTag(blocks: BlockMap, arrangement: ArrangementEntry[], insertAt: number): Block | undefined {
  const at = sectionBefore(arrangement, insertAt);
  return at === null ? undefined : blocks[arrangement[at] as string];
}
