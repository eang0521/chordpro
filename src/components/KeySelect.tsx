import type { KeyName } from '../types';
import { MAJOR_KEYS, MINOR_KEYS, keyLabel, keysLike } from '../lib/musicTheory';

interface Props {
  value: KeyName;
  onChange: (key: KeyName) => void;
  /** Lists major and minor keys both; otherwise only keys of the same kind as `value`. */
  both?: boolean;
  /** "G" rather than "G Major" (Em stays Em). */
  short?: boolean;
  'aria-label'?: string;
}

/** A key dropdown, labeled "G Major" / "E Minor". */
export function KeySelect({ value, onChange, both, short, 'aria-label': ariaLabel }: Props) {
  const option = (k: KeyName) => (
    <option key={k} value={k}>
      {short ? k : keyLabel(k)}
    </option>
  );
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as KeyName)} aria-label={ariaLabel}>
      {both ? (
        <>
          <optgroup label="Major">{MAJOR_KEYS.map(option)}</optgroup>
          <optgroup label="Minor">{MINOR_KEYS.map(option)}</optgroup>
        </>
      ) : (
        keysLike(value).map(option)
      )}
    </select>
  );
}
