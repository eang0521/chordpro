import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SongStore, SongSummary } from '../lib/songStore';
import { newSongId, versionLabel } from '../lib/songDocument';
import { lastVersion } from '../lib/lastVersion';
import type { PublicSongStore, PublishedCopy } from '../lib/publicSongStore';
import { RowMenu } from './RowMenu';
import { KEY_NAMES, semitonesBetween } from '../lib/musicTheory';
import { formatEdited } from '../lib/dates';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { categoryKey, fold, versionCategories } from '../lib/versionCategories';
import { VersionFilter } from './VersionFilter';
import type { SetStore } from '../lib/setStore';
import { AddToSetDialog } from './AddToSetDialog';

interface Props {
  store: SongStore;
  /** Shown above the list, e.g. why a song couldn't be opened. */
  message: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  /** Given only to publishers: marks which songs are public (they publish from a song's page). */
  publicStore?: PublicSongStore | null;
  /** Offers Add to set on each song. */
  setStore?: SetStore | null;
  onOpenSet?: (id: string) => void;
}


type SortOrder = 'edited' | 'title' | 'title-desc' | 'key';

const SORT_OPTIONS: { value: SortOrder; label: string }[] = [
  { value: 'edited', label: 'Last edited' },
  { value: 'title', label: 'Title (A–Z)' },
  { value: 'title-desc', label: 'Title (Z–A)' },
  { value: 'key', label: 'Key' },
];

const SORT_KEY = 'chordpro-library-sort';

/** The remembered sort order for this browser (just a convenience — it's fine if it's lost). */
function loadSort(): SortOrder {
  try {
    const saved = localStorage.getItem(SORT_KEY);
    return SORT_OPTIONS.some((o) => o.value === saved) ? (saved as SortOrder) : 'edited';
  } catch {
    return 'edited';
  }
}

const titleOf = (song: SongSummary) => song.title.trim() || 'Untitled';
// Numbers sort as numbers ("Psalm 9" before "Psalm 150"), and case and accents are ignored.
const compareTitles = (a: SongSummary, b: SongSummary) =>
  titleOf(a).localeCompare(titleOf(b), undefined, { numeric: true, sensitivity: 'base' });
// Keys in pitch order from C (C, Db, D, ... B), going by the key each song starts in.
const keyRank = (song: SongSummary) => (song.keys[0] ? semitonesBetween(KEY_NAMES[0], song.keys[0]) : 12);

/** One row of the list: a song, shown by the version it opens on, with all the user's versions. */
interface SongRow extends SongSummary {
  versions: SongSummary[];
}

/**
 * The songs to list: those with a version in `category` (any, when null) matching `query` in a
 * title or version name. A song shown for its category opens on a version in it.
 */
function filterRows(rows: SongRow[], query: string, category: string | null): SongRow[] {
  const q = fold(query.trim());
  return rows.flatMap((row) => {
    const inCategory = category ? row.versions.filter((v) => categoryKey(v.versionName) === category) : row.versions;
    if (inCategory.length === 0) return [];
    if (q && !fold([row.title, ...row.versions.map((v) => `${v.title} ${v.versionName}`)].join(' ')).includes(q)) return [];
    if (inCategory.some((v) => v.id === row.id)) return [row];
    return [{ ...row, ...inCategory[0], updatedAt: row.updatedAt, versions: row.versions }];
  });
}

/** Groups versions into songs. A song opens on the version last opened here, or else the one
 * edited most recently; its row is dated by its most recent edit. */
function groupByWork(songs: SongSummary[]): SongRow[] {
  const byWork = new Map<string, SongSummary[]>();
  songs.forEach((s) => byWork.set(s.workId, [...(byWork.get(s.workId) ?? []), s]));
  return [...byWork.entries()].map(([workId, versions]) => {
    versions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const last = lastVersion(workId);
    const opensOn = versions.find((v) => last?.kind === 'own' && v.id === last.id) ?? versions[0];
    return { ...opensOn, updatedAt: versions[0].updatedAt, versions };
  });
}

