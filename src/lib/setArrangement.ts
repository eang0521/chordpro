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
  /** Each chorus written out only the first time it's sung; later times print as a one-line cue. */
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

/** True for the block id of a chorus's cue (see withChorusOnce). */
export function isCueId(id: ArrangementEntry): boolean {
  return typeof id === 'string' && id.endsWith(CUE_SUFFIX);
}

/** A chorus's later times as a cue: its first line of words, no chords, ending "…". Null for one
 * with no words (all chords), which is printed in full every time instead. */
function cueFor(block: Block): Block | null {
  const firstLine: SyllableToken[] = [];
  for (const [i, s] of block.syllables.entries()) {
    if (i > 0 && s.isLineStart) break;
    if (!s.isChordSlot) firstLine.push(s);
  }
  if (!firstLine.some((s) => s.text.trim())) return null;
  const cueId = `${block.id}${CUE_SUFFIX}`;
  const tokens: SyllableToken[] = firstLine.map((s, i) => ({
    id: `${s.id}${CUE_SUFFIX}`,
    text: s.text,
    isWordStart: s.isWordStart,
    isLineStart: i === 0,
    chord: null,
    blockId: cueId,
    localIndex: i,
  }));
  const last = tokens[tokens.length - 1];
  tokens[tokens.length - 1] = { ...last, text: `${last.text.replace(/[\s,.;:!?—–-]+$/, '')}…` };
  const { repeat: _repeat, ...rest } = block;
  return { ...rest, id: cueId, syllables: tokens };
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

/** Every chorus written out the first time only: each later time is its cue (see cueFor). A
 * chorus counts as sung before if the same section, or one with the same words, came earlier;
 * one with different words (a last chorus that changes) is written out. */
export function withChorusOnce(blocks: BlockMap, arrangement: ArrangementEntry[]): { blocks: BlockMap; arrangement: ArrangementEntry[] } {
  const seen = new Set<string>();
  const extra: BlockMap = {};
  const next = arrangement.map((entry) => {
    if (isKeyChange(entry)) return entry;
    const block = blocks[entry];
    if (!block || block.type !== 'chorus') return entry;
    const words = wordsOf(block);
    if (!seen.has(words)) {
      seen.add(words);
      return entry;
    }
    const cue = extra[`${entry}${CUE_SUFFIX}`] ?? cueFor(block);
    if (!cue) return entry;
    extra[cue.id] = cue;
    return cue.id;
  });
  return { blocks: { ...blocks, ...extra }, arrangement: next };
}

/** A song's blocks and arrangement as the set plays them. */
export function playedInSet(blocks: BlockMap, songArrangement: ArrangementEntry[], entry: EntryArrangement): { blocks: BlockMap; arrangement: ArrangementEntry[] } {
  const arrangement = arrangementInSet(blocks, songArrangement, entry.arrangement);
  return entry.chorusOnce ? withChorusOnce(blocks, arrangement) : { blocks, arrangement };
}
