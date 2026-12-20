import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyName, SectionSlideEdit, Step } from './types';
import { withSectionEdit } from './lib/slides';
import type { WordGroup } from './lib/syllables';
import { parseLyricsToWordGroups, wordGroupsToBlocks } from './lib/syllables';
import type { BlockMap } from './lib/arrangement';
import { DEFAULT_PRINT_OPTIONS, type PrintOptions } from './lib/pageLayout';
import { blockIdsOf, deriveFlatSyllables } from './lib/arrangement';
import { LyricsInput } from './components/LyricsInput';
import { SyllableEditor } from './components/SyllableEditor';
import { ChordTapper } from './components/ChordTapper';
import { ExportView } from './components/ExportView';
import { ArrangementEditor } from './components/ArrangementEditor';
import { ChordChartView } from './components/ChordChartView';
import { KeyControl } from './components/KeyControl';
import { CopyChordsDialog } from './components/CopyChordsDialog';
import { SongLibrary } from './components/SongLibrary';
import { SignInDialog } from './components/SignInDialog';
import { SetPasswordDialog } from './components/SetPasswordDialog';
import { CreditsFields } from './components/CreditsFields';
import { Landing } from './components/Landing';
import { parseChordProText } from './lib/chordproParser';
import { lyricStepsFromBlocks } from './lib/chordproLyrics';
import { songKeysOf } from './lib/chordChart';
import { withLyricsFromChart } from './lib/lyricsSync';
import { SONG_SCHEMA_VERSION, emptySongDocument, isBlankSong, newSongId, respellSong, type SongDocument } from './lib/songDocument';
import { isMinorKey } from './lib/musicTheory';
import {
  clearLocalDraft,
  loadLocalDraft,
  markUploadOffered,
  removeOldDrafts,
  saveLocalDraft,
  wasUploadOffered,
} from './lib/localDraft';
import { supabase } from './lib/supabaseClient';
import { createSupabaseSongStore } from './lib/supabaseSongStore';
import { NewerSongVersionError } from './lib/songStore';
import { createSupabasePublicSongStore, type PublishedCopy } from './lib/publicSongStore';
import { PublicSongList } from './components/PublicSongList';
import { PublicSongPage } from './components/PublicSongPage';
import { PublishDialog } from './components/PublishDialog';
import { SideMenu, SideMenuToggle } from './components/SideMenu';
import { SongSheet } from './components/SongSheet';
import { RowMenu } from './components/RowMenu';
import { SetList } from './components/SetList';
import { SetEditor } from './components/SetEditor';
import { SharedSetPage } from './components/SharedSetPage';
import { AddToSetDialog } from './components/AddToSetDialog';
import { createSupabaseSetStore, type SongSet } from './lib/setStore';
import { makeId } from './lib/id';
import type { CarryOverReport } from './lib/carryOver';
import { carryOverBlocks, carryOverWordGroups } from './lib/carryOver';
import { ThemeSwitch } from './components/ThemeSwitch';
import { VersionPicker } from './components/VersionPicker';
import { rememberVersion, type VersionRef } from './lib/lastVersion';
import { useAuth, signOut, usePasswordRecovery } from './hooks/useAuth';
import { useAutosave } from './hooks/useAutosave';
import { useEscapeKey } from './hooks/useEscapeKey';
import { usePageTitle } from './hooks/usePageTitle';
import { StatsPage } from './components/StatsPage';
import { PrivacyPage } from './components/PrivacyPage';
import { isStatsViewer } from './lib/siteStats';
import { trackPageView } from './lib/analytics';
import './App.css';

const songStore = supabase ? createSupabaseSongStore(supabase) : null;
const publicStore = supabase ? createSupabasePublicSongStore(supabase) : null;
const setStore = supabase ? createSupabaseSetStore(supabase) : null;

// Before each screen had its own address, the open song was remembered here so a reload could
// reopen it. The address does that now.
try {
  localStorage.removeItem('chordpro-open-song');
} catch {
  // Storage unavailable: nothing to tidy.
}

// Whether the side menu is open, per browser. Until it's been toggled, open on a wide screen.
const MENU_OPEN_KEY = 'r4e-menu-open';

function initialMenuOpen(): boolean {
  try {
    const saved = localStorage.getItem(MENU_OPEN_KEY);
    if (saved !== null) return saved === '1';
  } catch {
    // Storage unavailable: fall back to the screen width.
  }
  return window.matchMedia('(min-width: 1200px)').matches;
}

function rememberMenuOpen(open: boolean) {
  try {
    localStorage.setItem(MENU_OPEN_KEY, open ? '1' : '0');
  } catch {
    // Not remembered; it still opens and closes.
  }
}

const STEPS: { step: Step; label: string }[] = [
  { step: 'input', label: 'Lyrics' },
  { step: 'edit-syllables', label: 'Syllables' },
  { step: 'chords', label: 'Chords' },
  { step: 'export', label: 'Export' },
];

const initialDraft = loadLocalDraft() ?? emptySongDocument();
removeOldDrafts();

/**
 * Each screen has its own address, so it can be bookmarked or shared, Back and Forward move
 * between screens, and a reload stays put:
 *   #/songs, #/songs/<id>, #/songs/<id>/edit   My Songs, a song's page, its editor
 *   #/sets, #/sets/<id>                        the user's sets, one set
 *   #/public, #/public/<id>                    the public songs, one of them
 *   #/set/<share token>                        a set shared by link
 *   #/set/<share token>/lyrics (or /charts)    the same, opening on its lyrics (or charts): a booklet's QR code
 *   #/write                                    the signed-out editor (the song kept in this browser)
 *   #/stats                                    the site's traffic, for the people allowed to see it
 *   #/privacy                                  what the site keeps, and deleting an account
 * Anything else (no address, or a sign-in link's token) is the start: the introduction to the
 * site when signed out, My Songs when signed in. The user's own screens need them signed in.
 */
