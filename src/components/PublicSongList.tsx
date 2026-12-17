import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PublicSongStore, PublicSongSummary } from '../lib/publicSongStore';
import { lastVersion } from '../lib/lastVersion';
import { categoryKey, fold, versionCategories } from '../lib/versionCategories';
import { versionLabel } from '../lib/songDocument';
import { VersionFilter } from './VersionFilter';

interface Props {
  store: PublicSongStore;
}

const titleOf = (song: PublicSongSummary) => song.title.trim() || 'Untitled';

/** One row of the list: a song, shown by the version it opens on, with all its public versions. */
interface SongRow extends PublicSongSummary {
  versions: PublicSongSummary[];
}

/** Groups public versions into songs. A song opens on the version last opened here, or else
 * the first one published. */
function groupByWork(songs: PublicSongSummary[]): SongRow[] {
  const byWork = new Map<string, PublicSongSummary[]>();
  songs.forEach((s) => byWork.set(s.workId, [...(byWork.get(s.workId) ?? []), s]));
  return [...byWork.entries()].map(([workId, versions]) => {
    versions.sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
    const last = lastVersion(workId);
    const opensOn = versions.find((v) => last?.kind === 'public' && v.id === last.id) ?? versions[0];
    return { ...opensOn, versions };
  });
}

export function PublicSongList({ store }: Props) {
  const [songs, setSongs] = useState<PublicSongSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  // The version-name category shown (its key), or null for every song.
  const [category, setCategory] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setSongs(await store.list());
      setError(null);
    } catch {
      setError("Couldn't load the public songs. Check your connection and try again.");
    }
  }, [store]);

  useEffect(() => {
    // Loads from an external system (the database) — the list arrives asynchronously.
    // oxlint-disable-next-line react/set-state-in-effect
    void refresh();
  }, [refresh]);

  const rows = useMemo(() => (songs ? groupByWork(songs) : null), [songs]);
  const categories = useMemo(() => versionCategories((rows ?? []).map((r) => r.versions.map((v) => v.versionName))), [rows]);
  const activeCategory = categories.some((c) => c.key === category) ? category : null;

  // Songs with a version in the chosen category, matching the title, writers or version name
  // (ignoring case and accents), in title order (numbers as numbers). A song shown for its
  // category opens on a version in it.
  const shown = useMemo(() => {
    if (!rows) return null;
    const q = fold(query.trim());
    return rows
      .flatMap((row): SongRow[] => {
        const inCategory = activeCategory ? row.versions.filter((v) => categoryKey(v.versionName) === activeCategory) : row.versions;
        if (inCategory.length === 0) return [];
        // Any version's title or writers matches, since arrangements can credit different people.
        if (q && !fold([row.title, ...row.versions.map((v) => `${v.title} ${v.writers} ${v.versionName}`)].join(' ')).includes(q)) return [];
        return [inCategory.some((v) => v.id === row.id) ? row : { ...row, ...inCategory[0], versions: row.versions }];
      })
      .sort((a, b) => titleOf(a).localeCompare(titleOf(b), undefined, { numeric: true, sensitivity: 'base' }));
  }, [rows, query, activeCategory]);

  return (
    <div className="panel library">
      <div className="library-header">
        <h2>
          Public songs{' '}
          {/* As on Your songs: songs as listed (a song's versions count once), then the versions. */}
          {rows && songs && rows.length > 0 && (
            <span className="library-count">
              {rows.length} {rows.length === 1 ? 'song' : 'songs'}
              {songs.length > rows.length && ` · ${songs.length} versions`}
            </span>
          )}
        </h2>
        {songs && songs.length > 0 && (
          <input
            className="public-search"
            type="search"
            placeholder="Search titles, writers and versions"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
      </div>

      <VersionFilter categories={categories} value={activeCategory} onChange={setCategory} />

      {error && (
        <p className="hint library-error">
          {error}{' '}
          <button className="link-button" onClick={() => void refresh()}>
            Try again
          </button>
        </p>
      )}

      {songs === null && !error && <p className="hint">Loading songs&hellip;</p>}
      {songs?.length === 0 && <p className="hint">No songs have been published yet.</p>}
      {shown && songs && songs.length > 0 && shown.length === 0 && (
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

      {shown && shown.length > 0 && (
        <ul className="library-list">
          {shown.map((song) => (
            <li key={song.id} className="library-item">
              {/* A link to the song's own address, so it can be opened in a new tab or copied. */}
              <a className="library-open" href={`#/public/${song.id}`}>
                <span className="library-title">{titleOf(song)}</span>
                <span className="library-meta">
                  {song.keys.length > 0 && <span>Key {song.keys.join('-')}</span>}
                  {/* Filtered to a category, the version it opens on. */}
                  {song.versions.length > 1 && activeCategory && <span>{versionLabel(song.versionName)}</span>}
                  {song.versions.length > 1 ? (
                    <span>{song.versions.length} versions</span>
                  ) : (
                    song.versionName.trim() && <span>{song.versionName}</span>
                  )}
                  {song.writers && <span>{song.writers}</span>}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
