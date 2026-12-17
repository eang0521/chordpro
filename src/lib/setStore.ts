import type { SupabaseClient } from '@supabase/supabase-js';
import type { ArrangementEntry, KeyName } from '../types';
import { KEY_NAMES, keyLike } from './musicTheory';
import { upgradeSongDocument, type SongDocument } from './songDocument';
import { playedInSet, readArrangement, type EntryArrangement } from './setArrangement';

/** One song in a set, in the key it'll be played in, and in the song's own arrangement unless
 * the set has its own for it (see EntryArrangement). */
export interface SetEntry extends EntryArrangement {
  songId: string;
  key: KeyName;
  /** The fret a guitarist capos at for this song (unset or 0 for none): its chart shows the chord
   * shapes they play, that many semitones below the key. */
  capo?: number;
  /** The song's slides as edited for this set, as reflow text (see parseReflow in slides.ts).
   * Unset: the slides made from its words. */
  slides?: string;
}

/** The highest capo a set offers. */
export const MAX_CAPO = 9;

/** A song as a set plays it: in the set's key, with its capo if it has one, in the set's arrangement. */
export type SetSongDocument = SongDocument & {
  capo?: number;
  /** Every section as the set plays it, repeats included, for the lyrics: `arrangement` leaves
   * repeated choruses and turns off the chart unless they're written out each time. */
  lyricsArrangement?: ArrangementEntry[];
  /** Whether the set's charts write each chorus and turn once (the lyric book follows them). */
  chorusOnce?: boolean;
  /** Its slides as edited for the set (SetEntry.slides). */
  customSlides?: string;
  /** Its place in the set being edited, for saving an edit to its slides. */
  entryIndex?: number;
};

/** The song as the set entry plays it: its key, capo and arrangement. */
export function asPlayedInSet(doc: SongDocument, entry: Omit<SetEntry, 'songId'>): SetSongDocument {
  const chorusOnce = entry.chorusOnce ?? !doc.printOptions.repeatAll;
  const { blocks, arrangement } = playedInSet(doc.blocks, doc.arrangement, { arrangement: entry.arrangement, chorusOnce });
  const lyricsArrangement = playedInSet(doc.blocks, doc.arrangement, { arrangement: entry.arrangement }).arrangement;
  return {
    ...doc,
    key: keyLike(doc.key, entry.key),
    capo: entry.capo,
    blocks,
    arrangement,
    lyricsArrangement,
    chorusOnce,
    ...(entry.slides !== undefined ? { customSlides: entry.slides } : {}),
  };
}

/** A set's songs as they're shown and printed: with their capos for capo charts, or every song
 * at the key played (no capo) for standard charts. */
export function inChartMode<T extends SetSongDocument | null>(songs: T[], capoCharts: boolean): T[] {
  return capoCharts ? songs : songs.map((s) => (s?.capo ? { ...s, capo: 0 } : s));
}

/** A capo as stored, or 0 for none (or anything that isn't a usable fret). */
export function readCapo(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= MAX_CAPO ? value : 0;
}

/** A named, ordered list of the user's own songs, for a service or a rehearsal. */
export interface SongSet {
  id: string;
  name: string;
  entries: SetEntry[];
  /** Set while the set is shared by link (see shareSetUrl); null otherwise. */
  shareToken: string | null;
}

export interface SetSummary {
  id: string;
  name: string;
  songCount: number;
  /** The set's songs, in order (for finding a set by a song in it). */
  songIds: string[];
  shared: boolean;
  /** ISO timestamp of the last save. */
  updatedAt: string;
}

/** A set opened from its share link: its songs as they are now, each in the set's key. */
export interface SharedSet {
  name: string;
  songs: SetSongDocument[];
}

