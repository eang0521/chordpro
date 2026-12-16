// Editing the lyrics (step 1) or the syllable splits (step 2) rebuilds the song's sections from
// scratch. These carry the earlier work over to the rebuilt song wherever the words still match:
// hand-fixed syllable splits, chords and bar lines, chord slots, section repeats, and the
// arrangement. Words are lined up old against new like a diff, so only what actually changed
// starts over.

import type { ArrangementEntry, Block, SyllableToken } from '../types';
import type { BlockMap } from './arrangement';
import { isKeyChange } from './arrangement';
import type { WordGroup } from './syllables';
import { makeId } from './id';

/** Text compared loosely, so "Lord," still matches "lord" after a punctuation or case edit. */
function matchKey(text: string): string {
  const key = text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  return key || text;
}

/** Pairs up equal items of two sequences (longest common subsequence): [oldIndex, newIndex][]. */
function alignSequences(oldKeys: string[], newKeys: string[]): [number, number][] {
  const n = oldKeys.length;
  const m = newKeys.length;
  // Lengths of the common subsequence of each pair of suffixes.
  const table = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] = oldKeys[i] === newKeys[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (oldKeys[i] === newKeys[j]) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

/**
 * Maps each old index to a new one: matched items to their match, and anything in between (a
 * reworded stretch) spread proportionally over the new items in the same gap, so a chord on a
 * changed word lands on the word that replaced it. Null where the gap is empty on the new side
 * (the words were deleted).
 */
function mapIndices(oldKeys: string[], newKeys: string[]): (number | null)[] {
  const pairs = alignSequences(oldKeys, newKeys);
  const map: (number | null)[] = new Array(oldKeys.length).fill(null);
  let prevOld = -1;
  let prevNew = -1;
  [...pairs, [oldKeys.length, newKeys.length] as [number, number]].forEach(([oi, ni]) => {
    const oldGap = oi - prevOld - 1;
    const newGap = ni - prevNew - 1;
    for (let k = 0; k < oldGap; k++) {
      if (newGap > 0) map[prevOld + 1 + k] = prevNew + 1 + Math.floor((k * newGap) / oldGap);
    }
    if (oi < oldKeys.length) map[oi] = ni;
    prevOld = oi;
    prevNew = ni;
  });
  return map;
}

/**
 * Keeps the syllable splits from before for every word that's unchanged (resubmitting the
 * lyrics otherwise re-splits every word automatically, undoing step 2's fixes).
 */
export function carryOverWordGroups(oldGroups: WordGroup[], newGroups: WordGroup[]): WordGroup[] {
  if (oldGroups.length === 0) return newGroups;
  const word = (g: WordGroup) => g.syllables.join('');
  const pairs = alignSequences(oldGroups.map(word), newGroups.map(word));
  const kept = new Map(pairs.map(([oi, ni]) => [ni, oldGroups[oi]]));
  return newGroups.map((group, i) => {
    const old = kept.get(i);
    return old ? { ...group, syllables: old.syllables } : group;
  });
}

/** How the carry-over went, for telling the user. */
export interface CarryOverReport {
  /** Chords from before that found a place in the new song. */
  kept: number;
  /** Chords that were on lyrics that are gone now. */
  dropped: number;
}

const lyricsOf = (block: Block) => block.syllables.filter((t) => !t.isChordSlot);
const hasLyrics = (block: Block) => block.syllables.some((t) => !t.isChordSlot);
const chordCount = (tokens: SyllableToken[]) => tokens.filter((t) => t.chord).length;

/** Pairs each new block with the old block of the same heading: the nth "Chorus" with the nth.
 * Failing that, with one of the same name but another type: a ChordPro {start_of_chorus: Refrain}
 * is a chorus, but "Refrain" typed in the lyrics isn't. */
function matchBlocks(oldBlocks: Block[], newBlocks: Block[]): Map<string, Block> {
  const label = (b: Block) => b.label.trim().toLowerCase();
  const matches = new Map<string, Block>();
  const used = new Set<Block>();
  const pass = (key: (b: Block) => string) => {
    const oldByKey = new Map<string, Block[]>();
    oldBlocks.forEach((b) => {
      if (used.has(b)) return;
      oldByKey.set(key(b), [...(oldByKey.get(key(b)) ?? []), b]);
    });
    newBlocks.forEach((b) => {
      if (matches.has(b.id)) return;
      const old = oldByKey.get(key(b))?.shift();
      if (!old) return;
      matches.set(b.id, old);
      used.add(old);
    });
  };
  pass((b) => `${b.type}|${label(b)}`);
  // Not for unlabeled sections: an unlabeled chord-only line must stay unmatched to be kept.
  pass((b) => label(b) || `|${b.type}`);
  // A chord-only section renamed after it was made ("Intro" in the lyrics, "Intro/Turn" on the
  // chart) still pairs with one whose name shares a word, or the chart would get an empty copy.
  const names = (b: Block) => new Set(label(b).split(/[\s/\d.\-:]+/).filter(Boolean));
  newBlocks.forEach((b) => {
    if (matches.has(b.id) || hasLyrics(b)) return;
    const mine = names(b);
    const old = oldBlocks.find((o) => !used.has(o) && !hasLyrics(o) && o.type === b.type && [...names(o)].some((n) => mine.has(n)));
    if (!old) return;
    matches.set(b.id, old);
    used.add(old);
  });
  return matches;
}

/** Whether the slot run starting at `start` opens a lyric line (words follow it on the same line)
 * rather than being a line of chords of its own. */
function leadingLyric(tokens: SyllableToken[], start: number): boolean {
  let i = start + 1;
  while (i < tokens.length && tokens[i].isChordSlot && !tokens[i].isLineStart) i++;
  return i < tokens.length && !tokens[i].isChordSlot && !tokens[i].isLineStart;
}

/** A block's lyric syllables split into words (each a run starting at a word start). */
function wordsOf(tokens: SyllableToken[]): SyllableToken[][] {
  const words: SyllableToken[][] = [];
  tokens.forEach((t) => {
    if (t.isChordSlot) return;
    if (t.isWordStart || words.length === 0) words.push([t]);
    else words[words.length - 1].push(t);
  });
  return words;
}

const letters = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]/gu) ?? [];