function sortSongs<T extends SongSummary>(songs: T[], order: SortOrder): T[] {
  const sorted = [...songs];
  if (order === 'edited') sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  else if (order === 'title') sorted.sort(compareTitles);
  else if (order === 'title-desc') sorted.sort((a, b) => compareTitles(b, a));
  else sorted.sort((a, b) => keyRank(a) - keyRank(b) || compareTitles(a, b));
  return sorted;
}

export function SongLibrary({ store, message, onOpen, onNew, publicStore, setStore, onOpenSet }: Props) {
  const [songs, setSongs] = useState<SongSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<SongRow | null>(null);
  const [addingToSet, setAddingToSet] = useState<SongRow | null>(null);
  useEscapeKey(confirmDelete ? () => setConfirmDelete(null) : null);
  const [sortOrder, setSortOrder] = useState<SortOrder>(loadSort);
  // Which of these songs are public, by library song id (empty for non-publishers).
  const [published, setPublished] = useState<Map<string, PublishedCopy>>(new Map());
  const [query, setQuery] = useState('');
  // The version-name category shown (its key), or null for every song.
  const [category, setCategory] = useState<string | null>(null);
  const rows = useMemo(() => (songs ? groupByWork(songs) : null), [songs]);
  const categories = useMemo(() => versionCategories((rows ?? []).map((r) => r.versions.map((v) => v.versionName))), [rows]);
  // A category whose last version was renamed or deleted shows every song again.
  const activeCategory = categories.some((c) => c.key === category) ? category : null;
  const sortedSongs = useMemo(
    () => (rows ? sortSongs(filterRows(rows, query, activeCategory), sortOrder) : null),
    [rows, query, activeCategory, sortOrder],
  );

  function changeSort(order: SortOrder) {
    setSortOrder(order);
    try {
      localStorage.setItem(SORT_KEY, order);
    } catch {
      // Storage unavailable — the order just won't be remembered next time.
    }
  }

  const refresh = useCallback(async () => {
    try {
      setSongs(await store.list());
      setError(null);
    } catch {
      setError("Couldn't load your songs. Check your connection and try again.");
    }
  }, [store]);

  useEffect(() => {
    // Loads from an external system (the library) — the list arrives asynchronously.
    // oxlint-disable-next-line react/set-state-in-effect
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!publicStore) return;
    let cancelled = false;
    publicStore
      .listPublished()
      .then((found) => !cancelled && setPublished(found))
      .catch(() => {
        // Without it the songs just aren't marked as public.
      });
    return () => {
      cancelled = true;
    };
  }, [publicStore]);

  async function duplicate(song: SongSummary) {
    setBusyId(song.id);
    try {
      const doc = await store.get(song.id);
      if (!doc) throw new Error('missing');
      // A separate song of its own, not another version of this one (that's New version).
      const id = newSongId();
      await store.save({ ...doc, id, workId: id, versionName: '', title: `${doc.title.trim() || 'Untitled'} (copy)` });
      await refresh();
    } catch {
      setError(`Couldn't duplicate "${song.title || 'Untitled'}".`);
    } finally {
      setBusyId(null);
    }
  }

  async function remove(song: SongRow) {
    setConfirmDelete(null);
    setBusyId(song.id);
    try {
      // A public version goes with it: its public copy can't be edited once it's gone.
      for (const version of song.versions) {
        const copy = published.get(version.id);
        if (copy && publicStore) await publicStore.unpublish(copy.id);
        await store.delete(version.id);
      }
      await refresh();
    } catch {
      setError(`Couldn't delete "${song.title || 'Untitled'}".`);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="panel library">
      <div className="library-header">
        <h2>
          Your songs{' '}
          {/* Songs as listed below (a song's versions count once), and the versions when there
              are more of them. */}
          {rows && songs && (
            <span className="library-count">
              {rows.length} {rows.length === 1 ? 'song' : 'songs'}
              {songs.length > rows.length && ` · ${songs.length} versions`}
            </span>
          )}
        </h2>
        <div className="library-header-actions">
          {rows && rows.length > 1 && (
            <label className="library-sort">
              <span>Sort by</span>
              <select value={sortOrder} onChange={(e) => changeSort(e.target.value as SortOrder)}>
                {SORT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button onClick={onNew}>New song</button>
        </div>
      </div>

      {rows && rows.length > 1 && (
        <>
          <div className="library-filters">
            <input
              className="public-search"
              type="search"
              placeholder="Search titles and versions"
              aria-label="Search songs"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <VersionFilter categories={categories} value={activeCategory} onChange={setCategory} />
        </>
      )}

      {message && <p className="hint library-error">{message}</p>}
      {error && (
        <p className="hint library-error">
          {error}{' '}
          <button className="link-button" onClick={() => void refresh()}>
            Try again
          </button>
        </p>
      )}

      {songs === null && !error && <p className="hint">Loading your songs&hellip;</p>}
      {songs?.length === 0 && <p className="hint">No songs yet. Start one with New song.</p>}

      {rows && rows.length > 0 && sortedSongs?.length === 0 && (
        <p className="hint">
          No songs match.{' '}
          <button
            className="link-button"
            onClick={() => {
              setQuery('');
              setCategory(null);
            }}
          >
            Show all songs
          </button>
        </p>
      )}

      {sortedSongs && sortedSongs.length > 0 && (
        <ul className="library-list">
          {sortedSongs.map((song) => (
            <li key={song.id} className="library-item">
              <button className="library-open" disabled={busyId === song.id} onClick={() => onOpen(song.id)}>
                <span className="library-title">{song.title || 'Untitled'}</span>
                <span className="library-meta">
                  {song.keys.length > 0 && <span>Key {song.keys.join('-')}</span>}
                  {/* Filtered to a category, the version it opens on. */}
                  {song.versions.length > 1 && activeCategory && <span>{versionLabel(song.versionName)}</span>}
                  {song.versions.length > 1 ? (
                    <span>{song.versions.length} versions</span>
                  ) : (
                    song.versionName.trim() && <span>{versionLabel(song.versionName)}</span>
                  )}
                  <span>Edited {formatEdited(song.updatedAt)}</span>
                  {song.versions.length > 1 && song.versions.some((v) => published.has(v.id)) && (
                    <span className="library-public">
                      {song.versions.filter((v) => published.has(v.id)).length} public
                    </span>
                  )}
                  {song.versions.length === 1 && published.has(song.id) && <span className="library-public">Public</span>}
                </span>
              </button>
              <div className="library-actions">
                <RowMenu
                  label={`Actions for ${song.title || 'Untitled'}`}
                  disabled={busyId === song.id}
                  items={[
                    // The version the row opens on, in the key it's written in.
                    ...(setStore && onOpenSet ? [{ label: 'Add to set…', onSelect: () => setAddingToSet(song) }] : []),
                    { label: 'Duplicate', onSelect: () => void duplicate(song) },
                    { label: 'Delete', danger: true, onSelect: () => setConfirmDelete(song) },
                  ]}
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      {addingToSet && setStore && onOpenSet && (
        <AddToSetDialog
          setStore={setStore}
          song={{ id: addingToSet.id, title: addingToSet.title, versionName: addingToSet.versionName, key: addingToSet.keys[0] ?? 'C' }}
          onOpenSet={onOpenSet}
          onClose={() => setAddingToSet(null)}
        />
      )}

      {confirmDelete && (
        <div className="arrangement-overlay" onClick={() => setConfirmDelete(null)}>
          <div className="arrangement-panel dialog-panel" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h2>Delete &ldquo;{confirmDelete.title || 'Untitled'}&rdquo;?</h2>
            <p className="hint">
              {confirmDelete.versions.length > 1
                ? `All ${confirmDelete.versions.length} of your versions will be removed from your library on every device. To remove just one, open the song and use Delete version.`
                : 'It will be removed from your library on every device.'}{' '}
              This can&rsquo;t be undone.
              {confirmDelete.versions.some((v) => published.has(v.id)) && ' Its public versions are removed from the public songs too.'}
            </p>
            <div className="actions">
              <button className="danger-solid" onClick={() => void remove(confirmDelete)}>
                Delete song
              </button>
              <button className="secondary" autoFocus onClick={() => setConfirmDelete(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
