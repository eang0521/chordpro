import { useState } from 'react';
import { readBookOptions, type BookOptions } from '../lib/bookOptions';

const KEY = 'chordpro.bookOptions';

function load(): BookOptions {
  try {
    return readBookOptions(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return readBookOptions(null);
  }
}

/** How this browser last put a set's booklets together (the lyric book and the chart booklet
 * share them). */
export function useBookOptions(): [BookOptions, (options: BookOptions) => void] {
  const [options, setOptions] = useState(load);
  const change = (next: BookOptions) => {
    setOptions(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Private windows and blocked storage: the choices just aren't remembered.
    }
  };
  return [options, change];
}
