import type { Song } from '../types';
import { formatChord, transposeKey } from './musicTheory';
import { BEAT_MARK, lastTimeNote, withParen } from './chordSlots';

type WrappedSectionType = 'verse' | 'chorus' | 'bridge' | 'instrumental';

/** ChordPro's standard credit directives. Words and music by the same people sets both. */
function creditDirectives(song: Song): string[] {
  const c = song.credits;
  if (!c) return [];
  const words = c.wordsBy.trim();
  const music = c.separateMusic ? c.musicBy.trim() : words;
  const copyright = c.copyright.trim();
  const custom = c.useCustomWriters ? c.customWriters?.trim() : '';
  return [
    ...(words ? [`{lyricist: ${words}}`] : []),
    ...(music ? [`{composer: ${music}}`] : []),
    // Custom wording for the credit line ("Original words by ..."), kept as written.
    ...(custom ? [`{meta: writers ${custom}}`] : []),
    ...(copyright ? [`{copyright: ${copyright}}`] : []),
  ];
}

export function songToChordPro(song: Song): string {
  const lines: string[] = [`{title: ${song.title || 'Untitled'}}`, `{key: ${song.key}}`, ...creditDirectives(song), ''];

  let currentLine = '';
  let openSection: WrappedSectionType | null = null;
  let repeat = 1;
  // What was last written on the line, for a chord between two parts of one word: "glori-" then
  // "[B]", then " fy", so it's read back as one word ("[E]glori- [B] fy").
  let last: 'lyric' | 'slot-in-word' | 'other' = 'other';

  /** A chord slot partway through a word: lyrics of the same word before and after it on the line. */
  function insideWord(i: number): boolean {
    const syls = song.syllables;
    let k = i + 1;
    while (k < syls.length && syls[k].isChordSlot && !syls[k].isLineStart) k++;
    const after = syls[k];
    if (!after || after.isLineStart || after.isWordStart || after.localIndex === 0) return false;
    for (let p = i; p >= 0; p--) {
      if (!syls[p].isChordSlot) return true;
      if (syls[p].isLineStart) return false;
    }
    return false;
  }

  function flushLine() {
    if (currentLine.length > 0) lines.push(currentLine);
    currentLine = '';
    last = 'other';
  }

  function closeOpenSection() {
    if (openSection) {
      lines.push(`{end_of_${openSection}}`);
      openSection = null;
    }
  }

  song.syllables.forEach((syl, i) => {
    if (syl.localIndex === 0) repeat = syl.section?.repeat ?? 1;
    // A repeated section ends its last line with "(2x)", which the parser reads back.
    const next = song.syllables[i + 1];
    const endsRepeatedSection = repeat > 1 && (!next || next.localIndex === 0);
    const markRepeat = () => {
      if (endsRepeatedSection) currentLine += `${currentLine ? ' ' : ''}(${repeat}x)`;
    };
    // A key change is a {key} directive partway through the song; chords after it are spelled
    // in the new key.
    if (syl.keyChange) {
      flushLine();
      closeOpenSection();
      if (lines[lines.length - 1] !== '') lines.push('');
      lines.push(`{key: ${transposeKey(song.key, syl.keyShift ?? 0)}}`);
    }
    if (syl.section && syl.section.label) {
      flushLine();
      closeOpenSection();
      if (lines[lines.length - 1] !== '' && !syl.keyChange) lines.push('');

      if (syl.section.type === 'other') {
        lines.push(`{comment: ${syl.section.label}}`);
      } else {
        lines.push(`{start_of_${syl.section.type}: ${syl.section.label}}`);
        openSection = syl.section.type;
      }
    } else if (syl.isLineStart && i !== 0) {
      flushLine();
      // A blank line inside the section splits it into parts (read back the same way).
      if (syl.gapBefore) lines.push('');
    }

    // An empty chord slot is just a placeholder for a chord that hasn't been placed yet.
    if (syl.isChordSlot && !syl.chord && !syl.beat) {
      markRepeat();
      return;
    }
    const inWord = !!syl.isChordSlot && insideWord(i);
    if (inWord && last === 'lyric') currentLine += '-';
    if ((syl.isWordStart || (!syl.isChordSlot && last === 'slot-in-word')) && currentLine.length > 0) currentLine += ' ';
    // Chords with no lyric under them (slots) are written as "[G] | [C]", the usual ChordPro way
    // to write a turnaround or instrumental line.
    if (syl.bar && (syl.chord || syl.beat)) currentLine += '| ';
    // A beat mark is written bare, as in "[G] / / / | [C] / / /".
    if (syl.isChordSlot && !syl.chord) {
      currentLine += BEAT_MARK;
      last = inWord ? 'slot-in-word' : 'other';
      markRepeat();
      return;
    }
    // A chord partway into the syllable goes back where it was written ("J[E]esus").
    const at = syl.chord ? Math.min(syl.chordOffset ?? 0, syl.text.length) : 0;
    currentLine += syl.text.slice(0, at);
    // A chord in parentheses keeps them inside its brackets: "[(G)]".
    if (syl.chord) {
      const key = transposeKey(song.key, syl.keyShift ?? 0);
      currentLine += `[${withParen(formatChord(key, syl.chord), syl.paren)}${lastTimeNote(syl, key)}]`;
    }
    currentLine += syl.text.slice(at);
    last = syl.isChordSlot ? (inWord ? 'slot-in-word' : 'other') : 'lyric';
    markRepeat();
  });
  flushLine();
  closeOpenSection();

  return lines.join('\n');
}
