import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { ArrangementEntry, KeyName, SectionSlideEdit, SongCredits, SongSlideEdits } from '../types';
import type { BlockMap } from '../lib/arrangement';
import type { PrintOptions } from '../lib/pageLayout';
import { deriveFlatSyllables } from '../lib/arrangement';
import { ChordChartView } from './ChordChartView';
import { songKeysOf } from '../lib/chordChart';
import { ExportView } from './ExportView';
import { KeyControl } from './KeyControl';
import { SlidesButton } from './SlidePresenter';
import { SetLyrics, SetViewSwitch } from './SetLyrics';
import { useSetView } from '../hooks/useSetView';

interface Props {
  title: string;
  songKey: KeyName;
  onSongKeyChange: (key: KeyName) => void;
  /** Offers the other kind of key (major or minor) too, for the song's own editor. Elsewhere the
   * key only transposes. */
  allowMinorSwitch?: boolean;
  blocks: BlockMap;
  arrangement: ArrangementEntry[];
  credits: SongCredits;
  fontId: string;
  onFontIdChange: (id: string) => void;
  lineSpacing: number;
  onLineSpacingChange: (value: number) => void;
  printOptions: PrintOptions;
  onPrintOptionsChange: (value: PrintOptions) => void;
  /** The way back, at the start of the toolbar. */
  back: ReactNode;
  /** The version dropdown, beside the way back. */
  versions?: ReactNode;
  /** What can be done with the song, at the end of the toolbar. */
  actions: ReactNode;
  /** Messages about those actions (a failed save, say), shown under the toolbar. */
  notices?: ReactNode;
  /** A guitarist's capo: the chart shows the shapes they play. */
  capo?: number;
  /** Offers a capo picker on the chart. */
  onCapoChange?: (capo: number) => void;
  /** The sections as the slides show them, every time each is sung, when the chart's arrangement
   * leaves repeats off (a song opened from a set). Unset: `arrangement`. */
  slideArrangement?: ArrangementEntry[];
  /** The song's edited sections' slides. */
  slideEdits?: SongSlideEdits;
  /** The slides as edited for a set (reflow text), replacing the song's own. */
  setSlides?: string;
  /** Offers editing the slides section by section, for the song everywhere it's used. */
  onEditSlideSection?: (blockId: string, edit: SectionSlideEdit | undefined) => void;
}

/**
 * A finished song to read: the chart in page layout, the way it prints, with the ChordPro text
 * a click away. Used for public songs and for opening a song from My Songs.
 */
export function SongSheet({
  title,
  songKey,
  onSongKeyChange,
  allowMinorSwitch,
  blocks,
  arrangement,
  credits,
  fontId,
  onFontIdChange,
  lineSpacing,
  onLineSpacingChange,
  printOptions,
  onPrintOptionsChange,
  back,
  versions,
  actions,
  notices,
  capo,
  onCapoChange,
  slideArrangement,
  slideEdits,
  setSlides,
  onEditSlideSection,
}: Props) {
  // The chart (as pages, or compact) or its ChordPro text: one switch above it picks.
  const [view, setView] = useState<'page' | 'compact' | 'chordpro'>('page');
  // Chords or lyrics, as this viewer last chose for songs and sets alike.
  const [shown, setShown] = useSetView();
  const flatSyllables = useMemo(() => deriveFlatSyllables(blocks, arrangement), [blocks, arrangement]);

  return (
    <div>
      <div className="toolbar">
        {back}
        {versions}
        <span className="toolbar-spacer" />
        {actions}
      </div>
      {notices}
      <div className="song-view-row">
        <SetViewSwitch
          view={shown}
          onChange={setShown}
          slides={
            <SlidesButton
              title={title.trim() || 'Untitled'}
              songs={[{ title, blocks, arrangement: slideArrangement ?? arrangement, credits, sectionEdits: slideEdits, customSlides: setSlides }]}
              onEditSection={onEditSlideSection}
            />
          }
        />
      </div>

      {shown === 'lyrics' ? (
        <SetLyrics single songs={[{ title, blocks, arrangement, lyricsArrangement: slideArrangement }]} />
      ) : view === 'chordpro' ? (
        <>
        {/* The chart has its own key control and view switch; the text gets the same. */}
        <div className="chart-panel-actions chordpro-view-actions">
          <KeyControl songKey={songKey} onChange={onSongKeyChange} allowMinorSwitch={allowMinorSwitch} />
          <span className="capo-switch" role="group" aria-label="Chart view">
            <button className="secondary" aria-pressed={false} onClick={() => setView('page')}>
              Page
            </button>
            <button className="secondary" aria-pressed={false} onClick={() => setView('compact')}>
              Compact
            </button>
            <button className="secondary chart-toggle-active" aria-pressed>
              ChordPro
            </button>
          </span>
        </div>
        <ExportView
          // Remount on a key change so the ChordPro text is regenerated in the new key.
          key={songKey}
          readOnly
          song={{ title, key: songKey, syllables: flatSyllables, credits }}
          keys={songKeysOf(blocks, arrangement, songKey)}
        />
        </>
      ) : (
        <ChordChartView
          inline
          title={title}
          songKey={songKey}
          onSongKeyChange={onSongKeyChange}
          allowMinorSwitch={allowMinorSwitch}
          blocks={blocks}
          arrangement={arrangement}
          fontId={fontId}
          onFontIdChange={onFontIdChange}
          lineSpacing={lineSpacing}
          onLineSpacingChange={onLineSpacingChange}
          printOptions={printOptions}
          onPrintOptionsChange={onPrintOptionsChange}
          credits={credits}
          capo={capo}
          onCapoChange={onCapoChange}
          view={view}
          onViewChange={setView}
          otherView={{ label: 'ChordPro', onSelect: () => setView('chordpro') }}
        />
      )}
    </div>
  );
}
