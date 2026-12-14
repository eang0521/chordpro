import type { usePdfOutput } from '../hooks/usePdfOutput';

/** Print (straight to the printer) and Download PDF (the same PDF, as a file), side by side. */
export function PdfButtons({ output, disabled = false }: { output: ReturnType<typeof usePdfOutput>; disabled?: boolean }) {
  const off = disabled || output.busy !== null;
  return (
    <>
      <button disabled={off} onClick={output.print}>
        {output.busy === 'print' ? 'Getting it ready…' : 'Print'}
      </button>
      <button className="secondary" disabled={off} onClick={output.download}>
        {output.busy === 'download' ? 'Making PDF…' : 'Download PDF'}
      </button>
    </>
  );
}
