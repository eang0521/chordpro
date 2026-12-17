import type { BookOptions } from '../lib/bookOptions';

/** A booklet's song order and contents (see BookOptions), and with `qrCode`, whether its cover
 * has the share link's QR code. */
export function BookOptionsControls({ value, onChange, qrCode }: { value: BookOptions; onChange: (value: BookOptions) => void; qrCode?: boolean }) {
  return (
    <>
      <select
        className="chart-font-select"
        aria-label="Song order"
        title="The order the songs go in the booklet, numbered in that order"
        value={value.order}
        onChange={(e) => onChange({ ...value, order: e.target.value as BookOptions['order'] })}
      >
        <option value="set">Songs in set order</option>
        <option value="alphabetical">Songs A to Z</option>
      </select>
      <select
        className="chart-font-select"
        aria-label="Contents"
        title="The list of songs after the cover"
        value={value.contents}
        onChange={(e) => onChange({ ...value, contents: e.target.value as BookOptions['contents'] })}
      >
        <option value="alphabetical">Contents A to Z</option>
        <option value="book">Contents in book order</option>
        <option value="none">No contents</option>
      </select>
      {value.contents !== 'none' && (
        <label className="chart-line-spacing chart-check" title="The contents on the back page instead of after the cover, when they fit on one page">
          <input type="checkbox" checked={value.contentsOnBack} onChange={(e) => onChange({ ...value, contentsOnBack: e.target.checked })} />
          <span>Contents on the back</span>
        </label>
      )}
      {qrCode && (
        <label
          className="chart-line-spacing chart-check"
          title="The set's share link as a QR code at the foot of the cover, to scan with a phone. Turns on sharing by link if it's off"
        >
          <input type="checkbox" checked={value.qrCode} onChange={(e) => onChange({ ...value, qrCode: e.target.checked })} />
          <span>QR code on the cover</span>
        </label>
      )}
    </>
  );
}