/**
 * A word can be split further on step 3 than on step 2, to hold an extra chord ("ni·ght", where
 * step 2 has "night") — in ChordPro text, say, which can also break it unlike step 2 does
 * ("maje·sty" for ma·jes·ty). Rebuilding from step 2 would join it back up and drop that chord,
 * so an unchanged word is cut where the old syllables were, letter for letter, unless its split
 * was changed on step 2 (`resplit` says which of the new block's words, in order, may be).
 */
function keepOldSplits(oldBlock: Block, newBlock: Block, resplit: (word: number) => boolean): Block {
  // Every lyric letter of the old block, and which of them start a syllable.
  const oldLetters: string[] = [];
  const oldStarts = new Set<number>();
  lyricsOf(oldBlock).forEach((t) => {
    const ls = letters(t.text);
    if (ls.length) oldStarts.add(oldLetters.length);
    oldLetters.push(...ls);
  });
  const newWords = wordsOf(newBlock.syllables);
  const newLetters = newWords.flatMap((w) => letters(w.map((t) => t.text).join('')));
  const toOld = new Map(alignSequences(oldLetters, newLetters).map(([o, n]) => [n, o]));

  const replace = new Map<SyllableToken, SyllableToken[]>();
  let at = 0; // the word's first letter in newLetters
  newWords.forEach((word, wi) => {
    const text = word.map((t) => t.text).join('');
    const count = letters(text).length;
    const first = at;
    at += count;
    if (!resplit(wi) || count < 2) return;
    // Cut before each letter that started an old syllable, where the old letters run on unbroken.
    const cuts: number[] = [];
    for (let k = 1; k < count; k++) {
      const o = toOld.get(first + k);
      if (o !== undefined && oldStarts.has(o) && toOld.get(first + k - 1) === o - 1) cuts.push(k);
    }
    // Only where the old block had the whole word: otherwise it's a changed word, left as built.
    const covered = Array.from({ length: count }, (_, k) => toOld.has(first + k)).every(Boolean);
    if (!covered) return;
    const now = word.slice(1).map((_, k) => letters(word.slice(0, k + 1).map((t) => t.text).join('')).length);
    if (cuts.join() === now.join()) return;
    // Raw text offsets of the cuts (punctuation stays with the letter before it).
    const pieces: string[] = [];
    let letterIndex = 0;
    let piece = '';
    for (const ch of text) {
      const isLetter = /[\p{L}\p{N}]/u.test(ch);
      if (isLetter && cuts.includes(letterIndex) && piece) {
        pieces.push(piece);
        piece = '';
      }
      piece += ch;
      if (isLetter) letterIndex++;
    }
    pieces.push(piece);
    const [head] = word;
    replace.set(head, pieces.map((p, k) => (k === 0
      ? { ...head, text: p }
      : { ...head, id: makeId(), text: p, isWordStart: false, isLineStart: false, gapBefore: undefined })));
    word.slice(1).forEach((t) => replace.set(t, []));
  });
  if (replace.size === 0) return newBlock;
  const syllables = newBlock.syllables.flatMap((t) => replace.get(t) ?? [t]).map((t, i) => ({ ...t, localIndex: i }));
  return { ...newBlock, syllables };
}

