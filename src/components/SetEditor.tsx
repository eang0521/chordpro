import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SetEntry, SetSongDocument, SetStore, SongSet } from '../lib/setStore';
import { asPlayedInSet, inChartMode, shareSetUrl } from '../lib/setStore';
import { versionSuffix, type SongStore, type SongSummary } from '../lib/songStore';
import type { SongDocument } from '../lib/songDocument';
import { KeySelect } from './KeySelect';
import { songKeysOf } from '../lib/chordChart';
import { makeId } from '../lib/id';
import { useAutosave } from '../hooks/useAutosave';
import { SetCharts } from './SetCharts';
import { SetLyrics } from './SetLyrics';
import { useSetView } from '../hooks/useSetView';
import { CapoSelect } from './CapoControls';
import { SetPrintPanel } from './SetPrintPanel';
import { ShareQrDialog } from './ShareQrDialog';
import { SongPicker } from './SongPicker';
import { RowMenu } from './RowMenu';
import { ArrangementEditor } from './ArrangementEditor';
import { arrangementInSet, sectionsLeftOut } from '../lib/setArrangement';
import { useSetPrintSettings } from '../hooks/useSetPrintSettings';
import { usePageTitle } from '../hooks/usePageTitle';

interface Props {
  setStore: SetStore;
  songStore: SongStore;
  setId: string;
  /** A new set, not saved yet (nothing is written until it's changed). */
  initialSet?: SongSet;
  onBack: () => void;
}

/** The entry with its choruses and turns once (or not): left unset when that's what the song has. */
function withChorusOnce(entry: SetEntry, on: boolean, songHas: boolean): SetEntry {
  const { chorusOnce: _old, ...rest } = entry;
  return on === songHas ? rest : { ...rest, chorusOnce: on };
}

// With the version's name, since a set can hold more than one version of a song.
const titleOf = (song: SongSummary) => `${song.title.trim() || 'Untitled'}${versionSuffix(song)}`;

