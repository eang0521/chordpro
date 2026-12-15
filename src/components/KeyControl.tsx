import type { KeyName } from '../types';
import { transposeKey } from '../lib/musicTheory';
import { KeySelect } from './KeySelect';

interface Props {
  songKey: KeyName;
  onChange: (key: KeyName) => void;
  /** Also lists the other kind of key (major or minor). */
  allowMinorSwitch?: boolean;
}

/**
 * Sets the song's key. Chords are stored relative to the key, so changing it transposes every
 * chord in the song — the half-step buttons are shortcuts for moving up or down one key.
 */
export function KeyControl({ songKey, onChange, allowMinorSwitch }: Props) {
  return (
    <div className="key-control">
      <span>Key</span>
      <button
        className="secondary"
        onClick={() => onChange(transposeKey(songKey, -1))}
        aria-label="Transpose down a half step"
        title="Transpose down a half step"
      >
        &minus;
      </button>
      <KeySelect value={songKey} onChange={onChange} both={allowMinorSwitch} aria-label="Song key" />
      <button
        className="secondary"
        onClick={() => onChange(transposeKey(songKey, 1))}
        aria-label="Transpose up a half step"
        title="Transpose up a half step"
      >
        +
      </button>
    </div>
  );
}
