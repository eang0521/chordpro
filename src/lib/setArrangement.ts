import type { ArrangementEntry, Block } from '../types';
import type { BlockMap } from './arrangement';
import { blockIdsOf, isKeyChange } from './arrangement';

/**
 * A song's arrangement for one set, when it isn't the song's own: the song's sections in another
 * order, some played more often or left out, key changes moved. The song's sections themselves
 * (their lyrics and chords) always come from the song, so editing the song still shows in the set.
 */
export interface EntryArrangement {
  /** Block ids of the song (and key changes), in the order the set plays them. Unset: the song's own. */
  arrangement?: ArrangementEntry[];
  /** Each chorus and turn written out only the first time (later times left off the chart), or
   * false for every one each time. Unset: as the song has it (see
   * PrintOptions.repeatAll). */
  chorusOnce?: boolean;
}

/** A section sung only when a set's order has it (an extra short chorus, say): one named with
 * "(optional)" at the end, or starting with "Optional". The song's own page shows it, labelled so. */
export function isOptionalSection(block: Block): boolean {
  return /\(\s*optional\s*\)\s*$|^\s*optional\b/i.test(block.label);
}

/** The arrangement without its optional sections, as a set plays the song unless its own order
 * has them; all of it if those are all there is. */
export function withoutOptional(blocks: BlockMap, arrangement: ArrangementEntry[]): ArrangementEntry[] {
  const kept = arrangement.filter((e) => isKeyChange(e) || !blocks[e] || !isOptionalSection(blocks[e]));
  return blockIdsOf(kept).length > 0 ? kept : arrangement;
}

/** An arrangement as stored with a set entry, or undefined if it isn't one. */
export function readArrangement(value: unknown): ArrangementEntry[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const entries = value.filter(
    (e): e is ArrangementEntry =>
      typeof e === 'string' ||
      (typeof e === 'object' && e !== null && e.kind === 'keyChange' && typeof e.id === 'string' && Number.isInteger(e.semitones)),
  );
  return entries.length > 0 ? entries : undefined;
}

/** The set's arrangement for the song, without any section the song no longer has; the song's own
 * (less its optional sections) when the set has none (or none of its sections are left). */
export function arrangementInSet(blocks: BlockMap, songArrangement: ArrangementEntry[], custom: ArrangementEntry[] | undefined): ArrangementEntry[] {
  if (!custom) return withoutOptional(blocks, songArrangement);
  const kept = custom.filter((e) => isKeyChange(e) || !!blocks[e]);
  return blockIdsOf(kept).length > 0 ? kept : withoutOptional(blocks, songArrangement);
}

/** The song's sections in the order its own arrangement first plays them: what can go in a set's. */
export function songSections(blocks: BlockMap, songArrangement: ArrangementEntry[]): Block[] {
  return [...new Set(blockIdsOf(songArrangement))].map((id) => blocks[id]).filter((b): b is Block => !!b);
}

/** Sections of the song that the set's own arrangement leaves out (a section added to the song
 * since, say), for a note beside it. */
export function sectionsLeftOut(blocks: BlockMap, songArrangement: ArrangementEntry[], custom: ArrangementEntry[] | undefined): Block[] {
  if (!custom) return [];
  const used = new Set(blockIdsOf(arrangementInSet(blocks, songArrangement, custom)));
  // An optional section left out is just not sung, as it would be anyway.
  return songSections(blocks, songArrangement).filter((b) => !used.has(b.id) && !isOptionalSection(b));
}

/** A section's words, to tell when two choruses are the same one written out twice. */
function wordsOf(block: Block): string {
  return block.syllables
    .map((s) => (s.isWordStart ? ' ' : '') + s.text)
    .join('')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// Chords-only sections that are written out every time: the song's start and end.
const START_OR_END = /^(intro|outro|ending|end|tag|coda)\b/i;

/** Chords only, with no words: an intro, a turn, an interlude. */
function isChordsOnly(block: Block): boolean {
  return block.syllables.length > 0 && block.syllables.every((s) => s.isChordSlot || !s.text.trim());
}

/** A turn: a chords-only section between the others (one named "Intro/Turn" too), not the
 * song's intro or ending. */
function isTurn(block: Block): boolean {
  const label = block.label.trim();
  if (/turn|interlude|midtro|instrumental/i.test(label)) return true;
  return (isChordsOnly(block) || block.type === 'instrumental') && !START_OR_END.test(label);
}

/** Its chords, beats and bar lines: what makes two chords-only sections the same. */
function chordSignature(block: Block): string {
  return block.syllables.map((s) => `${s.bar ? '|' : ''}${s.chord ? JSON.stringify(s.chord) : s.beat ? '/' : '.'}`).join(' ');
}

/**
 * Every chorus and turn written out the first time only: later times are left off the chart, as
 * charts are usually written. A chorus counts as sung before if the same section, or one with the
 * same words, came earlier (one with different words, a last chorus that changes, is written out);
 * a turn, if one with the same name and chords did. Intros and endings are always written out.
 */
export function withChorusOnce(blocks: BlockMap, arrangement: ArrangementEntry[]): { blocks: BlockMap; arrangement: ArrangementEntry[] } {
  // Each chorus's words, and each chords-only section's name and chords, heard so far.
  const seen = new Set<string>();
  const next = arrangement.filter((entry) => {
    if (isKeyChange(entry)) return true;
    const block = blocks[entry];
    if (!block) return true;
    const chordsOnly = isChordsOnly(block) || block.type === 'instrumental';
    if (block.type !== 'chorus' && !chordsOnly) return true;
    // A turn repeats one with the same name (its number aside) and the same chords: a midtro with
    // the intro's chords is still its own section.
    const name = block.label.trim().toLowerCase().replace(/\s*\d+$/, '');
    const signature = chordsOnly ? `chords:${name}:${chordSignature(block)}` : `chorus:${wordsOf(block)}`;
    // An intro or ending is always written out.
    if (!seen.has(signature) || (chordsOnly && !isTurn(block))) {
      seen.add(signature);
      return true;
    }
    return false;
  });
  return { blocks, arrangement: next };
}

/** A song's blocks and arrangement as the set plays them. */
export function playedInSet(blocks: BlockMap, songArrangement: ArrangementEntry[], entry: EntryArrangement): { blocks: BlockMap; arrangement: ArrangementEntry[] } {
  const arrangement = arrangementInSet(blocks, songArrangement, entry.arrangement);
  return entry.chorusOnce ? withChorusOnce(blocks, arrangement) : { blocks, arrangement };
}