type Route =
  | { kind: 'home' }
  | { kind: 'write' }
  | { kind: 'library' }
  | { kind: 'song'; id: string; edit: boolean }
  | { kind: 'sets' }
  | { kind: 'set'; id: string }
  | { kind: 'public'; songId: string | null }
  | { kind: 'sharedSet'; token: string; view?: 'lyrics' | 'charts' }
  | { kind: 'stats' }
  | { kind: 'privacy' };

const ID = '([0-9a-z-]{8,})';
const UUID = '([0-9a-f-]{36})';

function parseRoute(hash: string): Route {
  const match = (pattern: string) => new RegExp(`^#/${pattern}/?$`, 'i').exec(hash);
  if (match('write')) return { kind: 'write' };
  if (match('privacy')) return { kind: 'privacy' };
  if (!supabase) return { kind: 'home' };
  let m: RegExpExecArray | null;
  if (match('songs')) return { kind: 'library' };
  if ((m = match(`songs/${ID}(/edit)?`))) return { kind: 'song', id: m[1], edit: !!m[2] };
  if (match('sets')) return { kind: 'sets' };
  if (match('stats')) return { kind: 'stats' };
  if ((m = match(`sets/${ID}`))) return { kind: 'set', id: m[1] };
  if ((m = match(`public(?:/${UUID})?`))) return { kind: 'public', songId: m[1] ?? null };
  if ((m = match(`set/${UUID}(?:/(lyrics|charts))?`))) return { kind: 'sharedSet', token: m[1], ...(m[2] ? { view: m[2].toLowerCase() as 'lyrics' | 'charts' } : {}) };
  return { kind: 'home' };
}

function routeHash(route: Route): string {
  switch (route.kind) {
    case 'home':
      return '';
    case 'write':
      return '#/write';
    case 'library':
      return '#/songs';
    case 'song':
      return `#/songs/${route.id}${route.edit ? '/edit' : ''}`;
    case 'sets':
      return '#/sets';
    case 'set':
      return `#/sets/${route.id}`;
    case 'public':
      return route.songId ? `#/public/${route.songId}` : '#/public';
    case 'sharedSet':
      return `#/set/${route.token}${route.view ? `/${route.view}` : ''}`;
    case 'stats':
      return '#/stats';
    case 'privacy':
      return '#/privacy';
  }
}

/** The screen as the site's stats record it: its address with the ids taken out, so a shared
 * set's secret link is never stored. A public song's id goes separately (it's public anyway). */
function analyticsPath(route: Route): { path: string; publicSongId: string | null } {
  switch (route.kind) {
    case 'home':
      return { path: '/', publicSongId: null };
    case 'song':
      return { path: `/songs/:id${route.edit ? '/edit' : ''}`, publicSongId: null };
    case 'set':
      return { path: '/sets/:id', publicSongId: null };
    case 'public':
      return route.songId ? { path: '/public/:id', publicSongId: route.songId } : { path: '/public', publicSongId: null };
    case 'sharedSet':
      return { path: `/set/:token${route.view ? `/${route.view}` : ''}`, publicSongId: null };
    default:
      return { path: routeHash(route).slice(1), publicSongId: null };
  }
}

/** The screens only a signed-in user has. */
const isOwnScreen = (route: Route) =>
  route.kind === 'library' || route.kind === 'song' || route.kind === 'sets' || route.kind === 'set' || route.kind === 'stats';

