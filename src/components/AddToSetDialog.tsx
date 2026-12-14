import { useEffect, useState, type FormEvent } from 'react';
import type { KeyName } from '../types';
import type { SetStore, SetSummary } from '../lib/setStore';
import { versionSuffix } from '../lib/songStore';
import { makeId } from '../lib/id';
import { formatEdited } from '../lib/dates';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface Props {
  setStore: SetStore;
  /** The version to add, in the key it's written in. */
  song: { id: string; title: string; versionName: string; key: KeyName };
  onOpenSet: (id: string) => void;
  onClose: () => void;
}

const nameOf = (set: { name: string }) => set.name.trim() || 'Untitled set';

/**
 * Adds a song to the end of one of the user's sets, or to a new one, from wherever the song is
 * found (My Songs, its page), without leaving it. Then offers to open the set.
 */
export function AddToSetDialog({ setStore, song, onOpenSet, onClose }: Props) {
  useEscapeKey(onClose);
  const [sets, setSets] = useState<SetSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState('');
  const [added, setAdded] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setStore
      .list()
      .then((list) => !cancelled && setSets(list))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [setStore]);

  const entry = { songId: song.id, key: song.key };

  async function addTo(summary: SetSummary) {
    setBusy(true);
    setFailed(false);
    try {
      const set = await setStore.get(summary.id);
      if (!set) throw new Error('missing');
      await setStore.save({ ...set, entries: [...set.entries, entry] });
      setAdded({ id: set.id, name: nameOf(set) });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function addToNew(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailed(false);
    try {
      const set = { id: makeId(), name: newName.trim(), entries: [entry], shareToken: null };
      await setStore.save(set);
      setAdded({ id: set.id, name: nameOf(set) });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const songName = `${song.title.trim() || 'Untitled'}${versionSuffix(song)}`;

  return (
    <div className="arrangement-overlay" onClick={onClose}>
      <div className="arrangement-panel dialog-panel add-to-set" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        {added ? (
          <>
            <h2>Added to &ldquo;{added.name}&rdquo;</h2>
            <p className="hint">
              &ldquo;{songName}&rdquo; is at the end of the set, in {song.key}. Open the set to move it or change its key.
            </p>
            <div className="actions">
              <button onClick={() => onOpenSet(added.id)}>Open set</button>
              <button className="secondary" autoFocus onClick={onClose}>
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            <h2>Add &ldquo;{songName}&rdquo; to a set</h2>
            {failed && <p className="hint library-error">That didn&rsquo;t work. Check your connection and try again.</p>}
            {!sets && !failed && <p className="hint">Loading your sets&hellip;</p>}
            {sets && sets.length > 0 && (
              <ul className="library-list add-to-set-list">
                {sets.map((set) => {
                  const inIt = set.songIds.includes(song.id);
                  return (
                    <li key={set.id} className="library-item">
                      <button className="library-open" disabled={busy} onClick={() => void addTo(set)}>
                        <span className="library-title">{nameOf(set)}</span>
                        <span className="library-meta">
                          <span>
                            {set.songCount} {set.songCount === 1 ? 'song' : 'songs'}
                          </span>
                          <span>Edited {formatEdited(set.updatedAt)}</span>
                          {/* A set can play a song twice, so it can still be added. */}
                          {inIt && <span className="library-public">Already in it</span>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <form className="add-to-set-new" onSubmit={(e) => void addToNew(e)}>
              <label className="field">
                <span>Or a new set</span>
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Sunday, October 19" />
              </label>
              <div className="actions">
                <button type="submit" disabled={busy}>
                  Create set with this song
                </button>
                <button type="button" className="secondary" onClick={onClose}>
                  Cancel
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
