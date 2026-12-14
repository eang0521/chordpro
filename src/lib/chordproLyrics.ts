import type { ArrangementEntry, Block, KeyName } from '../types';
import type { BlockMap } from './arrangement';
import { isKeyChange } from './arrangement';
import { transposeKey } from './musicTheory';
import { detectSectionHeader, type Section, type WordGroup } from './syllables';
import { makeId } from './id';

/**
 * What steps 1 and 2 would hold for a song built some other way (imported from ChordPro): its
 * plain lyrics with section headings, the syllable splits of every word, and the headings, all
 * taken from the song's sections. Going back to those steps then shows ordinary lyrics and
 * syllables instead of the ChordPro text, and moving on again keeps the chords (see carryOver).
 *
 * Each section is written once, in the order it first plays; key changes become "Key change to D"
 * lines. Chord-only lines aren't lyrics, so they're left out (the chords on them are kept anyway).
 */
export function lyricStepsFromBlocks(
  blocks: BlockMap,
  arrangement: ArrangementEntry[],
  songKey: KeyName,
): { lyrics: string; wordGroups: WordGroup[]; sections: Section[] } {
  const text: string[] = [];
  const wordGroups: WordGroup[] = [];
  const sections: Section[] = [];
  let lineIndex = 0;
  const seen = new Set<string>();

  const blankLine = () => {
    if (text.length > 0 && text[text.length - 1] !== '') text.push('');
  };

  arrangement.forEach((entry) => {
    if (isKeyChange(entry)) {
      const to = transposeKey(songKey, entry.semitones);
      const label = `Key change to ${to}`;
      blankLine();
      text.push(label);
      sections.push({ type: 'other', label, beforeLineIndex: lineIndex, keyChange: { to } });
      return;
    }
    const block: Block | undefined = blocks[entry];
    if (!block || seen.has(block.id)) return;
    seen.add(block.id);

    blankLine();
    const label = block.label.trim();
    if (label) {
      // On its own line, a heading the lyrics step wouldn't recognize ("Capo 2") would read as a
      // lyric if the lyrics were resubmitted, so only real headings go in the text. The section
      // keeps its label on the syllables step either way.
      if (detectSectionHeader(label)) text.push(label);
      sections.push({ type: block.type, label, beforeLineIndex: lineIndex });
    }

    // Lines of the section, as words of syllables. Pieces of a syllable split by chords inside it
    // ("Glo[C#]o") stay separate syllables, so the chords keep their places.
    let gapPending = false;
    let words: string[][] = [];
    const endLine = () => {
      if (words.length === 0) return;
      if (gapPending) text.push('');
      text.push(words.map((w) => w.join('')).join(' '));
      words.forEach((syllables, w) => {
        wordGroups.push({ id: makeId(), lineIndex, syllables, ...(w === 0 && gapPending ? { gapBefore: true } : {}) });
      });
      lineIndex += 1;
      words = [];
      gapPending = false;
    };
    block.syllables.forEach((tok) => {
      if (tok.isLineStart) {
        endLine();
        if (tok.gapBefore) gapPending = true;
      }
      if (tok.isChordSlot || !tok.text) return;
      if (tok.isWordStart || words.length === 0) words.push([tok.text]);
      else words[words.length - 1].push(tok.text);
    });
    endLine();
  });

  return { lyrics: text.join('\n'), wordGroups, sections };
}