/** One set: its name, its songs in order with the key each is played in, sharing and printing. */
export function SetEditor({ setStore, songStore, setId, initialSet, onBack }: Props) {
  const [set, setSet] = useState<SongSet | null>(initialSet ?? null);
  const [songs, setSongs] = useState<SongSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // The QR code for the share link, while it's shown.
  const [showingQr, setShowingQr] = useState(false);
  // Standard charts, or each song with its capo (which is its default for anyone viewing the set),
  // and the sheet every song prints on: as this browser last printed a set.
  const { capoCharts, setCapoCharts, printOptions, setPrintOptions } = useSetPrintSettings();
  const [view, setView] = useSetView();
  usePageTitle(set ? set.name.trim() || 'Untitled set' : null);
  const save = useCallback((s: SongSet) => setStore.save(s), [setStore]);
  const autosave = useAutosave(set, save);
  // Leaving some other way than Back (the menu, say) still saves the last change.
  const flushRef = useRef(autosave.flush);
  useEffect(() => {
    flushRef.current = autosave.flush;
  });
  useEffect(() => () => void flushRef.current(), []);

  useEffect(() => {
    let cancelled = false;
    const loadSet = initialSet ? Promise.resolve(initialSet) : setStore.get(setId);
    Promise.all([loadSet, songStore.list()])
      .then(([loaded, list]) => {
        if (cancelled) return;
        if (!loaded) setError("That set isn't in your sets any more.");
        else setSet(loaded);
        setSongs(list);
      })
      .catch(() => !cancelled && setError("Couldn't open that set. Check your connection and try again."));
    return () => {
      cancelled = true;
    };
    // Loads once per set; initialSet is only ever the set this was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setStore, songStore, setId]);

  // Each song's full chart, loaded once per song as it's added, for the charts below the list.
  const [docs, setDocs] = useState<Map<string, SongDocument | null>>(new Map());
  const entryIds = set?.entries.map((e) => e.songId).join(',') ?? '';
  useEffect(() => {
    const missing = [...new Set(entryIds.split(',').filter(Boolean))].filter((id) => !docs.has(id));
    if (missing.length === 0) return;
    let cancelled = false;
    void Promise.all(missing.map((id) => songStore.get(id).catch(() => null))).then((loaded) => {
      if (!cancelled) setDocs((prev) => new Map([...prev, ...missing.map((id, i) => [id, loaded[i]] as const)]));
    });
    return () => {
      cancelled = true;
    };
    // docs: only read to skip the songs already loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryIds, songStore]);
  // Each in the key it's played in for this set, with its capo.
  const charts = useMemo(
    () =>
      (set?.entries ?? []).map((e): SetSongDocument | null => {
        const doc = docs.get(e.songId);
        return doc ? asPlayedInSet(doc, e) : null;
      }),
    [set?.entries, docs],
  );

  const songsById = useMemo(() => new Map((songs ?? []).map((s) => [s.id, s])), [songs]);

  async function leave() {
    if ((await autosave.flush()) || window.confirm("Your latest changes to this set couldn't be saved. Leave anyway and lose them?")) {
      onBack();
    }
  }

  const update = (change: Partial<SongSet>) => setSet((prev) => (prev ? { ...prev, ...change } : prev));
  const setEntries = (fn: (entries: SetEntry[]) => SetEntry[]) => setSet((prev) => (prev ? { ...prev, entries: fn(prev.entries) } : prev));

  // The song whose arrangement for this set is being edited, by its place in the set.
  const [arranging, setArranging] = useState<number | null>(null);
  const setEntryAt = (at: number, fn: (entry: SetEntry) => SetEntry) => setEntries((entries) => entries.map((x, j) => (j === at ? fn(x) : x)));

  // The song being dragged to a new place in the set, if any.
  const [draggedAt, setDraggedAt] = useState<number | null>(null);

  function move(from: number, to: number) {
    setEntries((entries) => {
      if (to < 0 || to >= entries.length) return entries;
      const next = [...entries];
      const [entry] = next.splice(from, 1);
      next.splice(to, 0, entry);
      return next;
    });
  }

  /** Turns on sharing by link, saved straight away so the link works the moment it's copied or
   * scanned. The link, or null if it couldn't be saved. */
  async function startSharing(currentSet: SongSet): Promise<string | null> {
    if (currentSet.shareToken) return shareSetUrl(currentSet.shareToken);
    const next = { ...currentSet, shareToken: currentSet.shareToken ?? makeId() };
    setSet(next);
    try {
      await setStore.save(next);
      return shareSetUrl(next.shareToken!);
    } catch {
      setError("Couldn't turn on sharing. Check your connection and try again.");
      return null;
    }
  }

  async function shareLink(currentSet: SongSet) {
    const url = await startSharing(currentSet);
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function showQr(currentSet: SongSet) {
    if (currentSet.shareToken || (await startSharing(currentSet))) setShowingQr(true);
  }

  /** The set's songs for its PDF, in the set's keys: the ones already loaded for the charts
   * below, and any still loading (or that failed to) fetched now. */
  async function loadSongs(currentSet: SongSet): Promise<SetSongDocument[]> {
    const loaded = await Promise.all(currentSet.entries.map((e) => docs.get(e.songId) ?? songStore.get(e.songId)));
    return currentSet.entries.flatMap((entry, i): SetSongDocument[] => {
      const doc = loaded[i];
      return doc ? [{ ...asPlayedInSet(doc, entry), entryIndex: i }] : [];
    });
  }

  const back = (
    <button className="secondary" onClick={() => void leave()}>
      &larr; Sets
    </button>
  );

  if (!set) {
    return (
      <div>
        <div className="toolbar">{back}</div>
        {error ? <p className="hint library-error">{error}</p> : <p className="hint">Loading&hellip;</p>}
      </div>
    );
  }

  const link = set.shareToken ? shareSetUrl(set.shareToken) : null;

  return (
    <div>
      <div className="toolbar">
        {back}
        <span className="toolbar-spacer" />
        <span className={`save-status save-status-${autosave.status}`} role="status">
          {autosave.status === 'saved' && 'Saved'}
          {autosave.status === 'saving' && 'Saving…'}
          {autosave.status === 'error' && (
            <>
              Couldn&rsquo;t save{' '}
              <button className="link-button" onClick={() => void autosave.flush()}>
                Retry
              </button>
            </>
          )}
        </span>
        {/* Sharing is one menu: make the link (copied as it's made), copy it again, or stop. */}
        {link && (
          <span className="library-public" title={`Anyone with the link can see and print this set: ${link}`}>
            {copied ? 'Link copied' : 'Shared by link'}
          </span>
        )}
        <RowMenu
          text="Share"
          label="Share this set by link"
          items={
            link
              ? [
                  {
                    label: 'Copy link',
                    onSelect: () =>
                      void navigator.clipboard
                        .writeText(link)
                        .then(() => setCopied(true))
                        .catch(() => setCopied(false)),
                  },
                  { label: 'QR code', onSelect: () => setShowingQr(true) },
                  { label: 'Stop sharing', danger: true, onSelect: () => update({ shareToken: null }) },
                ]
              : [
                  { label: 'Make a share link (and copy it)', onSelect: () => void shareLink(set) },
                  { label: 'QR code', onSelect: () => void showQr(set) },
                ]
          }
        />
      </div>

      {error && <p className="hint library-error">{error}</p>}

      <div className="panel set-editor">
        <label className="field">
          <span>Set name</span>
          <input
            value={set.name}
            placeholder="Sunday, October 19"
            onChange={(e) => update({ name: e.target.value })}
          />
        </label>


        {set.entries.length === 0 && <p className="hint">No songs yet. Add them below, in the order they&rsquo;ll be played.</p>}

        {set.entries.length > 0 && (
          <ol className="set-entries">
            {set.entries.map((entry, i) => {
              const song = songsById.get(entry.songId);
              return (
                <li
                  key={`${entry.songId}-${i}`}
                  className={`set-entry ${draggedAt === i ? 'dragging' : ''}`}
                  draggable
                  onDragStart={() => setDraggedAt(i)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (draggedAt !== null) move(draggedAt, i);
                    setDraggedAt(null);
                  }}
                  onDragEnd={() => setDraggedAt(null)}
                >
                  <span className="arrangement-card-handle" title="Drag to reorder" aria-hidden>
                    &#8942;&#8942;
                  </span>
                  <span className="set-entry-number">{i + 1}</span>
                  <span className="set-entry-title">
                    {song ? titleOf(song) : songs ? <em className="set-entry-missing">Deleted song</em> : '…'}
                    {(entry.arrangement || entry.chorusOnce !== undefined) && (
                      <button className="link-button set-entry-arrangement" onClick={() => setArranging(i)}>
                        {[
                          entry.arrangement && 'Own order',
                          entry.chorusOnce === true && 'choruses and turns once',
                          entry.chorusOnce === false && 'repeats choruses and turns',
                        ]
                          .filter(Boolean)
                          .join(', ')}
                        {(() => {
                          const doc = docs.get(entry.songId);
                          const left = doc ? sectionsLeftOut(doc.blocks, doc.arrangement, entry.arrangement) : [];
                          return left.length ? ` (leaves out ${left.map((b) => b.label || b.type).join(', ')})` : '';
                        })()}
                      </button>
                    )}
                    {entry.slides !== undefined && <span className="set-entry-arrangement set-entry-note">Edited slides</span>}
                  </span>
                  <label className="set-entry-key">
                    <span>Key</span>
                    <KeySelect
                      value={charts[i]?.key ?? entry.key}
                      short
                      onChange={(k) => setEntries((entries) => entries.map((x, j) => (j === i ? { ...x, key: k } : x)))}
                    />
                  </label>
                  {/* For a guitarist with a capo, set while showing capo charts: the chart shows the
                      chord shapes they play. It's the song's default capo for anyone viewing the
                      set, who can change it for themselves. */}
                  {capoCharts && (
                    <CapoSelect
                      capo={entry.capo ?? 0}
                      keys={charts[i] ? songKeysOf(charts[i].blocks, charts[i].arrangement, charts[i].key) : [entry.key]}
                      onChange={(capo) =>
                        setEntries((entries) =>
                          entries.map((x, j) => {
                            if (j !== i) return x;
                            const { capo: _old, ...rest } = x;
                            return capo ? { ...rest, capo } : rest;
                          }),
                        )
                      }
                    />
                  )}
                  <RowMenu
                    label={`Actions for ${song ? titleOf(song) : 'this song'}`}
                    items={[
                      !!docs.get(entry.songId) && { label: 'Arrangement…', onSelect: () => setArranging(i) },
                      i > 0 && { label: 'Move up', onSelect: () => move(i, i - 1) },
                      i < set.entries.length - 1 && { label: 'Move down', onSelect: () => move(i, i + 1) },
                      { label: 'Remove from set', danger: true, onSelect: () => setEntries((entries) => entries.filter((_, j) => j !== i)) },
                    ]}
                  />
                </li>
              );
            })}
          </ol>
        )}

        <SongPicker
          songs={songs}
          // Starts in the key the song is written in; change it here for this set only.
          onPick={(song) => setEntries((entries) => [...entries, { songId: song.id, key: song.keys[0] ?? 'C' }])}
        />
      </div>

      {arranging !== null &&
        set.entries[arranging] &&
        (() => {
          const entry = set.entries[arranging];
          const doc = docs.get(entry.songId);
          if (!doc) return null;
          return (
            <ArrangementEditor
              blocks={doc.blocks}
              arrangement={arrangementInSet(doc.blocks, doc.arrangement, entry.arrangement)}
              songKey={entry.key}
              onChange={(_blocks, arrangement) => setEntryAt(arranging, (x) => ({ ...x, arrangement }))}
              onClose={() => setArranging(null)}
              set={{
                songTitle: doc.title,
                songArrangement: doc.arrangement,
                custom: !!entry.arrangement,
                chorusOnce: entry.chorusOnce ?? !doc.printOptions.repeatAll,
                // The same as the song's own chart: then the set just follows the song.
                onChorusOnceChange: (on) => setEntryAt(arranging, (x) => withChorusOnce(x, on, !doc.printOptions.repeatAll)),
                onUseSong: () =>
                  setEntryAt(arranging, (x) => {
                    const { arrangement: _old, ...rest } = x;
                    return rest;
                  }),
              }}
            />
          );
        })()}

      {showingQr && link && <ShareQrDialog url={link} name={set.name.trim() || 'Untitled set'} onClose={() => setShowingQr(false)} />}

      <SetPrintPanel
        name={set.name}
        loadSongs={() => loadSongs(set)}
        shareUrl={() => startSharing(set)}
        empty={set.entries.length === 0}
        capoCharts={capoCharts}
        onCapoChartsChange={setCapoCharts}
        view={view}
        onViewChange={setView}
        printOptions={printOptions}
        onPrintOptionsChange={setPrintOptions}
        repeatsOnce={
          set.entries.length > 0
            ? {
                value: (() => {
                  const values = set.entries.map((e) => e.chorusOnce ?? !(docs.get(e.songId)?.printOptions.repeatAll ?? false));
                  return values.every(Boolean) ? true : values.some(Boolean) ? 'mixed' : false;
                })(),
                onChange: (on) =>
                  setEntries((entries) => entries.map((e) => withChorusOnce(e, on, !(docs.get(e.songId)?.printOptions.repeatAll ?? false)))),
              }
            : undefined
        }
        onEditSlides={(at, text) =>
          setEntryAt(at, (x) => {
            const { slides: _old, ...rest } = x;
            return text === undefined ? rest : { ...rest, slides: text };
          })
        }
      />

      {view === 'lyrics' ? (
        <SetLyrics songs={charts} />
      ) : (
        <SetCharts songs={inChartMode(charts, capoCharts)} printOptions={printOptions} />
      )}
    </div>
  );
}
