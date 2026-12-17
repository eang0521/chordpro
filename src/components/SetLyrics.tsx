import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { ArrangementEntry } from '../types';
import type { BlockMap } from '../lib/arrangement';
import type { SetView } from '../hooks/useSetView';
import { setLyricsText, songLyricsText, type LyricsTextOptions } from '../lib/lyricsText';
import { useLyricsOptions } from '../hooks/useLyricsOptions';
import { setSongAnchor } from '../lib/setSongAnchor';
import { MenuPanel } from './RowMenu';

/** Which copy button last worked ('all' or a song's position), shown as "Copied" for a moment. */
type CopiedTarget = 'all' | number | null;

/** A song as its lyrics are shown: `lyricsArrangement` (every time each section is sung) when the
 * chart's own arrangement leaves repeats off. */
interface LyricsSong {
  title: string;
  blocks: BlockMap;
  arrangement: ArrangementEntry[];
  lyricsArrangement?: ArrangementEntry[];
}

/**
 * A set's songs (or one song, `single`) as plain lyrics, no chords, in order: for whoever puts the
 * words on screen, to copy into their slide software one song at a time or the whole set at once.
 */
export function SetLyrics({ songs, single, anchors, optionsElsewhere }: { songs: (LyricsSong | null)[]; single?: boolean; anchors?: boolean; optionsElsewhere?: boolean }) {
  const [options, setOptions] = useLyricsOptions();
  const [copied, setCopied] = useState<CopiedTarget>(null);
  const [copyFailed, setCopyFailed] = useState(false);

  const lyrics = useMemo(
    () =>
      songs.map((doc) =>
        // Every time a chorus is sung, even one the charts write out once: "Repeated sections"
        // decides whether the words come again.
        doc ? { title: doc.title, lyrics: songLyricsText(doc.blocks, doc.lyricsArrangement ?? doc.arrangement, options) } : null,
      ),
    [songs, options],
  );

  useEffect(() => {
    if (copied === null) return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  function change(patch: Partial<LyricsTextOptions>) {
    setOptions({ ...options, ...patch });
  }

  function copy(text: string, target: CopiedTarget) {
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopyFailed(false);
        setCopied(target);
      })
      .catch(() => setCopyFailed(true));
  }

  const present = lyrics.filter((s): s is { title: string; lyrics: string } => s !== null);
  if (present.length === 0) return null;

  return (
    <div className="panel set-lyrics">
      {/* On a phone, these are in the Settings menu by the Chords / Lyrics switch (SetLyricsSettings). */}
      {!optionsElsewhere && (
      <div className="set-lyrics-header">
        <label className="set-lyrics-option">
          <input type="checkbox" checked={options.sectionNames} onChange={(e) => change({ sectionNames: e.target.checked })} />
          Section names
        </label>
        <label className="set-lyrics-option" title="For slides: each section every time it's sung, rather than once. The printed lyric book follows Repeat choruses and turns in Layout">
          <input type="checkbox" checked={options.repeats} onChange={(e) => change({ repeats: e.target.checked })} />
          Repeated sections (for slides)
        </label>
        <span className="toolbar-spacer" />
        {single ? (
          <button disabled={!present[0].lyrics} onClick={() => copy(present[0].lyrics, 'all')}>
            {copied === 'all' ? 'Copied' : 'Copy lyrics'}
          </button>
        ) : (
          <button onClick={() => copy(setLyricsText(present), 'all')}>{copied === 'all' ? 'Copied' : 'Copy all lyrics'}</button>
        )}
      </div>
      )}
      {copyFailed && <p className="hint library-error">Couldn&rsquo;t copy. Select the lyrics and copy them yourself.</p>}

      {lyrics.map((song, i) =>
        song ? (
          <section key={i} className="set-lyrics-song" id={anchors ? setSongAnchor(i) : undefined}>
            {!single && (
            <div className="set-lyrics-song-header">
              <h3>
                {i + 1}. {song.title.trim() || 'Untitled'}
              </h3>
              <button className="secondary" disabled={!song.lyrics} onClick={() => copy(song.lyrics, i)}>
                {copied === i ? 'Copied' : 'Copy'}
              </button>
            </div>
            )}
            {song.lyrics ? <pre className="set-lyrics-text">{song.lyrics}</pre> : <p className="hint">No lyrics.</p>}
          </section>
        ) : null,
      )}
    </div>
  );
}

/** A set's lyrics options (section names, repeated sections) and Copy all lyrics, as a Settings
 * menu: where SetLyrics leaves them out (`optionsElsewhere`), on a phone. */
export function SetLyricsSettings({ songs }: { songs: (LyricsSong | null)[] }) {
  const [options, setOptions] = useLyricsOptions();
  const [copied, setCopied] = useState<'done' | 'failed' | null>(null);
  useEffect(() => {
    if (copied !== 'done') return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const copyAll = () => {
    const present = songs
      .filter((doc): doc is LyricsSong => doc !== null)
      .map((doc) => ({ title: doc.title, lyrics: songLyricsText(doc.blocks, doc.lyricsArrangement ?? doc.arrangement, options) }));
    navigator.clipboard
      .writeText(setLyricsText(present))
      .then(() => setCopied('done'))
      .catch(() => setCopied('failed'));
  };
  return (
    <MenuPanel text="Settings" label="Lyrics settings">
      <label className="chart-line-spacing chart-check">
        <input type="checkbox" checked={options.sectionNames} onChange={(e) => setOptions({ ...options, sectionNames: e.target.checked })} />
        <span>Section names</span>
      </label>
      <label className="chart-line-spacing chart-check" title="For slides: each section every time it's sung, rather than once">
        <input type="checkbox" checked={options.repeats} onChange={(e) => setOptions({ ...options, repeats: e.target.checked })} />
        <span>Repeated sections (for slides)</span>
      </label>
      <button onClick={copyAll}>{copied === 'done' ? 'Copied' : 'Copy all lyrics'}</button>
      {copied === 'failed' && <p className="hint library-error">Couldn&rsquo;t copy. Select the lyrics and copy them yourself.</p>}
    </MenuPanel>
  );
}

/** Switches a song or a set between its chord charts and its lyrics alone, with the Slides button
 * (`slides`) beside it: the three ways to see the words. */
export function SetViewSwitch({ view, onChange, slides }: { view: SetView; onChange: (view: SetView) => void; slides?: ReactNode }) {
  return (
    <div className="set-view-switch">
      <div className="capo-switch" role="group" aria-label="View">
        <button
          className={`secondary ${view === 'charts' ? 'chart-toggle-active' : ''}`}
          aria-pressed={view === 'charts'}
          onClick={() => onChange('charts')}
          title="The chord charts"
        >
          Chords
        </button>
        <button
          className={`secondary ${view === 'lyrics' ? 'chart-toggle-active' : ''}`}
          aria-pressed={view === 'lyrics'}
          onClick={() => onChange('lyrics')}
          title="Just the words, to read or copy"
        >
          Lyrics
        </button>
      </div>
      {slides}
    </div>
  );
}
