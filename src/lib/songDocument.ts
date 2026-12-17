import type { ArrangementEntry, Chord, KeyName, SongCredits, SongSlideEdits, Step } from '../types';
import type { PrintOptions } from './pageLayout';
import { DEFAULT_PRINT_OPTIONS, clampLineSpacing } from './pageLayout';
import type { Section, WordGroup } from './syllables';
import type { BlockMap } from './arrangement';
import { DEFAULT_CHORD_FONT_ID } from './chordFonts';
import { EMPTY_CREDITS } from './credits';
import { respellChord } from './musicTheory';

/** Bump this, and add a step to upgradeSongDocument, whenever the saved shape changes — songs
 * saved by older versions are migrated on load instead of being thrown away. */
export const SONG_SCHEMA_VERSION = 5;

/**
 * Everything needed to reopen a song exactly where it was left, in the format it is saved in
 * (the local draft and the cloud library both use it). Unlike a .cho export it keeps linked
 * repeated sections, key-change entries, the chord palette and the chart settings.
 */
export interface SongDocument {
  schemaVersion: typeof SONG_SCHEMA_VERSION;
  id: string;
  step: Step;
  title: string;
  key: KeyName;
  lyrics: string;
  wordGroups: WordGroup[];
  sections: Section[];
  blocks: BlockMap;
  arrangement: ArrangementEntry[];
  palette: Chord[];
  chartFontId: string;
  lineSpacing: number;
  /** Added in version 2. */
  credits: SongCredits;
  /** Added in version 3: the song this is a version of, shared by all its versions (a new
   * song's is its own id), and this version's name ('' for an unnamed one, shown as "Original"). */
  workId: string;
  versionName: string;
  /** Added in version 4: whether a half sheet collapses verse chords, and whether the line spacing
   * fits the page (rather than `lineSpacing`). The paper is always saved (and read) as a full
   * sheet, two-up: a half sheet is chosen each time, for the moment. */
  printOptions: PrintOptions;
  /** Added in version 5: sections whose slides were edited, which every set uses unless the set
   * has its own. Unset when none are. */
  slides?: SongSlideEdits;
}

/** A version's name as shown in the app. */
export function versionLabel(versionName: string): string {
  return versionName.trim() || 'Original';
}

export type UpgradeResult =
  | { ok: true; doc: SongDocument }
  /** 'newer': saved by a newer version of the app than this one, so opening (and then
   * autosaving) it here could silently drop whatever the newer version added. */
  | { ok: false; reason: 'invalid' | 'newer' };

/** A UUID, which the songs table uses as its primary key. crypto.randomUUID only exists on
 * https and localhost pages, so build one from random bytes anywhere else. */
export function newSongId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function emptySongDocument(id = newSongId()): SongDocument {
  return {
    schemaVersion: SONG_SCHEMA_VERSION,
    id,
    step: 'input',
    title: '',
    key: 'C',
    lyrics: '',
    wordGroups: [],
    sections: [],
    blocks: {},
    arrangement: [],
    palette: [],
    chartFontId: DEFAULT_CHORD_FONT_ID,
    lineSpacing: 1,
    credits: EMPTY_CREDITS,
    workId: id,
    versionName: '',
    printOptions: DEFAULT_PRINT_OPTIONS,
  };
}

/** Nothing typed yet — not worth saving, or offering to upload. */
export function isBlankSong(doc: SongDocument): boolean {
  return !doc.title.trim() && !doc.lyrics.trim() && doc.arrangement.length === 0;
}

const STEPS: Step[] = ['input', 'edit-syllables', 'chords', 'export'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readCredits(raw: unknown): SongCredits {
  if (!isRecord(raw)) return EMPTY_CREDITS;
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    wordsBy: text(raw.wordsBy),
    musicBy: text(raw.musicBy),
    separateMusic: raw.separateMusic === true,
    copyright: text(raw.copyright),
    ...(raw.useCustomWriters === true ? { useCustomWriters: true } : {}),
    ...(text(raw.customWriters) ? { customWriters: text(raw.customWriters) } : {}),
  };
}

function readSlideEdits(raw: unknown): SongSlideEdits | undefined {
  if (!isRecord(raw)) return undefined;
  const edits: SongSlideEdits = {};
  for (const [id, edit] of Object.entries(raw)) {
    if (isRecord(edit) && typeof edit.text === 'string' && typeof edit.from === 'string') edits[id] = { text: edit.text, from: edit.from };
  }
  return Object.keys(edits).length ? edits : undefined;
}