/** Where sets live; like SongStore, saves are last-write-wins. */
export interface SetStore {
  list(): Promise<SetSummary[]>;
  /** null when there's no such set (or it belongs to someone else). */
  get(id: string): Promise<SongSet | null>;
  /** Creates the set, or replaces it if one with this id exists. */
  save(set: SongSet): Promise<void>;
  delete(id: string): Promise<void>;
  /** null when no set is shared under this token (never shared, or sharing turned off). */
  getShared(token: string): Promise<SharedSet | null>;
}

const isKeyName = (value: unknown): value is KeyName => KEY_NAMES.includes(value as KeyName);

function readEntries(value: unknown): SetEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((e): e is SetEntry => typeof e === 'object' && e !== null && typeof e.songId === 'string' && isKeyName(e.key))
    .map((e) => readEntryExtras({ songId: e.songId, key: e.key }, e));
}

/** A stored entry's capo, arrangement and edited slides, if it has them, on top of its song and key. */
function readEntryExtras<T extends object>(
  base: T,
  raw: { capo?: unknown; arrangement?: unknown; chorusOnce?: unknown; slides?: unknown },
): T & EntryArrangement & { capo?: number; slides?: string } {
  const capo = readCapo(raw.capo);
  const arrangement = readArrangement(raw.arrangement);
  return {
    ...base,
    ...(capo ? { capo } : {}),
    ...(arrangement ? { arrangement } : {}),
    ...(typeof raw.chorusOnce === 'boolean' ? { chorusOnce: raw.chorusOnce } : {}),
    ...(typeof raw.slides === 'string' ? { slides: raw.slides } : {}),
  };
}

/** The `sets` table and `get_shared_set` function from supabase/migrations/0003_sets.sql. */
export function createSupabaseSetStore(client: SupabaseClient): SetStore {
  const sets = () => client.from('sets');

  return {
    async list() {
      const { data, error } = await sets().select('id, name, entries, share_token, updated_at').order('updated_at', { ascending: false });
      if (error) throw error;
      return (data ?? []).map(
        (row): SetSummary => ({
          id: row.id as string,
          name: row.name as string,
          songCount: readEntries(row.entries).length,
          songIds: readEntries(row.entries).map((e) => e.songId),
          shared: row.share_token !== null,
          updatedAt: row.updated_at as string,
        }),
      );
    },

    async get(id) {
      const { data, error } = await sets().select('id, name, entries, share_token').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      return {
        id: data.id as string,
        name: data.name as string,
        entries: readEntries(data.entries),
        shareToken: (data.share_token as string | null) ?? null,
      };
    },

    async save(set) {
      const { error } = await sets().upsert({
        id: set.id,
        name: set.name.trim(),
        entries: set.entries,
        share_token: set.shareToken,
      });
      if (error) throw error;
    },

    async delete(id) {
      const { error } = await sets().delete().eq('id', id);
      if (error) throw error;
    },

    async getShared(token) {
      const { data, error } = await client.rpc('get_shared_set', { token });
      if (error) throw error;
      if (!data) return null;
      const songs: SetSongDocument[] = [];
      for (const song of (data.songs ?? []) as { key: unknown; capo?: unknown; arrangement?: unknown; chorusOnce?: unknown; slides?: unknown; document: unknown }[]) {
        const result = upgradeSongDocument(song.document);
        // A song saved by a newer app version than this one is skipped rather than failing the set.
        if (result.ok) {
          // The arrangement and edited slides arrive once the database passes them on
          // (0006_set_arrangements.sql, 0007_set_slides.sql); until then a shared set plays each
          // song's own, with the slides made from its words.
          const entry = readEntryExtras({ key: isKeyName(song.key) ? song.key : result.doc.key }, song);
          songs.push(asPlayedInSet(result.doc, entry));
        }
      }
      return { name: data.name as string, songs };
    },
  };
}

/** The address that opens a shared set, on whichever site this is running on. */
export function shareSetUrl(token: string): string {
  return `${window.location.origin}${window.location.pathname}#/set/${token}`;
}
