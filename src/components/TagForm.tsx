import { useState } from 'react';
import type { SyllableToken } from '../types';
import type { ArrangementEntry, Block, KeyName } from '../types';
import type { BlockMap } from '../lib/arrangement';
import { isKeyChange } from '../lib/arrangement';
import { formatChord, isMinorKey } from '../lib/musicTheory';
import { blockBeforeTag, defaultTagSource, endingChord, keyAt, lastChordOf, lyricLineCount, makeTag, tagLeadIn, tagLines, type TagEnding } from '../lib/tags';

interface Props {
  blocks: BlockMap;
  arrangement: ArrangementEntry[];
  songKey: KeyName;
  /** Where the tag goes in the arrangement. */
  insertAt: number;
  blockName: (block: Block) => string;
  /** The new tag, and the section before it with its new ending (if it has one). */
  onAdd: (tag: Block, leadIn: Block | null) => void;
  onCancel: () => void;
}

const ordinal = (n: number) => ['1st', '2nd', '3rd'][n - 1] ?? `${n}th`;

/** A line's words, each with where it starts among the tag's syllables, for picking where the
 * tag starts. `at` counts from the first line's first syllable. */
function lineWords(line: SyllableToken[], first: number): { at: number; text: string }[] {
  const words: { at: number; text: string }[] = [];
  line.forEach((s, i) => {
    if (s.isChordSlot || !s.text.trim()) return;
    if (s.isWordStart || words.length === 0) words.push({ at: first + i, text: s.text });
    else words[words.length - 1].text += s.text;
  });
  return words;
}

/**
 * Makes a tag in a few choices: which section's last lines it repeats, how many, which word it
 * starts on, how many times it's sung, and how the section before it ends: as written, or turning
 * to the 6 minor, the 4 or the flat 6, which the tag then resolves.
 */
