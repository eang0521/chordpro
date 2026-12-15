import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { ArrangementEntry, KeyName, SongCredits } from '../types';
import type { BlockMap } from '../lib/arrangement';
import type { PrintOptions } from '../lib/pageLayout';
import { deriveFlatSyllables } from '../lib/arrangement';
import { ChordChartView } from './ChordChartView';
import { ExportView } from './ExportView';
import { KeyControl } from './KeyControl';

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
}: Props) {
  const [view, setView] = useState<'chart' | 'chordpro'>('chart');
  const flatSyllables = useMemo(() => deriveFlatSyllables(blocks, arrangement), [blocks, arrangement]);

  return (
    <div>
      <div className="toolbar">
        {back}
        {versions}
        <button className="secondary" onClick={() => setView(view === 'chart' ? 'chordpro' : 'chart')}>
          {view === 'chart' ? 'Show ChordPro' : 'Show chart'}
        </button>
        {/* The chart has its own key control. */}
        {view === 'chordpro' && <KeyControl songKey={songKey} onChange={onSongKeyChange} allowMinorSwitch={allowMinorSwitch} />}
        <span className="toolbar-spacer" />
        {actions}
      </div>
      {notices}

      {view === 'chordpro' ? (
        <ExportView
          // Remount on a key change so the ChordPro text is regenerated in the new key.
          key={songKey}
          readOnly
          song={{ title, key: songKey, syllables: flatSyllables, credits }}
          blocks={blocks}
          arrangement={arrangement}
          fontId={fontId}
          onFontIdChange={onFontIdChange}
          lineSpacing={lineSpacing}
          onLineSpacingChange={onLineSpacingChange}
          printOptions={printOptions}
          onPrintOptionsChange={onPrintOptionsChange}
        />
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
        />
      )}
    </div>
  );
}
