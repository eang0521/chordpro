import { useRef, useState } from 'react';
import type { KeyName, SongCredits } from '../types';
import { chartFromLyrics, type LyricsBase } from '../lib/lyricsSync';
import type { SongDocument } from '../lib/songDocument';
import { KeySelect } from './KeySelect';
import { looksLikeChordPro } from '../lib/chordproParser';
import { CreditsFields } from './CreditsFields';

interface Props {
  initialTitle: string;
  initialKey: KeyName;
  initialLyrics: string;
  onSubmit: (title: string, key: KeyName, lyrics: string) => void;
  /** Pasted text that's already ChordPro skips the syllable and chord steps. */
  onImportChordPro: (title: string, key: KeyName, text: string) => void;
  /** Every edit, before Continue, so a song still on this step is autosaved too. A song with a
   * chart gets it rebuilt for the new lyrics as well (`chart`), so the two never disagree. */
  onChange: (title: string, key: KeyName, lyrics: string, chart?: Partial<SongDocument>) => void;
  /** The song's chart and syllables now, if it has a chart, for keeping it in step with the lyrics. */
  chart: LyricsBase | null;
  credits: SongCredits;
  onCreditsChange: (credits: SongCredits) => void;
}

export function LyricsInput({ initialTitle, initialKey, initialLyrics, onSubmit, onImportChordPro, onChange, chart, credits, onCreditsChange }: Props) {
  const [title, setTitle] = useState(initialTitle);
  const [key, setKey] = useState<KeyName>(initialKey);
  const [lyrics, setLyrics] = useState(initialLyrics);
  // The chart as it was before this visit's first edit: every edit is carried over from it, so
  // a word deleted and typed back gets its chords back.
  const baseRef = useRef<LyricsBase | null>(null);
  const [dropped, setDropped] = useState(0);

  function changeLyrics(text: string) {
    setLyrics(text);
    baseRef.current ??= chart;
    const base = baseRef.current;
    // Text being pasted as ChordPro isn't lyrics yet: importing it replaces the chart anyway.
    if (!base || looksLikeChordPro(text)) {
      onChange(title, key, text);
      return;
    }
    const { patch, report } = chartFromLyrics(base, text, key);
    setDropped(report?.dropped ?? 0);
    onChange(title, key, text, patch);
  }

  const canContinue = lyrics.trim().length > 0;
  const isChordPro = looksLikeChordPro(lyrics);

  return (
    <div className="panel">
      <h2>1. Song &amp; lyrics</h2>
      <label className="field">
        <span>Title</span>
        <input
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            onChange(e.target.value, key, lyrics);
          }}
          placeholder="Song title"
        />
      </label>
      <label className="field">
        <span>Key</span>
        <KeySelect
          value={key}
          both
          onChange={(k) => {
            setKey(k);
            // A new key can respell the chart's chords, so later edits start from that chart.
            baseRef.current = null;
            onChange(title, k, lyrics);
          }}
        />
      </label>
      <label className="field">
        <span>Lyrics</span>
        <textarea
          value={lyrics}
          onChange={(e) => changeLyrics(e.target.value)}
          rows={14}
          placeholder={'Paste lyrics here, one line per line of the song... or a ChordPro chart you already have'}
        />
      </label>
      {chart && !isChordPro && (
        <p className="hint">
          The chord chart changes as you type, and keeps the chords on any words you leave as they are.
          {dropped > 0 && (
            <span className="warning">
              {' '}
              {dropped === 1 ? '1 chord was' : `${dropped} chords were`} on words you&rsquo;ve changed or taken out. Put
              the words back to bring {dropped === 1 ? 'it' : 'them'} back.
            </span>
          )}
        </p>
      )}
      {isChordPro && (
        <p className="hint">
          This looks like ChordPro &mdash; it&rsquo;ll be imported as a finished chart, with its chords, and go
          straight to export. Its lyrics and syllables are filled in here and on step 2, to change later. Its own <code>{'{title}'}</code> and <code>{'{key}'}</code> win over the fields above.
        </p>
      )}
      <h3 className="credits-heading">Credits</h3>
      <p className="hint">Printed at the foot of every page of the chord chart. You can change them later.</p>
      <CreditsFields credits={credits} onChange={onCreditsChange} />
      <div className="actions">
        {isChordPro ? (
          <button disabled={!canContinue} onClick={() => onImportChordPro(title, key, lyrics)}>
            Import ChordPro &rarr;
          </button>
        ) : (
          <button disabled={!canContinue} onClick={() => onSubmit(title, key, lyrics)}>
            Split into syllables &rarr;
          </button>
        )}
      </div>
    </div>
  );
}
