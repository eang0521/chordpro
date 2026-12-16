import { useState } from 'react';
import { DEFAULT_PRINT_OPTIONS, type PaperSize, type PrintOptions } from '../lib/pageLayout';

const SETTINGS_KEY = 'chordpro.setPrint';

/** How sets print in this browser: whoever prints the set each week gets the same sheet and
 * chart type they used last time, on every set (their own or one shared with them). */
interface SetPrintSettings {
  capoCharts: boolean;
  printOptions: PrintOptions;
}

function load(): SetPrintSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as Partial<{
      capoCharts: boolean;
      paper: PaperSize;
      twoUp: boolean;
      doubleSided: boolean;
      booklet: boolean;
      collapseVerseChords: boolean;
    }> | null;
    if (!saved) return { capoCharts: false, printOptions: DEFAULT_PRINT_OPTIONS };
    const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);
    return {
      capoCharts: flag(saved.capoCharts, false),
      printOptions: {
        ...DEFAULT_PRINT_OPTIONS,
        paper: saved.paper === 'half' ? 'half' : 'letter',
        twoUp: flag(saved.twoUp, DEFAULT_PRINT_OPTIONS.twoUp),
        doubleSided: flag(saved.doubleSided, DEFAULT_PRINT_OPTIONS.doubleSided),
        booklet: flag(saved.booklet, DEFAULT_PRINT_OPTIONS.booklet),
        collapseVerseChords: flag(saved.collapseVerseChords, DEFAULT_PRINT_OPTIONS.collapseVerseChords),
      },
    };
  } catch {
    return { capoCharts: false, printOptions: DEFAULT_PRINT_OPTIONS };
  }
}

function save(settings: SetPrintSettings) {
  const { capoCharts, printOptions } = settings;
  try {
    // Fit to page isn't kept: in a set, each song keeps its own.
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        capoCharts,
        paper: printOptions.paper,
        twoUp: printOptions.twoUp,
        doubleSided: printOptions.doubleSided,
        booklet: printOptions.booklet,
        collapseVerseChords: printOptions.collapseVerseChords,
      }),
    );
  } catch {
    // Private windows and blocked storage: the choices just aren't remembered.
  }
}

/** A set's chart type and sheet, as this browser last printed a set. */
export function useSetPrintSettings() {
  const [settings, setSettings] = useState(load);
  const update = (patch: Partial<SetPrintSettings>) =>
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      save(next);
      return next;
    });
  return {
    capoCharts: settings.capoCharts,
    setCapoCharts: (capoCharts: boolean) => update({ capoCharts }),
    printOptions: settings.printOptions,
    setPrintOptions: (printOptions: PrintOptions) => update({ printOptions }),
  };
}
