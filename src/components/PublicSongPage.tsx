import { useEffect, useState } from 'react';
import type { KeyName } from '../types';
import type { PublicSong, PublicSongStore } from '../lib/publicSongStore';
import type { SongDocument } from '../lib/songDocument';
import { DEFAULT_PRINT_OPTIONS } from '../lib/pageLayout';
import { NewerSongVersionError, type SongStore } from '../lib/songStore';
import { rememberVersion, type VersionRef } from '../lib/lastVersion';
import { SongSheet } from './SongSheet';
import { VersionPicker } from './VersionPicker';
import { RowMenu } from './RowMenu';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { usePageTitle } from '../hooks/usePageTitle';

interface Props {
  store: PublicSongStore;
  id: string;
  /** The signed-in user, or null when signed out. */
  userId: string | null;
  onBack: () => void;
  /** Makes an editable copy in the user's own library, as a new draft version. */
  onCopyToLibrary: (doc: SongDocument) => Promise<void>;
  /** Opens the user's own library song this was published from, to edit it. */
  onEdit: (songId: string) => void;
  onSignIn: () => void;
  /** The signed-in user's library, so their own versions of this song join the dropdown. */
  songStore: SongStore | null;
  onSelectVersion: (version: VersionRef) => void;
}

/**
 * A published song, read-only: it opens on the chart in page layout, like the printed copy, with
 * the ChordPro text a click away. Changing the key, font or spacing here only changes what
 * you see and download — nothing is saved back to the public song.
 */
export function PublicSongPage({ store, id, userId, onBack, onCopyToLibrary, onEdit, onSignIn, songStore, onSelectVersion }: Props) {
  const [song, setSong] = useState<PublicSong | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState<KeyName>('C');
  const [fontId, setFontId] = useState('');
  const [lineSpacing, setLineSpacing] = useState(1);
  const [printOptions, setPrintOptions] = useState(DEFAULT_PRINT_OPTIONS);
  // For a guitarist: the chart in the chord shapes played with a capo. Just for this view.
  const [capo, setCapo] = useState(0);
  const [confirmRemove, setConfirmRemove] = useState(false);
  useEscapeKey(confirmRemove ? () => setConfirmRemove(false) : null);
  const [removeFailed, setRemoveFailed] = useState(false);
  usePageTitle(song ? song.doc.title.trim() || 'Untitled' : null);

  useEffect(() => {
    let cancelled = false;
    store
      .get(id)
      .then((loaded) => {
        if (cancelled) return;
        if (!loaded) {
          setError("That song isn't in the public songs any more.");
          return;
        }
        setSong(loaded);
        rememberVersion(loaded.doc.workId, { kind: 'public', id });
        setKey(loaded.doc.key);
        setFontId(loaded.doc.chartFontId);
        setLineSpacing(loaded.doc.lineSpacing);
        setPrintOptions(loaded.doc.printOptions);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof NewerSongVersionError ? err.message : "Couldn't open that song. Check your connection and try again.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [store, id]);

  const doc = song?.doc;

  async function createVersion(versionName: string) {
    if (!doc) return;
    // The key, font and spacing as shown here, so the copy starts out the way it was viewed.
    await onCopyToLibrary({ ...doc, key, chartFontId: fontId, lineSpacing, printOptions, versionName });
  }

  const isMine = !!userId && song?.publisherId === userId;

  async function remove() {
    setRemoveFailed(false);
    try {
      await store.unpublish(id);
      onBack();
    } catch {
      setRemoveFailed(true);
      setConfirmRemove(false);
    }
  }

  const back = (
    <button className="secondary" onClick={onBack}>
      &larr; Public songs
    </button>
  );

  return (
    <div>
      {doc ? (
        <SongSheet
          title={doc.title}
          songKey={key}
          onSongKeyChange={setKey}
          blocks={doc.blocks}
          arrangement={doc.arrangement}
          slideEdits={doc.slides}
          credits={doc.credits}
          fontId={fontId}
          onFontIdChange={setFontId}
          lineSpacing={lineSpacing}
          onLineSpacingChange={setLineSpacing}
          printOptions={printOptions}
          onPrintOptionsChange={setPrintOptions}
          capo={capo}
          onCapoChange={setCapo}
          back={back}
          versions={
            <VersionPicker
              workId={doc.workId}
              current={{ kind: 'public', id }}
              currentName={doc.versionName}
              songStore={songStore}
              publicStore={store}
              onSelect={onSelectVersion}
              onCreate={userId ? createVersion : undefined}
            />
          }
          notices={
            <>
              {removeFailed && <p className="hint library-error">Couldn&rsquo;t remove it. Try again.</p>}
            </>
          }
          actions={
            <>
              {!userId && (
                <button className="secondary" onClick={onSignIn}>
                  Sign in to make your own version
                </button>
              )}
              {isMine && song.sourceSongId && <button onClick={() => onEdit(song.sourceSongId!)}>Edit</button>}
              {isMine && (
                <RowMenu label="More actions" items={[{ label: 'Remove from public songs…', danger: true, onSelect: () => setConfirmRemove(true) }]} />
              )}
            </>
          }
        />
      ) : (
        <div className="toolbar">{back}</div>
      )}

      {error && <p className="hint library-error">{error}</p>}
      {!doc && !error && <p className="hint">Loading&hellip;</p>}

      {confirmRemove && doc && (
        <div className="arrangement-overlay" onClick={() => setConfirmRemove(false)}>
          <div className="arrangement-panel dialog-panel" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h2>Remove &ldquo;{doc.title || 'Untitled'}&rdquo; from public songs?</h2>
            <p className="hint">
              Nobody will be able to find it here any more. Your own version in My Songs stays, as a draft, and you
              can publish it again later.
            </p>
            <div className="actions">
              <button className="danger-solid" onClick={() => void remove()}>
                Remove
              </button>
              <button className="secondary" autoFocus onClick={() => setConfirmRemove(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
