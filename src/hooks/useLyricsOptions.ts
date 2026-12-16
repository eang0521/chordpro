import { DEFAULT_LYRICS_OPTIONS, type LyricsTextOptions } from '../lib/lyricsText';
import { useStoredState } from './useStoredState';

function read(stored: unknown): LyricsTextOptions {
  const saved = stored && typeof stored === 'object' ? (stored as Partial<LyricsTextOptions>) : {};
  return {
    sectionNames: typeof saved.sectionNames === 'boolean' ? saved.sectionNames : DEFAULT_LYRICS_OPTIONS.sectionNames,
    repeats: typeof saved.repeats === 'boolean' ? saved.repeats : DEFAULT_LYRICS_OPTIONS.repeats,
  };
}

/** The set lyrics view's options, as this viewer last chose: section names (also for the lyric
 * book) and repeats (for copying into slides). */
export function useLyricsOptions(): [LyricsTextOptions, (options: LyricsTextOptions) => void] {
  return useStoredState('chordpro.setLyricsOptions', read);
}
