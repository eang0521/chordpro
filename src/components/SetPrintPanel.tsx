import type { SetSongDocument } from '../lib/setStore';
import { inChartMode } from '../lib/setStore';
import type { PrintOptions } from '../lib/pageLayout';
import { makeSetPdf } from '../lib/setPdf';
import { usePdfOutput } from '../hooks/usePdfOutput';
import type { SetView } from '../hooks/useSetView';
import { useBookOptions } from '../hooks/useBookOptions';
import { useLyricsOptions } from '../hooks/useLyricsOptions';
import { CapoChartsSwitch } from './CapoControls';
import { PdfButtons } from './PdfButtons';
import { MenuPanel } from './RowMenu';
import { BookOptionsControls } from './BookOptionsControls';
import { SetViewSwitch } from './SetLyrics';
import { SlidesButton } from './SlidePresenter';

interface Props {
  /** The set's name, for the PDF's title and file name. */
  name: string;
  /** The set's songs in order, each in the set's key with its capo, loaded fresh for each PDF. */
  loadSongs: () => Promise<SetSongDocument[]>;
  /** Nothing to print yet. */
  empty: boolean;
  /** Chord charts or lyrics: what's shown below, and what Print and Download PDF make. */
  view: SetView;
  onViewChange: (view: SetView) => void;
  /** Standard charts, or each song with its capo. Also what the charts below show. */
  capoCharts: boolean;
  onCapoChartsChange: (capoCharts: boolean) => void;
  /** The sheet every song prints on. Also what the charts below show. */
  printOptions: PrintOptions;
  onPrintOptionsChange: (printOptions: PrintOptions) => void;
  /** For a set being edited: every song's choruses and turns written out once (true), or each
   * time (false). `mixed` when some songs are and some aren't. */
  repeatsOnce?: { value: boolean | 'mixed'; onChange: (on: boolean) => void };
  /** For a set being edited: saves a song's slides as edited for the set (by its place in the
   * set), or undefined for the slides made from its words. */
  onEditSlides?: (entry: number, text: string | undefined) => void;
  /** The set's share link, for a QR code on a booklet's cover: turning on sharing by link first if
   * it's off, and null if that failed. Without it, there's no QR code option. */
  shareUrl?: () => Promise<string | null>;
}

/** How a set's chord charts print: one choice standing for the sheet and how it's put together. */
type ChartFormat = 'letter' | 'letter-double' | 'half' | 'half-two-up' | 'booklet';

function formatOf(o: PrintOptions): ChartFormat {
  if (o.paper === 'letter') return o.doubleSided ? 'letter-double' : 'letter';
  if (o.booklet) return 'booklet';
  return o.twoUp ? 'half-two-up' : 'half';
}

function withFormat(o: PrintOptions, format: ChartFormat): PrintOptions {
  const half = format === 'half' || format === 'half-two-up' || format === 'booklet';
  return {
    ...o,
    paper: half ? 'half' : 'letter',
    doubleSided: format === 'letter-double',
    twoUp: format === 'half-two-up',
    booklet: format === 'booklet',
  };
}

/**
 * A set's printing, for its chord charts and its lyrics alike: which to show and print, Print and
 * Download PDF, and one Layout menu for both. Lyrics print as a folded lyric book; charts on full
 * or half sheets, or as a folded booklet. The same on a set being edited and on a shared link.
 */
export function SetPrintPanel({ name, loadSongs, empty, view, onViewChange, capoCharts, onCapoChartsChange, printOptions, onPrintOptionsChange, repeatsOnce, onEditSlides, shareUrl }: Props) {
  const [bookOptions, setBookOptions] = useBookOptions();
  const [lyricsOptions] = useLyricsOptions();
  const lyrics = view === 'lyrics';
  const format = formatOf(printOptions);
  const booklet = lyrics || format === 'booklet';
  const output = usePdfOutput(async () => {
    let qrUrl: string | undefined;
    if (booklet && bookOptions.qrCode && shareUrl) {
      const url = await shareUrl();
      if (!url) throw new Error("Couldn't turn on sharing for the QR code");
      // Opens on what the booklet is: a lyric book's on the lyrics, a chart booklet's on the charts.
      qrUrl = `${url}/${lyrics ? 'lyrics' : 'charts'}`;
    }
    if (lyrics) {
      const { makeLyricBook } = await import('../lib/lyricBook');
      return makeLyricBook(name, await loadSongs(), { sectionNames: lyricsOptions.sectionNames }, bookOptions, qrUrl);
    }
    return makeSetPdf(name, inChartMode(await loadSongs(), capoCharts), printOptions, bookOptions, qrUrl);
  });
  const check = (label: string, title: string, checked: boolean, onChange: (on: boolean) => void) => (
    <label className="chart-line-spacing chart-check" title={title}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );

  return (
    <section className="panel set-print" aria-label="Print">
      <div className="set-print-options">
        <SetViewSwitch
          view={view}
          onChange={onViewChange}
          slides={
            <>
              {/* Every section each time it's sung, even a chorus the charts write out once. */}
              <SlidesButton
                title={name.trim() || 'Untitled set'}
                disabled={empty}
                songs={async () =>
                  (await loadSongs()).map((doc) => ({
                    title: doc.title,
                    blocks: doc.blocks,
                    arrangement: doc.lyricsArrangement ?? doc.arrangement,
                    credits: doc.credits,
                    customSlides: doc.customSlides,
                    sectionEdits: doc.slides,
                    entry: doc.entryIndex,
                  }))
                }
                onEditSong={onEditSlides && ((song, text) => song.entry !== undefined && onEditSlides(song.entry, text))}
              />
            </>
          }
        />
        {!lyrics && <CapoChartsSwitch capoCharts={capoCharts} onChange={onCapoChartsChange} />}
        <PdfButtons output={output} disabled={empty} />
        <MenuPanel text="Layout" label="Paper and printing">
          {lyrics ? (
            <span className="hint set-print-format">Folded booklet (half pages)</span>
          ) : (
            <select
              className="chart-font-select"
              aria-label="Format"
              title="The sheet the charts print on, and how they're put together"
              value={format}
              onChange={(e) => onPrintOptionsChange(withFormat(printOptions, e.target.value as ChartFormat))}
            >
              <option value="letter">Full sheets</option>
              <option value="letter-double">Full sheets, double-sided</option>
              <option value="half">Half sheets</option>
              <option value="half-two-up">Half sheets, 2 per page</option>
              <option value="booklet">Folded booklet</option>
            </select>
          )}
          {booklet && <BookOptionsControls value={bookOptions} onChange={setBookOptions} qrCode={!!shareUrl} />}
          {repeatsOnce && (
            <label className="chart-line-spacing chart-check" title="Every song: each chorus and turn written out every time. Off: only the first time, to save paper">
                <input
                  type="checkbox"
                  checked={repeatsOnce.value === false}
                  ref={(el) => void (el && (el.indeterminate = repeatsOnce.value === 'mixed'))}
                  onChange={(e) => repeatsOnce.onChange(!e.target.checked)}
                />
                <span>Repeat choruses and turns</span>
              </label>
          )}
          {!lyrics &&
            printOptions.paper === 'half' &&
            check('Chords on first verse only', 'Later verses print just their lyrics, to save room', printOptions.collapseVerseChords, (on) =>
              onPrintOptionsChange({ ...printOptions, collapseVerseChords: on }),
            )}
          {booklet && <p className="hint set-print-format">Print double-sided, flipping on the short edge, then fold the stack in half and staple.</p>}
        </MenuPanel>
      </div>
      {output.error && <p className="hint library-error">{output.error}</p>}
    </section>
  );
}
