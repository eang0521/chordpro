import type { SetSongDocument } from '../lib/setStore';
import { inChartMode } from '../lib/setStore';
import type { PrintOptions } from '../lib/pageLayout';
import { makeSetLyricSheets, makeSetLyricSheetsWordDoc, makeSetPdf, makeSetWordDoc } from '../lib/setPdf';
import { isNumbered, type LyricsFormat } from '../lib/bookOptions';
import { usePdfOutput } from '../hooks/usePdfOutput';
import type { SetView } from '../hooks/useSetView';
import { useBookOptions, useChartSheetOptions } from '../hooks/useBookOptions';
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
  /** The set's share link, for a QR code on a booklet's cover or the charts' contents: turning on sharing by link first if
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
 * Download PDF, and one Layout menu for both. Lyrics print as a folded lyric book, on its half
 * sheets, or like the charts with no chords on full sheets; charts on full or half sheets, or as a
 * folded booklet, in set order or A to Z, numbered and with contents if wanted. The same on a set being edited and on a shared link.
 */
export function SetPrintPanel({ name, loadSongs, empty, view, onViewChange, capoCharts, onCapoChartsChange, printOptions, onPrintOptionsChange, repeatsOnce, onEditSlides, shareUrl }: Props) {
  const [bookOptions, setBookOptions] = useBookOptions();
  const [sheetList, setSheetList] = useChartSheetOptions();
  const [lyricsOptions] = useLyricsOptions();
  const lyrics = view === 'lyrics';
  const format = formatOf(printOptions);
  const lyricsFormat = bookOptions.lyricsFormat;
  // Lyric sheets: the charts' layout with no chords, rather than a book.
  const lyricSheets = lyrics && (lyricsFormat === 'letter' || lyricsFormat === 'letter-double' || lyricsFormat === 'half-two-up');
  const sheetOptions = {
    sectionNames: lyricsOptions.sectionNames,
    doubleSided: lyricsFormat === 'letter-double',
    twoUp: lyricsFormat === 'half-two-up',
  };
  const booklet = lyrics ? !lyricSheets : format === 'booklet';
  // Charts on loose sheets, with contents and an order of their own.
  const chartSheets = !lyrics && !booklet;
  // The QR code on the cover (or the loose sheets' contents), when it has one.
  const coverQr = async (): Promise<string | undefined> => {
    const wanted = chartSheets ? sheetList.qrCode && sheetList.contents !== 'none' : booklet && bookOptions.qrCode;
    if (!wanted || !shareUrl) return undefined;
    const url = await shareUrl();
    if (!url) throw new Error("Couldn't turn on sharing for the QR code");
    // Opens on what the booklet is: a lyric book's on the lyrics, a chart booklet's on the charts.
    return `${url}/${lyrics ? 'lyrics' : 'charts'}`;
  };
  const output = usePdfOutput(async () => {
    if (lyricSheets) return makeSetLyricSheets(name, await loadSongs(), sheetOptions);
    const qrUrl = await coverQr();
    if (lyrics) {
      const { makeLyricBook } = await import('../lib/lyricBook');
      return makeLyricBook(name, await loadSongs(), { sectionNames: lyricsOptions.sectionNames }, bookOptions, qrUrl);
    }
    return makeSetPdf(name, inChartMode(await loadSongs(), capoCharts), printOptions, bookOptions, sheetList, qrUrl);
  });
  // The same as a Word document, to edit: the lyric book on half pages, or the charts on letter pages.
  const word = usePdfOutput(async () => {
    if (lyricSheets) return makeSetLyricSheetsWordDoc(name, await loadSongs(), sheetOptions);
    if (lyrics) {
      const { makeLyricBookDocx } = await import('../lib/lyricBookDocx');
      return makeLyricBookDocx(name, await loadSongs(), { sectionNames: lyricsOptions.sectionNames }, bookOptions, await coverQr());
    }
    const list = chartSheets ? sheetList : { ...bookOptions, numbered: true };
    return makeSetWordDoc(name, inChartMode(await loadSongs(), capoCharts), list, await coverQr());
  }, 'Word document');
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
        <button
          className="secondary"
          disabled={empty || word.busy !== null}
          onClick={word.download}
          title={
            lyricSheets
              ? 'The lyrics as a Word document on letter pages, to edit before printing'
              : lyrics
                ? 'The lyric book as a Word document on half pages, to edit before printing'
                : 'The charts as a Word document on letter pages, to edit before printing'
          }
        >
          {word.busy === 'download' ? 'Making Word doc…' : 'Download Word'}
        </button>
        <MenuPanel text="Layout" label="Paper and printing">
          {lyrics ? (
            <select
              className="chart-font-select"
              aria-label="Format"
              title="A song to each full sheet like the charts, two half pages side by side on each sheet, one half page to each half sheet, or folded into a booklet"
              value={lyricsFormat}
              onChange={(e) => setBookOptions({ ...bookOptions, lyricsFormat: e.target.value as LyricsFormat })}
            >
              <option value="letter">Full sheets</option>
              <option value="letter-double">Full sheets, double-sided</option>
              <option value="half">Half sheets</option>
              <option value="half-two-up">Half sheets, 2 per page</option>
              <option value="booklet">Folded booklet</option>
            </select>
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
          {chartSheets && (
            <>
              <BookOptionsControls value={sheetList} onChange={setSheetList} qrCode={!!shareUrl} sheets />
              <label
                className="chart-line-spacing chart-check"
                title={sheetList.contents === 'none' ? "Each song's number before its title" : 'The contents list the songs by number, so they are always numbered'}
              >
                <input
                  type="checkbox"
                  checked={isNumbered(sheetList)}
                  disabled={sheetList.contents !== 'none'}
                  onChange={(e) => setSheetList({ ...sheetList, numbered: e.target.checked })}
                />
                <span>Number the songs</span>
              </label>
            </>
          )}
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
          {booklet && !(lyrics && lyricsFormat === 'half') && (
            <p className="hint set-print-format">Print double-sided, flipping on the short edge, then fold the stack in half and staple.</p>
          )}
          {lyrics && lyricsFormat === 'half' && <p className="hint set-print-format">Print on half-letter paper (5.5 × 8.5 in), one page to each sheet.</p>}
          {lyricsFormat === 'half-two-up' && lyricSheets && (
            <p className="hint set-print-format">Two half pages side by side on each letter sheet, to cut in half.</p>
          )}
          {lyricsFormat === 'letter-double' && lyricSheets && (
            <p className="hint set-print-format">Print double-sided, flipping on the long edge. A song longer than a page starts on a left-hand page, so it's all open at once.</p>
          )}
        </MenuPanel>
      </div>
      {output.error && <p className="hint library-error">{output.error}</p>}
      {word.error && <p className="hint library-error">{word.error}</p>}
    </section>
  );
}
