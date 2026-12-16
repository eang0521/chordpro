import { readBookOptions, type BookOptions } from '../lib/bookOptions';
import { useStoredState } from './useStoredState';

/** How this browser last put a set's booklets together (the lyric book and the chart booklet
 * share them). */
export function useBookOptions(): [BookOptions, (options: BookOptions) => void] {
  return useStoredState('chordpro.bookOptions', readBookOptions);
}