function readPrintOptions(raw: unknown): PrintOptions {
  if (!isRecord(raw)) return DEFAULT_PRINT_OPTIONS;
  // A song always opens on a full sheet, including one saved on a half sheet before that changed,
  // and fits to the page unless that was turned off for it.
  return {
    ...DEFAULT_PRINT_OPTIONS,
    collapseVerseChords: raw.collapseVerseChords === true,
    fitToPage: raw.fitToPage !== false,
    repeatAll: raw.repeatAll === true,
  };
}

/**
 * Turns anything previously saved into a current SongDocument, or says why it can't.
 * Version 0 is the single local draft from before the library existed ('chordpro-draft-v4'):
 * the same song fields with no id, no version and no chart settings. Version 2 added credits,
 * version 3 versions, version 4 print options, version 5 edited slides.
 */
export function upgradeSongDocument(raw: unknown): UpgradeResult {
  if (!isRecord(raw)) return { ok: false, reason: 'invalid' };
  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0;
  if (version > SONG_SCHEMA_VERSION) return { ok: false, reason: 'newer' };
  // Without these there's no song to show; everything else has a sensible default.
  if (!isRecord(raw.blocks) || !Array.isArray(raw.arrangement)) return { ok: false, reason: 'invalid' };

  const base = emptySongDocument(typeof raw.id === 'string' && raw.id ? raw.id : undefined);
  const doc: SongDocument = {
    ...base,
    step: STEPS.includes(raw.step as Step) ? (raw.step as Step) : base.step,
    title: typeof raw.title === 'string' ? raw.title : base.title,
    key: typeof raw.key === 'string' ? (raw.key as KeyName) : base.key,
    lyrics: typeof raw.lyrics === 'string' ? raw.lyrics : base.lyrics,
    wordGroups: Array.isArray(raw.wordGroups) ? (raw.wordGroups as WordGroup[]) : base.wordGroups,
    sections: Array.isArray(raw.sections) ? (raw.sections as Section[]) : base.sections,
    blocks: raw.blocks as BlockMap,
    arrangement: raw.arrangement as ArrangementEntry[],
    palette: Array.isArray(raw.palette) ? (raw.palette as Chord[]) : base.palette,
    chartFontId: typeof raw.chartFontId === 'string' ? raw.chartFontId : base.chartFontId,
    // Clamped, since songs saved before the minimum went up can be below it.
    lineSpacing: typeof raw.lineSpacing === 'number' && raw.lineSpacing > 0 ? clampLineSpacing(raw.lineSpacing) : base.lineSpacing,
    // Version 1 had no credits; they start blank.
    credits: readCredits(raw.credits),
    // Version 2 and earlier: each song was its own one-version song. (The library and public
    // song stores fill both in from their own columns, which win over the document.)
    workId: typeof raw.workId === 'string' && raw.workId ? raw.workId : base.id,
    versionName: typeof raw.versionName === 'string' ? raw.versionName : '',
    // Version 3 and earlier printed on a full sheet.
    printOptions: readPrintOptions(raw.printOptions),
  };
  // Version 4 and earlier had no edited slides.
  const slides = readSlideEdits(raw.slides);
  if (slides) doc.slides = slides;
  // Future migrations go here, one `if (version < N)` step each, oldest first.
  return { ok: true, doc };
}

/** The song moved to another key with every chord kept as written: for switching between major
 * and minor (a song entered in G that is really in E minor or G minor), not for transposing. */
export function respellSong(doc: Pick<SongDocument, 'key' | 'blocks' | 'palette'>, to: KeyName): Pick<SongDocument, 'key' | 'blocks' | 'palette'> {
  const respell = (chord: Chord) => respellChord(chord, doc.key, to);
  const blocks: BlockMap = {};
  for (const [id, block] of Object.entries(doc.blocks)) {
    blocks[id] = {
      ...block,
      syllables: block.syllables.map((s) =>
        s.chord ? { ...s, chord: respell(s.chord), ...(s.lastTimeChord ? { lastTimeChord: respell(s.lastTimeChord) } : {}) } : s,
      ),
    };
  }
  return { key: to, blocks, palette: doc.palette.map(respell) };
}
