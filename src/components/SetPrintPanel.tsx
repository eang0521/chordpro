import type { SetSongDocument } from '../lib/setStore';
import { inChartMode } from '../lib/setStore';
import type { PrintOptions } from '../lib/pageLayout';
import { makeSetPdf } from '../lib/setPdf';
import { usePdfOutput } from '../hooks/usePdfOutput';
import { CapoChartsSwitch } from './CapoControls';
import { PrintOptionsControls } from './PrintOptionsControls';
import { PdfButtons } from './PdfButtons';
import { MenuPanel } from './RowMenu';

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
}

/**
 * How a set prints, and printing it: the chart type and sheet, then Print (straight to the
 * printer) or Download PDF (the same PDF, as a file). The same on a set being edited and on one
 * opened from its share link.
 */
export function SetPrintPanel({ name, loadSongs, empty, capoCharts, onCapoChartsChange, printOptions, onPrintOptionsChange }: Props) {
  const output = usePdfOutput(async () => makeSetPdf(name, inChartMode(await loadSongs(), capoCharts), printOptions));

  return (
    <section className="panel set-print" aria-label="Print">
      {/* The same as a song's chart toolbar: what kind of chart, printing, and the sheet in Layout. */}
      <div className="set-print-options">
        <CapoChartsSwitch capoCharts={capoCharts} onChange={onCapoChartsChange} />
        <PdfButtons output={output} disabled={empty} />
        <MenuPanel text="Layout" label="Paper and printing">
          <PrintOptionsControls value={printOptions} onChange={onPrintOptionsChange} showFit={false} showDoubleSided />
        </MenuPanel>
      </div>
      {output.error && <p className="hint library-error">{output.error}</p>}
    </section>
  );
}
