import { useCallback, useSyncExternalStore } from 'react';

// Every component using the same key sees the same value: changing it in one place (the print
// panel's Layout menu, say) changes it everywhere on the page.
const listeners = new Map<string, Set<() => void>>();
const cache = new Map<string, { raw: string | null; value: unknown }>();

function readRaw(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** A value this browser remembers under `key`, shared by every component that asks for it.
 * `read` turns what was stored (or null) into a usable value. */
export function useStoredState<T>(key: string, read: (stored: unknown) => T): [T, (next: T) => void] {
  const subscribe = useCallback(
    (listener: () => void) => {
      const set = listeners.get(key) ?? new Set();
      set.add(listener);
      listeners.set(key, set);
      return () => void set.delete(listener);
    },
    [key],
  );
  const getSnapshot = () => {
    const raw = readRaw(key);
    const hit = cache.get(key);
    if (hit && hit.raw === raw) return hit.value as T;
    let parsed: unknown = null;
    try {
      parsed = raw === null ? null : JSON.parse(raw);
    } catch {
      parsed = null;
    }
    const value = read(parsed);
    cache.set(key, { raw, value });
    return value;
  };
  const value = useSyncExternalStore(subscribe, getSnapshot);
  const change = useCallback(
    (next: T) => {
      const raw = JSON.stringify(next);
      try {
        localStorage.setItem(key, raw);
      } catch {
        // Private windows and blocked storage: it still changes, just isn't remembered.
      }
      cache.set(key, { raw: readRaw(key) ?? raw, value: next });
      listeners.get(key)?.forEach((l) => l());
    },
    [key],
  );
  return [value, change];
}
