import { useState } from 'react';
import type { ArrangementEntry, Block, KeyName } from '../types';
import type { BlockMap } from '../lib/arrangement';
import { isKeyChange } from '../lib/arrangement';
import { formatChord, isMinorKey } from '../lib/musicTheory';
import { defaultTagSource, endingChord, keyAt, linesOf, lyricLineCount, makeTag, type TagEnding } from '../lib/tags';

interface Props {
  blocks: BlockMap;
  arrangement: ArrangementEntry[];
  songKey: KeyName;
  /** Where the tag goes in the arrangement. */
  insertAt: number;
  blockName: (block: Block) => string;
  onAdd: (block: Block) => void;
  onCancel: () => void;
}

const ordinal = (n: number) => ['1st', '2nd', '3rd'][n - 1] ?? `${n}th`;

/** A line's words, for showing which lines the tag repeats. */
function lineText(line: Block['syllables']): string {
  let text = '';
  line.forEach((s) => {
    if (s.isChordSlot) return;
    if (s.isWordStart && text) text += ' ';
    text += s.text;
  });
  return text;
}

/**
 * Makes a tag in a few choices: which section's last lines it repeats, how many, how many times
 * it's sung, and how it ends (on the written chord, or on the 6 minor, the 4 or the flat 6 every
 * time but the last).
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
  const options = { sourceAt, lines: lineCount, times, ending, insertAt };
  const tag = makeTag(blocks, arrangement, songKey, options);
  const written = makeTag(blocks, arrangement, songKey, { ...options, ending: 'as-written' });
  const writtenLast = written ? [...written.syllables].reverse().find((t) => t.chord)?.chord : undefined;
  const writtenName = writtenLast ? formatChord(key, writtenLast) : null;
  const minor = isMinorKey(key);
  const name = (e: Exclude<TagEnding, 'as-written'>) => formatChord(key, endingChord(e, key));
  const endings: { value: TagEnding; label: string }[] = [
    { value: 'as-written', label: writtenName ? `As written (${writtenName})` : 'As written' },
    { value: 'six', label: `Deceptive: ${minor ? 'the 6' : '6 minor'} (${name('six')})` },
    { value: 'four', label: `The 4 (${name('four')})` },
    ...(minor ? [] : [{ value: 'flat-six' as const, label: `The ♭6 (${name('flat-six')})` }]),
  ];
  const repeated = tag ? linesOf(tag).map(lineText).filter(Boolean) : [];
  const endsOn = ending === 'as-written' ? null : name(ending as Exclude<TagEnding, 'as-written'>);

  return (
    <div className="arr-details tag-form">
      <div className="arr-details-fields">
        <span className="arr-details-title">New tag</span>
        <label>
          Repeat the last{' '}
          <select value={lineCount} onChange={(e) => setLines(Number(e.target.value))} aria-label="How many lines">
            {Array.from({ length: maxLines }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? 'line' : 'lines'}
              </option>
            ))}
          </select>
        </label>
        <label>
          of{' '}
          <select value={sourceAt} onChange={(e) => setSourceAt(Number(e.target.value))} aria-label="Which section">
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
            title="With an ending other than as written, the last time through resolves to the chord as written"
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
        <label>
          Ending{' '}
          <select
            value={ending}
            onChange={(e) => {
              const next = e.target.value as TagEnding;
              setEnding(next);
              // An ending that resolves the last time needs a last time.
              if (next !== 'as-written' && times < 2) setTimes(2);
            }}
            aria-label="How the tag ends"
          >
            {endings.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
        {endsOn && (
          <span className="hint">
            {times > 1
              ? `Ends on ${endsOn}${writtenName ? `, then ${writtenName} the last time` : ''}.`
              : `Ends on ${endsOn}, without resolving.`}
          </span>
        )}
      </div>
      {repeated.length > 0 && (
        <p className="arrangement-card-preview">
          {repeated.map((line, i) => (
            <span key={i} className="tag-form-line">
              {line}
            </span>
          ))}
        </p>
      )}
      <div className="arr-details-actions">
        <button disabled={!tag} onClick={() => tag && onAdd(tag)}>
          Add tag
        </button>
        <button className="secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
