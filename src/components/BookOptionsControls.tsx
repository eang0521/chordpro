import type { SongListOptions } from '../lib/bookOptions';

interface Props<T extends SongListOptions> {
  value: T;
  onChange: (value: T) => void;
  /** Offers the share link's QR code. */
  qrCode?: boolean;
  /** Loose sheets rather than a booklet: there's no cover, so the QR code goes with the contents. */
  sheets?: boolean;
}

/** The song order and contents of a booklet, or of charts on loose sheets (see SongListOptions). */
export function BookOptionsControls<T extends SongListOptions>({ value, onChange, qrCode, sheets }: Props<T>) {
  return (
    <>
      <select
        className="chart-font-select"
        aria-label="Song order"
        title="The order the songs print in, and are numbered in"
        value={value.order}
        onChange={(e) => onChange({ ...value, order: e.target.value as SongListOptions['order'] })}
      >
        <option value="set">Songs in set order</option>
        <option value="alphabetical">Songs A to Z</option>
      </select>
      <select
        className="chart-font-select"
        aria-label="Contents"
        title={sheets ? 'A page listing the songs by number' : 'The list of songs after the cover'}
        value={value.contents}
        onChange={(e) => onChange({ ...value, contents: e.target.value as SongListOptions['contents'] })}
      >
        <option value="alphabetical">Contents A to Z</option>
        <option value="book">{sheets ? 'Contents in song order' : 'Contents in book order'}</option>
        <option value="none">No contents</option>
      </select>
      {value.contents !== 'none' && (
        <label
          className="chart-line-spacing chart-check"
          title={sheets ? 'The contents after the last song instead of before the first' : 'The contents on the back page instead of after the cover, when they fit on one page'}
        >
          <input type="checkbox" checked={value.contentsOnBack} onChange={(e) => onChange({ ...value, contentsOnBack: e.target.checked })} />
          <span>{sheets ? 'Contents at the back' : 'Contents on the back'}</span>
        </label>
      )}
      {qrCode && (!sheets || value.contents !== 'none') && (
        <label
          className="chart-line-spacing chart-check"
          title={`The set's share link as a QR code at the foot of the ${sheets ? 'contents' : 'cover'}, to scan with a phone. Turns on sharing by link if it's off`}
        >
          <input type="checkbox" checked={value.qrCode} onChange={(e) => onChange({ ...value, qrCode: e.target.checked })} />
          <span>{sheets ? 'QR code on the contents' : 'QR code on the cover'}</span>
        </label>
      )}
    </>
  );
}
