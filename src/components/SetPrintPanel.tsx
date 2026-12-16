import type { SetSongDocument } from '../lib/setStore';
import { inChartMode } from '../lib/setStore';
import type { PrintOptions } from '../lib/pageLayout';
import { makeSetPdf } from '../lib/setPdf';
import { usePdfOutput } from '../hooks/usePdfOutput';
import { CapoChartsSwitch } from './CapoControls';
import { PrintOptionsControls } from './PrintOptionsControls';
import { PdfButtons } from './PdfButtons';
import { MenuPanel } from './RowMenu';
import { BookOptionsControls } from './BookOptionsControls';
import { useBookOptions } from '../hooks/useBookOptions';

interface Props {
  /** The set's name, for the PDF's title and file name. */
  name: string;
  /** The set's songs in order, each in the set's key with its capo, loaded fresh for each PDF. */
  loadSongs: () => Promise<SetSongDocument[]>;
  /** Nothing to print yet. */
  empty: boolean;
  /** Standard charts, or each song with its capo. Also what the charts below show. */
  capoCharts: boolean;
  onCapoChartsChange: (capoCharts: boolean) => void;
  /** The sheet every song prints on. Also what the charts below show. */
  printOptions: PrintOptions;
  onPrintOptionsChange: (printOptions: PrintOptions) => void;
  /** For a set being edited: every song's choruses and turns written out once (true), or each
   * time (false). `mixed` when some songs are and some aren't. */
  repeatsOnce?: { value: boolean | 'mixed'; onChange: (on: boolean) => void };
}

/**
 * How a set prints, and printing it: the chart type and sheet, then Print (straight to the
 * printer) or Download PDF (the same PDF, as a file). The same on a set being edited and on one
 * opened from its share link.
 */
export function SetPrintPanel({ name, loadSongs, empty, capoCharts, onCapoChartsChange, printOptions, onPrintOptionsChange, repeatsOnce }: Props) {
  const [bookOptions, setBookOptions] = useBookOptions();
  const output = usePdfOutput(async () => makeSetPdf(name, inChartMode(await loadSongs(), capoCharts), printOptions, bookOptions));

  return (
    <section className="panel set-print" aria-label="Print">
      {/* The same as a song's chart toolbar: what kind of chart, printing, and the sheet in Layout. */}
      <div className="set-print-options">
        <CapoChartsSwitch capoCharts={capoCharts} onChange={onCapoChartsChange} />
        <PdfButtons output={output} disabled={empty} />
        <MenuPanel text="Layout" label="Paper and printing">
          {repeatsOnce && (
            <label className="chart-line-spacing chart-check" title="Every song: each chorus and turn written out every time. Off: only the first time">
              <input
                type="checkbox"
                checked={repeatsOnce.value === false}
                ref={(el) => void (el && (el.indeterminate = repeatsOnce.value === 'mixed'))}
                onChange={(e) => repeatsOnce.onChange(!e.target.checked)}
              />
              <span>Repeat choruses and turns</span>
            </label>
          )}
          <PrintOptionsControls value={printOptions} onChange={onPrintOptionsChange} showFit={false} showDoubleSided showBooklet showRepeatsOnce={false} />
          {printOptions.paper === 'half' && printOptions.booklet && <BookOptionsControls value={bookOptions} onChange={setBookOptions} />}
        </MenuPanel>
      </div>
      {output.error && <p className="hint library-error">{output.error}</p>}
    </section>
  );
}
