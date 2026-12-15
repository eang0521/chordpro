import type { ArrangementEntry, KeyName } from '../types';
import type { BlockMap } from './arrangement';
import { carryOverBlocks, carryOverWordGroups, type CarryOverReport } from './carryOver';
import { lyricStepsFromBlocks } from './chordproLyrics';
import type { SongDocument } from './songDocument';
import { parseLyricsToWordGroups, wordGroupsToBlocks, type WordGroup } from './syllables';

/**
 * Steps 1 and 2 and the chart are kept in step with each other, so a song never has lyrics
 * on step 1 that its chart doesn't (or the other way round), whichever one was edited.
 */

/** The chart and syllables as step 1 opened: each edit there is carried over from these, so a
 * word deleted and typed back while editing gets its chords back. */
export interface LyricsBase {
  blocks: BlockMap;
  arrangement: ArrangementEntry[];
  wordGroups: WordGroup[];
}

/** Step 1's lyrics, edited: the syllables, sections and chart that go with them now. */
export function chartFromLyrics(
  base: LyricsBase,
  lyrics: string,
  key: KeyName,
): { patch: Pick<SongDocument, 'lyrics' | 'wordGroups' | 'sections' | 'blocks' | 'arrangement'>; report: CarryOverReport | null } {
  const { groups, sections } = parseLyricsToWordGroups(lyrics);
  // Unchanged words keep their syllable splits, and so the chords on them (see carryOverBlocks).
  const wordGroups = carryOverWordGroups(base.wordGroups, groups);
  const built = wordGroupsToBlocks(wordGroups, sections, key);
  const carried = carryOverBlocks(base.blocks, base.arrangement, built.blocks, built.arrangement, { old: base.wordGroups, next: wordGroups });
  return {
    patch: {
      lyrics,
      wordGroups,
      sections,
      blocks: Object.fromEntries(carried.blocks.map((b) => [b.id, b])),
      arrangement: carried.arrangement,
    },
    report: carried.report,
  };
}

/** What a song's lyrics say, as its chart would have them: words, lines, blank lines and
 * headings, each section once (a chorus typed after every verse is still one chorus), and not
 * how they were typed ("VERSE 1:" or "Verse 1"). */
function lyricsSignature(lyrics: string, key: KeyName): string {
  const { groups, sections } = parseLyricsToWordGroups(lyrics);
  const built = wordGroupsToBlocks(groups, sections, key);
  return chartSignature(Object.fromEntries(built.blocks.map((b) => [b.id, b])), built.arrangement, key);
}

function chartSignature(blocks: BlockMap, arrangement: ArrangementEntry[], key: KeyName): string {
  const { wordGroups, sections } = lyricStepsFromBlocks(blocks, arrangement, key);
  const words = wordGroups.map((g) => `${g.lineIndex}${g.gapBefore ? '+' : ''}:${g.syllables.join('').toLowerCase()}`);
  const heads = sections.map((s) => `${s.beforeLineIndex}:${s.label.toLowerCase().replace(/[\s:.]+$/, '')}`);
  return `${words.join(' ')}|${heads.join(' ')}`;
}

/**
 * The song with steps 1 and 2 brought up to date with its chart: a blank line added on the
 * chords step, a section renamed, or a key change shows in the lyrics too. Only when the lyrics
 * would read differently, so placing chords leaves them as they were typed. Not while step 1 or
 * 2 is open, since those screens are what's being edited there.
 */
export function withLyricsFromChart(doc: SongDocument): SongDocument {
  if (doc.step === 'input' || doc.step === 'edit-syllables' || doc.arrangement.length === 0) return doc;
  if (chartSignature(doc.blocks, doc.arrangement, doc.key) === lyricsSignature(doc.lyrics, doc.key)) return doc;
  const derived = lyricStepsFromBlocks(doc.blocks, doc.arrangement, doc.key);
  return {
    ...doc,
    lyrics: derived.lyrics,
    // Words split further on the chart for a chord keep step 2's split there.
    wordGroups: carryOverWordGroups(doc.wordGroups, derived.wordGroups),
    sections: derived.sections,
  };
}
