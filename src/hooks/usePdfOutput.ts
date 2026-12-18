import { useState } from 'react';
import { downloadBlob } from '../lib/download';
import { beginPrint } from '../lib/print';

/** A finished PDF and the name it downloads as. */
export interface MadePdf {
  blob: Blob;
  filename: string;
}

/**
 * Print and Download PDF for one chart or a whole set, from the same PDF: `make` builds it each
 * time either is clicked. `busy` says which is under way, and `error` why the last one failed.
 */
export function usePdfOutput(make: () => Promise<MadePdf>, what = 'PDF') {
  const [busy, setBusy] = useState<'print' | 'download' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(kind: 'print' | 'download') {
    // Started before the PDF is made, from the click itself (see beginPrint).
    const job = kind === 'print' ? beginPrint() : null;
    setBusy(kind);
    setError(null);
    try {
      const pdf = await make();
      if (job) job.print(pdf.blob);
      else downloadBlob(pdf.blob, pdf.filename);
    } catch {
      job?.cancel();
      setError(`Couldn't make the ${what}. Check your connection and try again.`);
    } finally {
      setBusy(null);
    }
  }

  return {
    busy,
    error,
    print: () => void run('print'),
    download: () => void run('download'),
  };
}
