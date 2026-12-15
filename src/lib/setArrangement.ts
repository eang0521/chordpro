import type { ArrangementEntry, Block, SyllableToken } from '../types';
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
  /** Each chorus and turn written out only the first time (a later chorus a one-line cue, a later
   * turn left out), or false for every one in full. Unset: as the song has it (see
   * PrintOptions.repeatAll). */
  chorusOnce?: boolean;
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
 * when the set has none (or none of its sections are left). */
export function arrangementInSet(blocks: BlockMap, songArrangement: ArrangementEntry[], custom: ArrangementEntry[] | undefined): ArrangementEntry[] {
  if (!custom) return songArrangement;
  const kept = custom.filter((e) => isKeyChange(e) || !!blocks[e]);
  return blockIdsOf(kept).length > 0 ? kept : songArrangement;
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
  return songSections(blocks, songArrangement).filter((b) => !used.has(b.id));
}

const CUE_SUFFIX = '~cue';

/** The section a chorus's cue stands for (see withChorusOnce); anything else as it is. */
export function fromCue(entry: ArrangementEntry): ArrangementEntry {
  return isCueId(entry) && typeof entry === 'string' ? entry.slice(0, -CUE_SUFFIX.length) : entry;
}

/** True for the block id of a chorus's cue (see withChorusOnce). */
export function isCueId(id: ArrangementEntry): boolean {
  return typeof id === 'string' && id.endsWith(CUE_SUFFIX);
}

/** One cue line of plain words, no chords: what a chorus or turn prints its later times. */
function cueBlock(block: Block, words: { text: string; isWordStart: boolean }[], keepRepeat: boolean): Block {
  const cueId = `${block.id}${CUE_SUFFIX}`;
  const syllables: SyllableToken[] = words.map((w, i) => ({
    id: `${block.id}-${i}${CUE_SUFFIX}`,
    text: w.text,
    isWordStart: w.isWordStart,
    isLineStart: i === 0,
    chord: null,
    blockId: cueId,
    localIndex: i,
  }));
  const { repeat, ...rest } = block;
  return { ...rest, ...(keepRepeat && repeat ? { repeat } : {}), id: cueId, syllables };
}

/** A chorus's later times: its first line of words, ending "…". Null for one with no words. */
function chorusCue(block: Block): Block | null {
  const firstLine: SyllableToken[] = [];
  for (const [i, s] of block.syllables.entries()) {
    if (i > 0 && s.isLineStart) break;
    if (!s.isChordSlot) firstLine.push(s);
  }
  if (!firstLine.some((s) => s.text.trim())) return null;
  const words = firstLine.map((s) => ({ text: s.text, isWordStart: s.isWordStart }));
  const last = words[words.length - 1];
  words[words.length - 1] = { ...last, text: `${last.text.replace(/[\s,.;:!?—–-]+$/, '')}…` };
  return cueBlock(block, words, false);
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
 * Every chorus and turn written out the first time only: a later chorus is a one-line cue, and a
 * later turn is left out (as charts are usually written).
 * A chorus counts as sung before if the same section, or one with the same words, came earlier
 * (one with different words, a last chorus that changes, is written out); a turn, if one with the
 * same name and chords did. Intros and endings are always written out.
 */
export function withChorusOnce(blocks: BlockMap, arrangement: ArrangementEntry[]): { blocks: BlockMap; arrangement: ArrangementEntry[] } {
  // Each chorus's words, and each chords-only section's chords, heard so far.
  const seen = new Set<string>();
  const extra: BlockMap = {};
  const next = arrangement.map((entry) => {
    if (isKeyChange(entry)) return entry;
    const block = blocks[entry];
    if (!block) return entry;
    const chordsOnly = isChordsOnly(block) || block.type === 'instrumental';
    if (block.type !== 'chorus' && !chordsOnly) return entry;
    // A turn repeats one with the same name (its number aside) and the same chords: a midtro with
    // the intro's chords is still its own section.
    const name = block.label.trim().toLowerCase().replace(/\s*\d+$/, '');
    const signature = chordsOnly ? `chords:${name}:${chordSignature(block)}` : `chorus:${wordsOf(block)}`;
    // An intro or ending is always written out.
    if (!seen.has(signature) || (chordsOnly && !isTurn(block))) {
      seen.add(signature);
      return entry;
    }
    // A turn heard before is just left out; a chorus is a cue, so the order still reads.
    if (chordsOnly) return null;
    const cue = extra[`${entry}${CUE_SUFFIX}`] ?? chorusCue(block);
    if (!cue) return entry;
    extra[cue.id] = cue;
    return cue.id;
  });
  return { blocks: { ...blocks, ...extra }, arrangement: next.filter((e): e is ArrangementEntry => e !== null) };
}

/** A song's blocks and arrangement as the set plays them. */
export function playedInSet(blocks: BlockMap, songArrangement: ArrangementEntry[], entry: EntryArrangement): { blocks: BlockMap; arrangement: ArrangementEntry[] } {
  const arrangement = arrangementInSet(blocks, songArrangement, entry.arrangement);
  return entry.chorusOnce ? withChorusOnce(blocks, arrangement) : { blocks, arrangement };
}
