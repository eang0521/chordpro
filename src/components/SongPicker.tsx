import { useId, useMemo, useRef, useState } from 'react';
import type { SongSummary } from '../lib/songStore';
import { fold } from '../lib/versionCategories';

interface Props {
  /** The user's songs, every version; null while they load. */
  songs: SongSummary[] | null;
  onPick: (song: SongSummary) => void;
}

// The most matches listed at once; typing more narrows them down.
const MAX_SHOWN = 50;

const titleOf = (song: SongSummary) => song.title.trim() || 'Untitled';

/**
 * Finds a song to add to a set by typing part of its title or version name ("cityalight",
 * "holy god"), then a click or Enter. The box clears after each pick and stays open, so a whole
 * set goes in one song after another.
 */
export function SongPicker({ songs, onPick }: Props) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const matches = useMemo(() => {
    if (!songs) return [];
    const q = fold(query.trim());
    const words = q.split(/\s+/).filter(Boolean);
    return songs
      .filter((s) => {
        const text = fold(`${s.title} ${s.versionName}`);
        return words.every((w) => text.includes(w));
      })
      .sort((a, b) => {
        // Titles starting with what's typed come first, then alphabetical (numbers as numbers).
        const starts = (s: SongSummary) => (q && fold(titleOf(s)).startsWith(q) ? 0 : 1);
        return (
          starts(a) - starts(b) ||
          titleOf(a).localeCompare(titleOf(b), undefined, { numeric: true, sensitivity: 'base' }) ||
          a.versionName.localeCompare(b.versionName)
        );
      })
      .slice(0, MAX_SHOWN);
  }, [songs, query]);

  function pick(song: SongSummary) {
    onPick(song);
    setQuery('');
    setActive(0);
    inputRef.current?.focus();
  }

  const empty = songs !== null && songs.length === 0;
  const showList = open && !empty && songs !== null;

  return (
    <div className="song-picker">
      <label className="field song-picker-field">
        <span>Add a song</span>
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && matches[active] ? `${listId}-${active}` : undefined}
          placeholder={empty ? 'Your library is empty' : songs ? 'Search your songs by title or version' : 'Loading songs…'}
          disabled={!songs || empty}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          // Late enough for a click on the list to land first.
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpen(true);
              setActive((i) => Math.min(i + 1, matches.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            } else if (e.key === 'Enter' && showList && matches[active]) {
              e.preventDefault();
              pick(matches[active]);
            } else if (e.key === 'Escape' && open) {
              // Closes the list, not whatever dialog or page is behind it.
              e.stopPropagation();
              setOpen(false);
            }
          }}
        />
      </label>
      {showList && (
        <ul className="song-picker-list" id={listId} role="listbox" aria-label="Songs">
          {matches.length === 0 && <li className="song-picker-none">No songs match &ldquo;{query}&rdquo;.</li>}
          {matches.map((song, i) => (
            <li
              key={song.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={`song-picker-option ${i === active ? 'active' : ''}`}
              // Before the input's blur, which would close the list.
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(song)}
            >
              <span className="song-picker-title">{titleOf(song)}</span>
              <span className="song-picker-meta">
                {song.versionName.trim() && <span>{song.versionName.trim()}</span>}
                {song.keys.length > 0 && <span>{song.keys.join('-')}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
