import { useEffect, useState } from 'react';
import type { SongStore } from '../lib/songStore';
import type { PublicSongStore } from '../lib/publicSongStore';
import { versionCategories } from '../lib/versionCategories';

/**
 * Every version name already in use, in the user's library and the public songs, spelled as most
 * versions spell it: suggestions while naming a version, so the same arranger or publisher gets
 * the same name (and so the same category) every time. Loaded only while `enabled`.
 */
export function useVersionNameSuggestions(songStore: SongStore | null, publicStore: PublicSongStore | null, enabled: boolean): string[] {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    Promise.all([songStore?.list().catch(() => []) ?? [], publicStore?.list().catch(() => []) ?? []]).then(([own, pub]) => {
      if (cancelled) return;
      const categories = versionCategories([...own, ...pub].map((v) => [v.versionName]));
      setNames(categories.filter((c) => c.key !== 'original').map((c) => c.label));
    });
    return () => {
      cancelled = true;
    };
  }, [songStore, publicStore, enabled]);
  return names;
}