/** The new block's tokens with the old block's chords, bar lines and chord slots carried over. */
function carryOverTokens(oldBlock: Block, newBlock: Block, report: CarryOverReport): SyllableToken[] {
  const withBlock = (tok: SyllableToken): SyllableToken => ({ ...tok, blockId: newBlock.id });

  // A chord-only section (an intro, a turn) has nothing to line up: keep it as it was.
  if (!hasLyrics(newBlock)) {
    report.kept += chordCount(oldBlock.syllables);
    return oldBlock.syllables.map(withBlock);
  }

  const oldLyrics = lyricsOf(oldBlock);
  const tokens = newBlock.syllables.map(withBlock);
  const map = mapIndices(
    oldLyrics.map((t) => matchKey(t.text)),
    tokens.map((t) => matchKey(t.text)),
  );

  // Chords onto the matching (or replacing) syllables.
  oldLyrics.forEach((old, oi) => {
    if (!old.chord) return;
    const ni = map[oi];
    if (ni === null || tokens[ni].chord) {
      report.dropped++;
      return;
    }
    // A chord written partway into a syllable ("J[E]esus") keeps its letter only while the
    // syllable's text is unchanged; on a reworded syllable it goes to the start.
    const keepsLetter = !!old.chordOffset && tokens[ni].text === old.text;
    tokens[ni] = {
      ...tokens[ni],
      chord: old.chord,
      ...(old.bar ? { bar: true } : {}),
      ...(old.paren ? { paren: true } : {}),
      ...(old.lastTimeChord ? { lastTimeChord: old.lastTimeChord } : {}),
      ...(keepsLetter ? { chordOffset: old.chordOffset } : {}),
    };
    report.kept++;
  });

  // Chord slots go back after the lyric they followed. A slot run that starts its own line (a
  // chord-only line) goes after the end of that lyric's line, so it doesn't split a lyric line.
  // A run that starts a lyric line instead (a chord before the first word, "[G] You're the
  // way") goes back in front of the line its words are on now, and starts that line again.
  const inserts = new Map<number, SyllableToken[]>(); // new token index -> slots after it (-1: at the start)
  // New tokens that a leading slot run now goes in front of, so they no longer start their line.
  const ledLines = new Set<number>();
  let lyricIndex = -1;
  let anchor = -1;
  let slotAt: number | null = null; // where the run of slots being placed goes
  oldBlock.syllables.forEach((old, k) => {
    if (!old.isChordSlot) {
      lyricIndex++;
      const mapped = map[lyricIndex];
      if (mapped !== null) anchor = mapped;
      slotAt = null;
      return;
    }
    let slot = withBlock(old);
    // A slot starting a line begins a run of its own, even right after the last line's slots.
    if (old.isLineStart) slotAt = null;
    if (slotAt === null) {
      slotAt = anchor;
      const leadsInto = old.isLineStart ? leadingLyric(oldBlock.syllables, k) : false;
      const lineIndex = leadsInto ? map[lyricIndex + 1] : null;
      if (lineIndex !== null && lineIndex !== undefined) {
        let start = lineIndex;
        while (start > 0 && !tokens[start].isLineStart) start--;
        slotAt = start - 1;
        ledLines.add(start);
        // The new lyrics decide where the blank lines are, so the line's gap moves onto the slot.
        slot = { ...slot, gapBefore: tokens[start].gapBefore ? true : undefined };
      } else if (old.isLineStart && slotAt >= 0) {
        while (slotAt + 1 < tokens.length && !tokens[slotAt + 1].isLineStart) slotAt++;
      }
    }
    const list = inserts.get(slotAt) ?? [];
    list.push(slot);
    inserts.set(slotAt, list);
    if (old.chord) report.kept++;
  });

  const result: SyllableToken[] = [...(inserts.get(-1) ?? [])];
  tokens.forEach((tok, i) => {
    result.push(ledLines.has(i) ? { ...tok, isLineStart: false, gapBefore: undefined } : tok);
    result.push(...(inserts.get(i) ?? []));
  });
  return result.map((tok, i) => ({ ...tok, localIndex: i }));
}

/**
 * Which of the new word groups kept the same syllables as before on step 2 (`old` is the word
 * groups as step 2 opened, `next` as it was submitted). Only those may get back a finer split
 * made on step 3; a word re-split on step 2 keeps its new split.
 */