export function TagForm({ blocks, arrangement, songKey, insertAt, blockName, onAdd, onCancel }: Props) {
  // The sections it can repeat: those with words, by their place in the arrangement.
  const sources = arrangement
    .map((entry, at) => ({ entry, at }))
    .filter(({ entry }) => !isKeyChange(entry) && blocks[entry as string] && lyricLineCount(blocks[entry as string]) > 0);
  const fallback = defaultTagSource(arrangement, insertAt);
  const initial = sources.filter((s) => fallback === null || s.at <= fallback).at(-1) ?? sources.at(-1);

  const [sourceAt, setSourceAt] = useState(initial?.at ?? -1);
  const [lines, setLines] = useState(2);
  const [times, setTimes] = useState(1);
  const [ending, setEnding] = useState<TagEnding>('as-written');
  // The word it starts on, among the lines picked: unset for the first.
  const [startAt, setStartAt] = useState<number | undefined>(undefined);

  const source = sourceAt >= 0 ? blocks[arrangement[sourceAt] as string] : undefined;
  if (!source) {
    return (
      <div className="arr-details tag-form">
        <p className="hint">There&rsquo;s no section with words to repeat yet.</p>
        <div className="arr-details-actions">
          <button className="secondary" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  const maxLines = lyricLineCount(source);
  const lineCount = Math.min(lines, maxLines);
  const key = keyAt(songKey, arrangement, insertAt);
  const options = { sourceAt, lines: lineCount, times, ending, insertAt, startAt };
  const tag = makeTag(blocks, arrangement, options);
  const leadIn = tagLeadIn(blocks, arrangement, songKey, options);
  const before = blockBeforeTag(blocks, arrangement, insertAt);
  const beforeLast = lastChordOf(before);
  const writtenName = beforeLast ? formatChord(key, beforeLast) : null;
  const tagLast = lastChordOf(tag ?? undefined);
  const tagEndName = tagLast ? formatChord(key, tagLast) : null;
  const minor = isMinorKey(key);
  const name = (e: Exclude<TagEnding, 'as-written'>) => formatChord(key, endingChord(e, key));
  const endings: { value: TagEnding; label: string }[] = [
    { value: 'as-written', label: writtenName ? `As written (${writtenName})` : 'As written' },
    { value: 'six', label: `Deceptive: ${minor ? 'the 6' : '6 minor'} (${name('six')})` },
    { value: 'four', label: `The 4 (${name('four')})` },
    ...(minor ? [] : [{ value: 'flat-six' as const, label: `The ♭6 (${name('flat-six')})` }]),
  ];
  const picked = tagLines(blocks, arrangement, { sourceAt, lines: lineCount });
  // Each line's first syllable's place among them all.
  const starts = picked.map((_, i) => picked.slice(0, i).reduce((n, line) => n + line.length, 0));
  const words = picked.map((line, i) => lineWords(line, starts[i]));
  const startWord = startAt ?? 0;
  const endsOn = ending === 'as-written' ? null : name(ending as Exclude<TagEnding, 'as-written'>);
  const beforeName = before ? blockName(before) : 'The section before';
  // Shown again, so a change of section or lines starts it from the top.
  const pickLines = (n: number) => {
    setLines(n);
    setStartAt(undefined);
  };

  return (
    <div className="arr-details tag-form">
      <div className="arr-details-fields">
        <span className="arr-details-title">New tag</span>
        <label>
          Repeat the last{' '}
          <select value={lineCount} onChange={(e) => pickLines(Number(e.target.value))} aria-label="How many lines">
            {Array.from({ length: maxLines }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? 'line' : 'lines'}
              </option>
            ))}
          </select>
        </label>
        <label>
          of{' '}
          <select
            value={sourceAt}
            onChange={(e) => {
              setSourceAt(Number(e.target.value));
              setStartAt(undefined);
            }}
            aria-label="Which section"
          >
            {sources.map(({ entry, at }) => {
              const label = blockName(blocks[entry as string]);
              // A section played more than once is told apart by which time it is.
              const same = sources.filter((s) => blockName(blocks[s.entry as string]) === label);
              const nth = same.findIndex((s) => s.at === at) + 1;
              return (
                <option key={at} value={at}>
                  {same.length > 1 ? `${label} (${nth === same.length ? 'last' : ordinal(nth)} time)` : label}
                </option>
              );
            })}
          </select>
        </label>
        <label>
          sung{' '}
          <select
            value={times}
            onChange={(e) => setTimes(Number(e.target.value))}
            aria-label="Times sung"
          >
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n === 1 ? 'once' : `${n}x`}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="arr-details-fields tag-form-ending">
        <label title="How the section before the tag ends, the time right before it: turning away, for the tag to resolve">
          {beforeName} ends{' '}
          <select value={ending} onChange={(e) => setEnding(e.target.value as TagEnding)} aria-label="How the section before the tag ends">
            {endings.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
        {endsOn && before && (
          <span className="hint">
            {leadIn && leadIn.syllables.some((t) => t.lastTimeChord)
              ? `${beforeName} goes to ${endsOn} the last time, right before the tag${tagEndName ? `, which resolves to ${tagEndName}` : ''}.`
              : `${beforeName} ends on ${endsOn}${tagEndName ? `, and the tag resolves to ${tagEndName}` : ''}.`}
          </span>
        )}
      </div>
      {words.some((line) => line.length > 0) && (
        <>
          <p className="hint tag-form-start-hint">Tap the word the tag starts on.</p>
          <p className="arrangement-card-preview tag-form-words">
            {words.map((line, i) =>
              line.length ? (
                <span key={i} className="tag-form-line">
                  {line.map((w) => (
                    <button
                      key={w.at}
                      type="button"
                      className={`tag-form-word ${w.at < startWord ? 'tag-form-word-skipped' : ''} ${w.at === startWord ? 'tag-form-word-start' : ''}`}
                      aria-pressed={w.at === startWord}
                      onClick={() => setStartAt(w.at)}
                    >
                      {w.text}
                    </button>
                  ))}
                </span>
              ) : null,
            )}
          </p>
        </>
      )}
      <div className="arr-details-actions">
        <button disabled={!tag} onClick={() => tag && onAdd(tag, leadIn)}>
          Add tag
        </button>
        <button className="secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