function App() {
  const auth = useAuth();
  const [recoveringPassword, finishPasswordRecovery] = usePasswordRecovery();
  const userId = auth.status === 'signedIn' ? auth.user.id : null;
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  // 'local' is the single signed-out draft kept in this browser, 'cloud' a library song.
  const [source, setSource] = useState<'local' | 'cloud'>('local');
  // A set just started with New set: not saved until it's named or a song is added.
  const [newSetDraft, setNewSetDraft] = useState<SongSet | null>(null);
  const [libraryMessage, setLibraryMessage] = useState<string | null>(null);
  const [showSignIn, setShowSignIn] = useState(false);
  const [draftToUpload, setDraftToUpload] = useState<SongDocument | null>(null);
  const [uploadFailed, setUploadFailed] = useState(false);
  const [isPublisher, setIsPublisher] = useState(false);
  const [canSeeStats, setCanSeeStats] = useState(false);
  // The open library song's public copy: null when it isn't published (or the user can't
  // publish), undefined while that's being looked up.
  const [publicCopy, setPublicCopy] = useState<PublishedCopy | null | undefined>(null);
  const [showPublish, setShowPublish] = useState(false);
  const [showAddToSet, setShowAddToSet] = useState(false);
  const [menuOpen, setMenuOpen] = useState(initialMenuOpen);

  // The open song, as it's saved (its print options aside: see savedPrintOptions).
  const [song, setSong] = useState<SongDocument>(initialDraft);
  // Edits to the chart (a blank line, a renamed section, a key change) show in steps 1 and 2 too.
  const update = useCallback((patch: Partial<SongDocument>) => setSong((prev) => withLyricsFromChart({ ...prev, ...patch })), []);
  // From the previous song, so editing several sections at once (Reset all) keeps every change.
  const editSlideSection = useCallback(
    (blockId: string, edit: SectionSlideEdit | undefined) =>
      setSong((prev) => {
        const { slides: _old, ...rest } = prev;
        const slides = withSectionEdit(prev.slides, blockId, edit);
        return slides ? { ...rest, slides } : rest;
      }),
    [],
  );
  const updateBlocks = useCallback(
    (fn: (prev: BlockMap) => BlockMap) => setSong((prev) => withLyricsFromChart({ ...prev, blocks: fn(prev.blocks) })),
    [],
  );
  // Another key of the same kind transposes the song (chords are stored relative to the key).
  // Switching between major and minor only relabels it: every chord stays as written.
  const changeKey = useCallback(
    (to: KeyName, patch: Partial<SongDocument> = {}) =>
      setSong((prev) =>
        withLyricsFromChart(isMinorKey(prev.key) === isMinorKey(to) ? { ...prev, ...patch, key: to } : { ...prev, ...patch, ...respellSong(prev, to) }),
      ),
    [],
  );
  const { id: songId, step, title, key, lyrics, wordGroups, sections, blocks, arrangement, palette, credits, workId, versionName } = song;
  // Saved with the song, and shared with ExportView so the chord chart's font/spacing choice
  // stays the same regardless of which screen you download the .docx from.
  const { chartFontId, lineSpacing: chartLineSpacing } = song;

  const [showCredits, setShowCredits] = useState(false);
  const [showArrangement, setShowArrangement] = useState(false);
  const [showChart, setShowChart] = useState(false);
  const [showCopyChords, setShowCopyChords] = useState(false);
  useEscapeKey(showCredits ? () => setShowCredits(false) : null);
  const [printOptions, setPrintOptions] = useState(initialDraft.printOptions);
  // For a guitarist on the song page: the chart in the chord shapes played with a capo. Just for
  // looking (and printing) here: it isn't saved with the song, and a set has its own.
  const [pageCapo, setPageCapo] = useState(0);
  // The paper size is only for the moment: a song is always saved (and so reopens) on a full
  // sheet, however long it was looked at on a half sheet. Collapsing verse chords and fitting
  // to the page are remembered.
  const savedPrintOptions = useMemo<PrintOptions>(
    () => ({
      ...DEFAULT_PRINT_OPTIONS,
      collapseVerseChords: printOptions.collapseVerseChords,
      fitToPage: printOptions.fitToPage,
      repeatAll: printOptions.repeatAll,
    }),
    [printOptions.collapseVerseChords, printOptions.fitToPage, printOptions.repeatAll],
  );
  const [draftSaveFailed, setDraftSaveFailed] = useState(false);
  // What happened to the earlier chords when the sections were rebuilt from edited lyrics.
  const [carryReport, setCarryReport] = useState<CarryOverReport | null>(null);

  const doc = useMemo<SongDocument>(
    () => ({ ...song, schemaVersion: SONG_SCHEMA_VERSION, printOptions: savedPrintOptions }),
    [song, savedPrintOptions],
  );

  // The library song the address asks for is the one open (it may still be on its way).
  const songRoute = userId && route.kind === 'song' ? route : null;
  const libraryOpen = !!songRoute && source === 'cloud' && songId === songRoute.id;
  const editingLibrarySong = libraryOpen && songRoute.edit;
  const viewingLibrarySong = libraryOpen && !songRoute.edit;
  // What saving needs to know about the open song's public copy, read when each save runs.
  const publicSync = useRef({ isPublisher, songId, publicCopy });
  useEffect(() => {
    publicSync.current = { isPublisher, songId, publicCopy };
  }, [isPublisher, songId, publicCopy]);

  /** Saves a library song, and keeps its public copy (if it's published) the same, so a public
   * version is edited like any other. Stable, as useAutosave needs. */
  const saveToLibrary = useCallback(async (next: SongDocument) => {
    await songStore!.save(next);
    const sync = publicSync.current;
    if (!publicStore || !sync.isPublisher) return;
    // Looked up when it isn't known yet for this song, so an early save isn't left out.
    const known = sync.songId === next.id && sync.publicCopy !== undefined;
    const copy = known ? sync.publicCopy : await publicStore.findPublished(next.id);
    if (copy) await publicStore.updatePublished(next, copy.id);
  }, []);
  const autosave = useAutosave(libraryOpen ? doc : null, saveToLibrary);

  useEffect(() => {
    if (source !== 'cloud' || !isPublisher || !publicStore) {
      // Follows the open song, which is what an effect is for.
      // oxlint-disable-next-line react/set-state-in-effect
      setPublicCopy(null);
      return;
    }
    let cancelled = false;
    setPublicCopy(undefined);
    publicStore
      .findPublished(songId)
      .then((found) => !cancelled && setPublicCopy(found))
      .catch(() => {
        // Stays unknown, so each save looks it up again.
      });
    return () => {
      cancelled = true;
    };
  }, [source, isPublisher, songId]);

  useEffect(() => {
    if (source !== 'local') return;
    // Mirrors the outcome of a write to an external system (localStorage) into state, which is
    // exactly what an effect is for — there's no render-time way to know whether the save fit.
    // oxlint-disable-next-line react/set-state-in-effect
    setDraftSaveFailed(!saveLocalDraft(doc));
  }, [source, doc]);

  function loadDocument(next: SongDocument) {
    setSong(next);
    setPrintOptions(next.printOptions);
    setPageCapo(0);
    setShowArrangement(false);
    setShowCredits(false);
    setShowChart(false);
    setShowCopyChords(false);
    setShowAddToSet(false);
    setCarryReport(null);
  }

  /** Shows another screen, at its own address. `replace` swaps the current address rather
   * than adding one, for a redirect Back shouldn't return to. */
  const showRoute = useCallback((next: Route) => {
    setRoute(next);
    // A new set is shown from memory only until it's left: coming back to it later (with Back,
    // say) opens it as saved, so an old empty copy can't overwrite it.
    setNewSetDraft((draft) => (draft && next.kind === 'set' && next.id === draft.id ? draft : null));
  }, []);

  const navigate = useCallback(
    (next: Route, replace = false) => {
      const url = routeHash(next) || window.location.pathname + window.location.search;
      if (replace) window.history.replaceState(null, '', url);
      else window.history.pushState(null, '', url);
      showRoute(next);
    },
    [showRoute],
  );

  /** Gets the open library song's last edits saved before showing something else. Resolves
   * false if they couldn't be saved and the user chose to stay. */
  async function leaveLibrarySong(): Promise<boolean> {
    if (!libraryOpen) return true;
    if (await autosave.flush()) return true;
    return window.confirm("Your latest changes couldn't be saved. Leave this song anyway and lose them?");
  }

  /** Goes to another screen, saving the open song first unless it's still the one shown. */
  async function go(next: Route) {
    const sameSong = next.kind === 'song' && next.id === songId;
    if (!sameSong && !(await leaveLibrarySong())) return;
    if (next.kind === 'library') setLibraryMessage(null);
    navigate(next);
  }

  // Back, Forward and hand-edited addresses. (Back can't wait for a save the way the app's own
  // buttons do, but the song's last edit is still sent on its way as it closes: see useAutosave.)
  useEffect(() => {
    const sync = () => showRoute(parseRoute(window.location.hash));
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, [showRoute]);

  // Opens the library song the address names, unless it's open already (or was just made here).
  // A song with a chart opens on it; one still being written goes straight to the editor.
  const wantedSongId = songRoute?.id ?? null;
  const wantsEditor = songRoute?.edit ?? false;
  const loadedCloudSongId = source === 'cloud' ? songId : null;
  useEffect(() => {
    if (!wantedSongId || !songStore || loadedCloudSongId === wantedSongId) return;
    let cancelled = false;
    const notOpened = (message: string) => {
      setLibraryMessage(message);
      navigate({ kind: 'library' }, true);
    };
    songStore
      .get(wantedSongId)
      .then((found) => {
        if (cancelled) return;
        if (!found) return notOpened("That song isn't in your library any more.");
        loadDocument(found);
        setSource('cloud');
        rememberVersion(found.workId, { kind: 'own', id: found.id });
        if (!wantsEditor && found.arrangement.length === 0) navigate({ kind: 'song', id: found.id, edit: true }, true);
      })
      .catch((err) => {
        if (!cancelled) notOpened(err instanceof NewerSongVersionError ? err.message : "Couldn't open that song. Check your connection and try again.");
      });
    return () => {
      cancelled = true;
    };
    // wantsEditor is only read for the redirect once the song arrives.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedSongId, loadedCloudSongId, navigate]);

  const openSong = (id: string) => go({ kind: 'song', id, edit: false });

  async function newLibrarySong() {
    if (!(await leaveLibrarySong())) return;
    const fresh = emptySongDocument();
    loadDocument(fresh);
    setSource('cloud');
    // Nothing is written until something is typed, so backing out leaves no empty song behind.
    navigate({ kind: 'song', id: fresh.id, edit: true });
  }

  function newSet() {
    // Nothing is written until it's named or a song is added, so backing out leaves no empty set.
    const id = makeId();
    setNewSetDraft({ id, name: '', entries: [], shareToken: null });
    void go({ kind: 'set', id });
  }

  async function handleSignOut() {
    if (!(await leaveLibrarySong())) return;
    await signOut();
  }

  // Switch between the local draft and the library whenever someone signs in or out — here or
  // in another tab. Tracks the previous user so a token refresh or the first render does nothing.
  const prevUserId = useRef<string | null | undefined>(undefined);
  const routeRef = useRef(route);
  useEffect(() => {
    routeRef.current = route;
  }, [route]);
  useEffect(() => {
    if (auth.status === 'loading') return;
    const prev = prevUserId.current;
    prevUserId.current = userId;
    if (prev === userId || (prev === undefined && !userId)) return;

    if (userId) {
      // Follows an external system (the auth session), which is what an effect is for.
      // oxlint-disable-next-line react/set-state-in-effect
      setSource('cloud');
      // The song the address names opens by itself; the start (and the signed-out editor) is My Songs.
      if (routeRef.current.kind === 'home' || routeRef.current.kind === 'write') navigate({ kind: 'library' }, true);
      // First sign-in on this device: offer to bring the signed-out draft along so it isn't lost.
      const local = loadLocalDraft();
      if (local && !isBlankSong(local) && !wasUploadOffered(local.id)) setDraftToUpload(local);
    } else {
      loadDocument(loadLocalDraft() ?? emptySongDocument());
      setSource('local');
      if (isOwnScreen(routeRef.current)) navigate({ kind: 'home' }, true);
      setDraftToUpload(null);
    }
    // Only sign-in changes should trigger this; the handlers it calls read current state anyway.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.status, userId]);

  async function uploadDraft(draft: SongDocument) {
    if (!songStore) return;
    setUploadFailed(false);
    try {
      await songStore.save(draft);
    } catch {
      setUploadFailed(true);
      return;
    }
    markUploadOffered(draft.id);
    // It lives in the library now; keeping a copy here too would just be a second, diverging version.
    clearLocalDraft();
    setDraftToUpload(null);
    await openSong(draft.id);
  }

  function skipUpload(draft: SongDocument) {
    markUploadOffered(draft.id);
    setDraftToUpload(null);
  }

  const flatSyllables = useMemo(() => deriveFlatSyllables(blocks, arrangement), [blocks, arrangement]);
  // What the editor's toolbar offers on each step (see the toolbar).
  const hasChart = arrangement.length > 0;
  const onChartSteps = step === 'chords' || step === 'export';
  const canCopyChords = new Set(blockIdsOf(arrangement)).size >= 2;

  // Re-derives title/key/blocks/arrangement from hand-edited ChordPro text, so the visual chart
  // and Word doc export (both driven by blocks/arrangement, not the raw text) stay in sync with
  // manual edits instead of silently going stale. Steps 1 and 2 are refilled from the new chart
  // too: otherwise going back to them shows the old lyrics, and continuing drops the chords on
  // anything the ChordPro text added (a line, a section, a word split for an extra chord).
  function applyChordProEdits(text: string, fallbackTitle = title, fallbackKey = key, extra: Partial<SongDocument> = {}) {
    const parsed = parseChordProText(text, fallbackTitle, fallbackKey);
    const blockMap = Object.fromEntries(parsed.blocks.map((b) => [b.id, b]));
    const steps = lyricStepsFromBlocks(blockMap, parsed.arrangement, parsed.key);
    update({
      title: parsed.title,
      key: parsed.key,
      blocks: blockMap,
      arrangement: parsed.arrangement,
      ...(parsed.credits ? { credits: parsed.credits } : {}),
      lyrics: steps.lyrics,
      wordGroups: steps.wordGroups,
      sections: steps.sections,
      ...extra,
    });
    return parsed;
  }

  function startOver() {
    // Signed in, the finished song stays in the library; signed out, the one draft is replaced.
    if (source === 'cloud') {
      void newLibrarySong();
      return;
    }
    loadDocument(emptySongDocument());
    clearLocalDraft();
  }

  // Only publishers see Publish; the database enforces the same list on every write.
  useEffect(() => {
    if (!userId || !publicStore) return;
    let cancelled = false;
    publicStore
      .isPublisher()
      .then((allowed) => !cancelled && setIsPublisher(allowed))
      .catch(() => !cancelled && setIsPublisher(false));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Only the people on the stats viewers list see Stats; the database refuses anyone else.
  useEffect(() => {
    if (!userId || !supabase) {
      // Follows the signed-in user, which is what an effect is for.
      // oxlint-disable-next-line react/set-state-in-effect
      setCanSeeStats(false);
      return;
    }
    let cancelled = false;
    void isStatsViewer(supabase).then((allowed) => !cancelled && setCanSeeStats(allowed));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Counts each screen shown, once it's settled: a redirect (the start to My Songs, say) counts
  // only where it lands. Waits for the sign-in to be known, so it's counted as signed in or not.
  const tracked = analyticsPath(route);
  const signedInRef = useRef(false);
  useEffect(() => {
    signedInRef.current = !!userId;
  }, [userId]);
  const authKnown = auth.status !== 'loading';
  useEffect(() => {
    if (!authKnown) return;
    const timer = window.setTimeout(() => trackPageView(tracked.path, { signedIn: signedInRef.current, publicSongId: tracked.publicSongId }), 500);
    return () => window.clearTimeout(timer);
  }, [authKnown, tracked.path, tracked.publicSongId]);

  /** A private, editable copy of a public song, as a new draft version of the same song, opened
   * in My Songs. */
  async function copyPublicSong(publicDoc: SongDocument) {
    if (!songStore) return;
    const copy: SongDocument = { ...publicDoc, id: newSongId(), step: 'export' };
    await songStore.save(copy);
    await openSong(copy.id);
  }

  /** Opens a version chosen from a song page's dropdown, in My Songs or in Public songs. */
  function openVersion(version: VersionRef) {
    if (version.kind === 'public') void go({ kind: 'public', songId: version.id });
    else void openSong(version.id);
  }

  /** Copies the open library version under a new name, as a new draft of the same song. */
  async function newVersion(name: string) {
    if (!songStore) return;
    const copy: SongDocument = { ...doc, id: newSongId(), versionName: name };
    await songStore.save(copy);
    await openSong(copy.id);
  }

  /** Renames the open library version and saves it straight away, as it's published under
   * that name. */
  async function renameForPublish(name: string) {
    if (!(await autosave.saveNow({ ...doc, versionName: name }))) throw new Error("Couldn't save the new name.");
    update({ versionName: name });
  }

  /** Takes the open library version out of the public songs, back to a draft. */
  async function unpublishVersion() {
    if (!publicStore) return;
    const copy = publicCopy ?? (await publicStore.findPublished(songId));
    if (copy) await publicStore.unpublish(copy.id);
    setPublicCopy(null);
  }

  /** Deletes the open library version (and its public copy, if it's published), then opens
   * another of the user's versions of the same song, or goes back to My Songs if that was the last. */
  async function deleteVersion() {
    if (!songStore || !(await leaveLibrarySong())) return;
    if (isPublisher) await unpublishVersion();
    await songStore.delete(songId);
    const others = (await songStore.listVersions(workId)).filter((v) => v.id !== songId);
    // Straight there: the deleted song has nothing left to save.
    navigate(others.length > 0 ? { kind: 'song', id: others[0].id, edit: false } : { kind: 'library' }, true);
  }

  // Signed out, the local draft is the editor, whatever the address. Signed in, only a library
  // song is ever shown in the editor — never the local draft for a moment while switching over,
  // where an edit would end up in the wrong place.
  const publicScreen = route.kind === 'public' || route.kind === 'sharedSet' || route.kind === 'privacy';
  // Signed out, the start introduces the site; the editor has its own address.
  const showLanding = route.kind === 'home' && (auth.status === 'signedOut' || auth.status === 'disabled');
  const showEditor = auth.status !== 'loading' && (userId ? editingLibrarySong : !publicScreen && !showLanding && source === 'local');
  const draftTitle = source === 'local' && !isBlankSong(song) ? title.trim() : null;
  // The browser tab names the screen. A set, a public song and a shared set name themselves, as
  // only they know the name; undefined leaves the tab to them.
  const pageTitle: string | null | undefined =
    route.kind === 'set' || route.kind === 'sharedSet' || (route.kind === 'public' && route.songId)
      ? undefined
      : showEditor && !userId
        ? title.trim() || null
        : route.kind === 'library'
          ? 'Your songs'
          : route.kind === 'sets'
            ? 'Sets'
            : route.kind === 'stats'
              ? 'Stats'
              : route.kind === 'privacy'
                ? 'Privacy'
            : route.kind === 'public'
              ? 'Public songs'
              : route.kind === 'song' && libraryOpen
                ? title.trim() || 'Untitled'
                : null;
  usePageTitle(pageTitle);

  function toggleMenu(open = !menuOpen) {
    setMenuOpen(open);
    rememberMenuOpen(open);
  }

  return (
    <div className={`layout ${menuOpen ? 'menu-open' : ''}`}>
      <SideMenu
        open={menuOpen}
        onClose={() => toggleMenu(false)}
        items={[
          ...(userId ? [] : [{ label: 'Home', active: route.kind === 'home', onSelect: () => void go({ kind: 'home' }) }]),
          {
            label: userId ? 'My songs' : 'My song',
            active: userId ? route.kind === 'home' || route.kind === 'library' || route.kind === 'song' : route.kind === 'write',
            onSelect: () => void go(userId ? { kind: 'library' } : { kind: 'write' }),
          },
          ...(setStore && userId
            ? [{ label: 'Sets', active: route.kind === 'sets' || route.kind === 'set', onSelect: () => void go({ kind: 'sets' }) }]
            : []),
          ...(publicStore
            ? [{ label: 'Public songs', active: route.kind === 'public', onSelect: () => void go({ kind: 'public', songId: null }) }]
            : []),
          ...(canSeeStats && userId ? [{ label: 'Stats', active: route.kind === 'stats', onSelect: () => void go({ kind: 'stats' }) }] : []),
          { label: 'Privacy', active: route.kind === 'privacy', onSelect: () => void go({ kind: 'privacy' }) },
        ]}
      />
      <div className="app">
        <header className="app-header">
          <SideMenuToggle open={menuOpen} onToggle={() => toggleMenu()} />
          {/* The introduction has its own headline, so the name is the page's heading everywhere else. */}
          {showLanding ? (
            <div className="app-brand" title="Rehearsing for Eternity">
              <img className="app-logo" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
              R4E Worship
            </div>
          ) : (
            <h1 className="app-brand" title="Rehearsing for Eternity">
              <img className="app-logo" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
              R4E Worship
            </h1>
          )}
          <div className="header-right">
            {auth.status === 'signedOut' && (
              <button className="secondary" onClick={() => setShowSignIn(true)}>
                Sign in
              </button>
            )}
            {auth.status === 'signedIn' && (
              <div className="account">
                <span className="account-email" title={auth.user.email}>
                  {auth.user.email}
                </span>
                <button className="secondary" onClick={() => void handleSignOut()}>
                  Sign out
                </button>
              </div>
            )}
            <ThemeSwitch />
          </div>
        </header>

        {showSignIn && auth.status === 'signedOut' && <SignInDialog onClose={() => setShowSignIn(false)} />}
        {recoveringPassword && auth.status === 'signedIn' && <SetPasswordDialog onDone={finishPasswordRecovery} />}

        {draftToUpload && (
          <div className="arrangement-overlay">
            <div className="arrangement-panel dialog-panel" role="dialog" aria-modal="true">
              <h2>Add your song to your library?</h2>
              <p className="hint">
                &ldquo;{draftToUpload.title.trim() || 'Untitled'}&rdquo; was saved in this browser before you signed in.
                Add it to your library so you can open it on any device. If you don&rsquo;t, it stays here and comes
                back when you sign out.
              </p>
              {uploadFailed && <p className="hint library-error">Couldn&rsquo;t upload it. Check your connection and try again.</p>}
              <div className="actions">
                <button onClick={() => void uploadDraft(draftToUpload)}>Add to library</button>
                <button className="secondary" onClick={() => skipUpload(draftToUpload)}>
                  Not now
                </button>
              </div>
            </div>
          </div>
        )}

        {!publicScreen && (auth.status === 'loading' || (songRoute && !libraryOpen)) && <p className="hint">Loading&hellip;</p>}

        {showLanding && (
          <Landing
            draftTitle={draftTitle}
            onStart={() => {
              void go({ kind: 'write' });
              window.scrollTo(0, 0);
            }}
            onBrowse={
              publicStore
                ? () => {
                    void go({ kind: 'public', songId: null });
                    window.scrollTo(0, 0);
                  }
                : null
            }
            onSignIn={auth.status === 'signedOut' ? () => setShowSignIn(true) : null}
          />
        )}

        {route.kind === 'sharedSet' && setStore && <SharedSetPage key={route.token} store={setStore} token={route.token} openView={route.view} />}

        {setStore && userId && route.kind === 'sets' && (
          <SetList store={setStore} songStore={songStore} onOpen={(id) => void go({ kind: 'set', id })} onNew={newSet} />
        )}
        {setStore && songStore && userId && route.kind === 'set' && (
          <SetEditor
            key={route.id}
            setStore={setStore}
            songStore={songStore}
            setId={route.id}
            initialSet={newSetDraft?.id === route.id ? newSetDraft : undefined}
            onBack={() => void go({ kind: 'sets' })}
          />
        )}

        {route.kind === 'public' && publicStore && route.songId && (
          <PublicSongPage
            key={route.songId}
            store={publicStore}
            id={route.songId}
            userId={userId}
            onBack={() => void go({ kind: 'public', songId: null })}
            onCopyToLibrary={copyPublicSong}
            onEdit={(id) => openVersion({ kind: 'own', id })}
            onSignIn={() => setShowSignIn(true)}
            songStore={userId ? songStore : null}
            onSelectVersion={openVersion}
          />
        )}
        {route.kind === 'public' && publicStore && !route.songId && <PublicSongList store={publicStore} />}

        {supabase && userId && route.kind === 'stats' && <StatsPage client={supabase} />}
        {route.kind === 'privacy' && <PrivacyPage email={auth.status === 'signedIn' ? (auth.user.email ?? null) : null} />}

        {songStore && userId && route.kind === 'library' && (
          <SongLibrary
            store={songStore}
            message={libraryMessage}
            onOpen={(id) => void openSong(id)}
            onNew={() => void newLibrarySong()}
            publicStore={isPublisher ? publicStore : null}
            setStore={setStore}
            onOpenSet={(id) => void go({ kind: 'set', id })}
          />
        )}

        {viewingLibrarySong && (
          <SongSheet
            key={songId}
            title={title}
            songKey={key}
            onSongKeyChange={(k: KeyName) => changeKey(k)}
            allowMinorSwitch
            blocks={blocks}
            arrangement={arrangement}
            credits={credits}
            slideEdits={song.slides}
            onEditSlideSection={editSlideSection}
            fontId={chartFontId}
            onFontIdChange={(id) => update({ chartFontId: id })}
            lineSpacing={chartLineSpacing}
            onLineSpacingChange={(value) => update({ lineSpacing: value })}
            printOptions={printOptions}
            onPrintOptionsChange={setPrintOptions}
            capo={pageCapo}
            onCapoChange={setPageCapo}
            back={
              <button className="secondary" onClick={() => void go({ kind: 'library' })}>
                &larr; My songs
              </button>
            }
            versions={
              <VersionPicker
                // Reloads the list when a version is added, removed, moved to another song,
                // published or unpublished.
                key={`${songId}:${workId}:${publicCopy?.id ?? ''}`}
                workId={workId}
                current={{ kind: 'own', id: songId }}
                currentName={versionName}
                songStore={songStore}
                publicStore={publicStore}
                onSelect={openVersion}
                onCreate={newVersion}
                ownActions={{
                  publicId: publicCopy?.id ?? null,
                  onRename: (name) => update({ versionName: name }),
                  onDelete: deleteVersion,
                  onMove: (id) => update({ workId: id }),
                  ...(isPublisher && publicStore && publicCopy !== undefined
                    ? { onPublish: () => setShowPublish(true), onUnpublish: unpublishVersion }
                    : {}),
                }}
                moreItems={publicCopy ? [{ label: 'Open public page', onSelect: () => void go({ kind: 'public', songId: publicCopy.id }) }] : []}
              />
            }
            actions={
              <>
                {autosave.status === 'error' && (
                  <span className="save-status save-status-error" role="status">
                    Couldn&rsquo;t save{' '}
                    <button className="link-button" onClick={() => void autosave.flush()}>
                      Retry
                    </button>
                  </span>
                )}
                {publicCopy && (
                  <span className="library-public" title="This version is public: everyone sees your changes as they save.">
                    Public
                  </span>
                )}
                {setStore && (
                  <button className="secondary" onClick={() => setShowAddToSet(true)}>
                    Add to set
                  </button>
                )}
                <button onClick={() => navigate({ kind: 'song', id: songId, edit: true })}>Edit</button>
              </>
            }
          />
        )}

        {showAddToSet && setStore && viewingLibrarySong && (
          <AddToSetDialog
            setStore={setStore}
            // The key it's open in, so a song transposed on its page goes in that key.
            song={{ id: songId, title, versionName, key }}
            onOpenSet={(id) => void go({ kind: 'set', id })}
            onClose={() => setShowAddToSet(false)}
          />
        )}

        {/* Publish is offered on the song's page and on the editor's last step. */}
        {showPublish && libraryOpen && publicStore && (
          <PublishDialog
            store={publicStore}
            doc={doc}
            onRename={renameForPublish}
            onPublished={(id) => {
              setPublicCopy({ id, updatedAt: new Date().toISOString() });
              setShowPublish(false);
            }}
            onClose={() => setShowPublish(false)}
          />
        )}

        {showEditor && (
          // Keyed by song so each screen's own state (typed-but-unsubmitted text, scroll, selection)
          // starts fresh when a different song is opened instead of carrying over.
          <div key={songId}>
            {draftSaveFailed && source === 'local' && (
              <p className="hint draft-save-warning">
                Your browser's storage for this site is full, so this song isn't being saved &mdash; it will be lost if you
                reload or close the page. Export it before leaving.
              </p>
            )}

            {/* Earlier steps can be revisited; later ones are reached by finishing this one, since
                moving on is what builds them (splitting the lyrics, laying out the chords). */}
            <ol className="steps" aria-label="Steps">
              {STEPS.map((s, i) => {
                const current = s.step === step;
                const done = i < STEPS.findIndex((x) => x.step === step);
                return (
                  <li key={s.step} className={current ? 'active' : done ? 'done' : undefined} aria-current={current ? 'step' : undefined}>
                    {done ? (
                      <button className="step-link" onClick={() => update({ step: s.step })}>
                        <span className="step-number">{i + 1}</span> {s.label}
                      </button>
                    ) : (
                      <span className="step-link">
                        <span className="step-number">{i + 1}</span> {s.label}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>

            {/* Tools appear once there's something for them to work on. */}
            {(arrangement.length > 0 || step !== 'input' || editingLibrarySong) && (
              <div className="toolbar">
                {/* Back to the song's page, once it has a chart to show there. */}
                {editingLibrarySong && arrangement.length > 0 && (
                  <button className="secondary" onClick={() => navigate({ kind: 'song', id: songId, edit: false })}>
                    &larr; Song page
                  </button>
                )}
                {/* The tools for this step; the rest wait in the ⋯ menu at the end. */}
                {hasChart && onChartSteps && (
                  <button className="secondary" onClick={() => setShowArrangement(true)}>
                    Arrange sections
                  </button>
                )}
                {step === 'chords' && canCopyChords && (
                  <button className="secondary" onClick={() => setShowCopyChords(true)}>
                    Copy chords
                  </button>
                )}
                {step === 'chords' && hasChart && (
                  <button className="secondary" onClick={() => setShowChart(true)}>
                    View chart
                  </button>
                )}
                {/* Export has the key on the chart's own toolbar. */}
                {step === 'chords' && <KeyControl songKey={key} onChange={(k) => changeKey(k)} allowMinorSwitch />}
                <span className="toolbar-spacer" />
                {editingLibrarySong && publicCopy && (
                  <span className="library-public" title="This version is public, so your changes show there as they save.">
                    Public
                  </span>
                )}
                {editingLibrarySong && (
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
                )}
                {(
                  <RowMenu
                    label="More song tools"
                    items={[
                      { label: 'Credits…', onSelect: () => setShowCredits(true) },
                      hasChart && !onChartSteps && { label: 'Arrange sections…', onSelect: () => setShowArrangement(true) },
                      hasChart && step !== 'chords' && { label: 'View chart', onSelect: () => setShowChart(true) },
                      // A finished draft can be published straight from here.
                      editingLibrarySong &&
                        step === 'export' &&
                        isPublisher &&
                        !!publicStore &&
                        publicCopy === null && { label: 'Publish…', onSelect: () => setShowPublish(true) },
                    ]}
                  />
                )}
              </div>
            )}

            {showArrangement && (
              <ArrangementEditor
                blocks={blocks}
                arrangement={arrangement}
                songKey={key}
                onChange={(b, a) => update({ blocks: b, arrangement: a })}
                onClose={() => setShowArrangement(false)}
              />
            )}

            {showCredits && (
              <div className="arrangement-overlay" onClick={() => setShowCredits(false)}>
                <div className="arrangement-panel dialog-panel" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
                  <div className="arrangement-panel-header">
                    <h2>Credits</h2>
                    <button className="secondary" onClick={() => setShowCredits(false)}>
                      Done
                    </button>
                  </div>
                  <p className="hint">Printed at the foot of every page of the chord chart.</p>
                  <CreditsFields credits={credits} onChange={(c) => update({ credits: c })} />
                </div>
              </div>
            )}

            {showCopyChords && (
              <CopyChordsDialog
                blocks={blocks}
                arrangement={arrangement}
                songKey={key}
                onApply={(block) => updateBlocks((prev) => ({ ...prev, [block.id]: block }))}
                onClose={() => setShowCopyChords(false)}
              />
            )}

            {showChart && (
              <ChordChartView
                title={title}
                songKey={key}
                onSongKeyChange={(k) => changeKey(k)}
                allowMinorSwitch
                blocks={blocks}
                arrangement={arrangement}
                fontId={chartFontId}
                onFontIdChange={(id) => update({ chartFontId: id })}
                lineSpacing={chartLineSpacing}
                onLineSpacingChange={(value) => update({ lineSpacing: value })}
                printOptions={printOptions}
                onPrintOptionsChange={setPrintOptions}
                credits={credits}
                onClose={() => setShowChart(false)}
              />
            )}

            {step === 'input' && (
              <LyricsInput
                initialTitle={title}
                initialKey={key}
                initialLyrics={lyrics}
                credits={credits}
                onCreditsChange={(c) => update({ credits: c })}
                onChange={(t, k, l, chart) => changeKey(k, { title: t, lyrics: l, ...chart })}
                chart={arrangement.length > 0 ? { blocks, arrangement, wordGroups } : null}
                onImportChordPro={(t, k, text) => {
                  // Already a chart: go straight to export. Steps 1 and 2 get the plain lyrics and
                  // syllables taken from it, so going back shows them like any other song's.
                  applyChordProEdits(text, t, k, { step: 'export' });
                }}
                onSubmit={(t, k, l) => {
                  const { groups, sections: parsedSections } = parseLyricsToWordGroups(l);
                  update({
                    title: t,
                    key: k,
                    lyrics: l,
                    // Unchanged words keep the syllable splits fixed on the next step last time.
                    wordGroups: carryOverWordGroups(wordGroups, groups),
                    sections: parsedSections,
                    step: 'edit-syllables',
                  });
                }}
              />
            )}

            {step === 'edit-syllables' && (
              <SyllableEditor
                initialGroups={wordGroups}
                sections={sections}
                onBack={() => update({ step: 'input' })}
                onSubmit={(groups: WordGroup[]) => {
                  const built = wordGroupsToBlocks(groups, sections, key);
                  // Chords, chord slots and the arrangement from before stay wherever the lyrics still match.
                  const carried = carryOverBlocks(blocks, arrangement, built.blocks, built.arrangement, { old: wordGroups, next: groups });
                  update({
                    wordGroups: groups,
                    blocks: Object.fromEntries(carried.blocks.map((b) => [b.id, b])),
                    arrangement: carried.arrangement,
                    step: 'chords',
                  });
                  setCarryReport(carried.report);
                }}
              />
            )}

            {step === 'chords' && carryReport && carryReport.kept + carryReport.dropped > 0 && (
              <p className="hint carry-report" role="status">
                Kept {carryReport.kept} of {carryReport.kept + carryReport.dropped}{' '}
                {carryReport.kept + carryReport.dropped === 1 ? 'chord' : 'chords'} from before.
                {carryReport.dropped > 0 &&
                  ` ${carryReport.dropped} ${carryReport.dropped === 1 ? 'was' : 'were'} on lyrics that are gone now.`}{' '}
                <button className="link-button" onClick={() => setCarryReport(null)}>
                  Dismiss
                </button>
              </p>
            )}

            {step === 'chords' && (
              <ChordTapper
                syllables={flatSyllables}
                songKey={key}
                palette={palette}
                onPaletteChange={(p) => update({ palette: p })}
                onUpdateBlocks={updateBlocks}
                onBack={() => update({ step: 'edit-syllables' })}
                onSubmit={() => update({ step: 'export' })}
              />
            )}

            {step === 'export' && (
              // The finished chart, with the same toolbar as everywhere else; the ChordPro text is
              // there for anyone who wants it, folded away.
              <div className="panel export-step">
                <h2>4. Print &amp; share</h2>
                <ChordChartView
                  inline
                  title={title}
                  songKey={key}
                  onSongKeyChange={(k) => changeKey(k)}
                  allowMinorSwitch
                  blocks={blocks}
                  arrangement={arrangement}
                  fontId={chartFontId}
                  onFontIdChange={(id) => update({ chartFontId: id })}
                  lineSpacing={chartLineSpacing}
                  onLineSpacingChange={(value) => update({ lineSpacing: value })}
                  printOptions={printOptions}
                  onPrintOptionsChange={setPrintOptions}
                  credits={credits}
                />
                <details className="chordpro-details">
                  <summary>Edit ChordPro text</summary>
                  <ExportView
                    // Generated once and then freely editable, so remount on a key change to
                    // regenerate it with the transposed chords instead of leaving it stale.
                    key={key}
                    song={{ title, key, syllables: flatSyllables, credits }}
                    keys={songKeysOf(blocks, arrangement, key)}
                    onApplyChordPro={applyChordProEdits}
                  />
                </details>
                <div className="actions export-footer">
                  <button className="secondary" onClick={() => update({ step: 'chords' })}>
                    &larr; Back
                  </button>
                  <span className="toolbar-spacer" />
                  <button className="secondary" onClick={startOver}>
                    Start a new song
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
