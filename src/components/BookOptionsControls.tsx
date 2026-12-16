import type { BookOptions } from '../lib/bookOptions';

/** A booklet's song order and contents (see BookOptions). */
export function BookOptionsControls({ value, onChange }: { value: BookOptions; onChange: (value: BookOptions) => void }) {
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
    </>
  );
}