function unchangedOnStep2(old: WordGroup[], next: WordGroup[]): boolean[] {
  const word = (g: WordGroup) => g.syllables.join('');
  const unchanged = new Array<boolean>(next.length).fill(false);
  alignSequences(old.map(word), next.map(word)).forEach(([oi, ni]) => {
    unchanged[ni] = old[oi].syllables.join('\u00b7') === next[ni].syllables.join('\u00b7');
  });
  // Words in the same order as the built blocks have them (a group with no text makes none).
  return unchanged.filter((_, i) => next[i].syllables.some((s) => s.length > 0));
}

/**
 * Carries the earlier chords, chord slots, repeats and arrangement over to sections rebuilt from
 * edited lyrics. Sections are matched by heading. The old arrangement (its order, repeated
 * sections and key changes) is kept as long as it still makes sense; a section that's new in the
 * lyrics goes in after the one before it, and a section whose heading is gone is left out.
 * With `groups` (step 2's word groups as it opened and as submitted), an unchanged word that was
 * split further on step 3 keeps that split, and the chords on it.
 */
export function carryOverBlocks(
  oldBlocks: BlockMap,
  oldArrangement: ArrangementEntry[],
  newBlocks: Block[],
  newArrangement: ArrangementEntry[],
  groups?: { old: WordGroup[]; next: WordGroup[] },
): { blocks: Block[]; arrangement: ArrangementEntry[]; report: CarryOverReport | null } {
  // In song order, so the nth "Chorus" pairs with the nth one sung (a song can have two different ones).
  const order = oldArrangement.filter((e): e is string => !isKeyChange(e));
  const rank = (b: Block) => (order.includes(b.id) ? order.indexOf(b.id) : order.length);
  const oldList = Object.values(oldBlocks).sort((a, b) => rank(a) - rank(b));
  if (oldList.length === 0) {
    return { blocks: newBlocks, arrangement: newArrangement, report: null };
  }

  const report: CarryOverReport = { kept: 0, dropped: 0 };
  const matches = matchBlocks(oldList, newBlocks);
  const unchanged = groups ? unchangedOnStep2(groups.old, groups.next) : null;
  let wordsBefore = 0; // words in the blocks before this one, to index `unchanged`
  const blocks = newBlocks.map((b) => {
    const first = wordsBefore;
    wordsBefore += wordsOf(b.syllables).length;
    const old = matches.get(b.id);
    if (!old) return b;
    const resplit = (w: number) => !!unchanged?.[first + w];
    const block = unchanged ? keepOldSplits(old, b, resplit) : b;
    // A chord-only section keeps its name from the chart, as it keeps its chords.
    const label = hasLyrics(b) || hasLyrics(old) ? block.label : old.label;
    return { ...block, label, ...(old.repeat ? { repeat: old.repeat } : {}), syllables: carryOverTokens(old, block, report) };
  });
  const newIdFor = new Map([...matches].map(([newId, old]) => [old.id, newId]));

  // Chord-only sections added on step 3 or in Arrange sections, which have no heading in the
  // lyrics, are kept along with their place in the arrangement.
  const extraBlocks = oldList.filter((b) => !newIdFor.has(b.id) && !hasLyrics(b));
  const extraIds = new Set(extraBlocks.map((b) => b.id));
  oldList
    .filter((b) => !newIdFor.has(b.id) && hasLyrics(b))
    .forEach((b) => (report.dropped += chordCount(b.syllables)));

  const keyChanges = (entries: ArrangementEntry[]) => entries.filter(isKeyChange).length;
  let arrangement: ArrangementEntry[];
  if (keyChanges(oldArrangement) !== keyChanges(newArrangement)) {
    // A key change line was added or removed in the lyrics: the lyrics' own order wins.
    arrangement = newArrangement;
  } else {
    arrangement = oldArrangement.flatMap((entry): ArrangementEntry[] => {
      if (isKeyChange(entry)) return [entry];
      const newId = newIdFor.get(entry);
      if (newId) return [newId];
      return extraIds.has(entry) ? [entry] : [];
    });
    // Sections new in the lyrics go in after the section before them in the lyrics.
    newArrangement.forEach((entry, i) => {
      if (isKeyChange(entry) || arrangement.includes(entry)) return;
      const before = newArrangement.slice(0, i).reverse().find((e) => !isKeyChange(e) && arrangement.includes(e));
      const at = before ? arrangement.lastIndexOf(before) + 1 : 0;
      arrangement.splice(at, 0, entry);
    });
  }

  const used = new Set(arrangement.filter((e): e is string => !isKeyChange(e)));
  const keptExtras = extraBlocks.filter((b) => used.has(b.id));
  report.kept += chordCount(keptExtras.flatMap((b) => b.syllables));
  return {
    blocks: [...blocks, ...keptExtras],
    arrangement,
    report,
  };
}
