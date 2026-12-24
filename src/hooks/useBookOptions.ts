import { readBookOptions, readChartSheetOptions, type BookOptions, type ChartSheetOptions } from '../lib/bookOptions';
import { useStoredState } from './useStoredState';

/** How this browser last put a set's booklets together (the lyric book and the chart booklet
 * share them). */
export function useBookOptions(): [BookOptions, (options: BookOptions) => void] {
  return useStoredState('chordpro.bookOptions', readBookOptions);
}

/** How this browser last put a set's charts together on loose sheets. */
export function useChartSheetOptions(): [ChartSheetOptions, (options: ChartSheetOptions) => void] {
  return useStoredState('chordpro.chartSheets', readChartSheetOptions);
}
