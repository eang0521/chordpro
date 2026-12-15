import { useState } from 'react';
import type { Song } from '../types';
import { songToChordPro } from '../lib/chordpro';
import { chartFilename, downloadBlob } from '../lib/download';
import { creditLines } from '../lib/credits';

interface Props {
  song: Song;
  /** The keys the song is played in, for the file name. */
  keys: string[];
  // Not needed (and never called) in read-only mode.
  onApplyChordPro?: (text: string) => void;
  /** For a public song or a song's page: read, copy and download only, no editing. */
  readOnly?: boolean;
}

/**
 * The song as ChordPro text, for other apps: copy it or download the .cho. While editing, the
 * text can be changed and applied back to the chart (and so to the lyrics and syllables too).
 * Printing and the other downloads are on the chart's own toolbar.
 */
export function ExportView({ song, keys, onApplyChordPro, readOnly = false }: Props) {
  const [copied, setCopied] = useState(false);
  const [applied, setApplied] = useState(false);
  const [text, setText] = useState(() => songToChordPro(song));

  function applyEdits() {
    onApplyChordPro?.(text);
    setApplied(true);
    setTimeout(() => setApplied(false), 1500);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  function download() {
    downloadBlob(new Blob([text], { type: 'text/plain' }), chartFilename(song.title, keys, 'cho'));
  }

  return (
    <div className={readOnly ? 'panel' : 'chordpro-editor'}>
      {readOnly && (
        <>
          <h2>{song.title || 'Untitled'}</h2>
          {creditLines(song.credits).map((line) => (
            <p className="hint public-song-credit" key={line}>
              {line}
            </p>
          ))}
        </>
      )}
      {!readOnly && <p className="hint">Change anything here, then Apply to chart: the chart, the lyrics and the syllables all follow.</p>}
      <textarea
        className="chordpro-output"
        aria-label="ChordPro text"
        value={text}
        readOnly={readOnly}
        onChange={(e) => setText(e.target.value)}
        spellCheck={false}
      />
      <div className="actions export-text-actions">
        {!readOnly && <button onClick={applyEdits}>{applied ? 'Applied!' : 'Apply to chart'}</button>}
        <button className="secondary" onClick={copy}>
          {copied ? 'Copied!' : 'Copy'}
        </button>
        <button className="secondary" onClick={download}>
          Download .cho
        </button>
        {!readOnly && (
          <button className="secondary" onClick={() => setText(songToChordPro(song))}>
            Reset edits
          </button>
        )}
      </div>
    </div>
  );
}
