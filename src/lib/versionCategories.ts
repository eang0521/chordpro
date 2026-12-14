/** Case and accents ignored, for searching. */
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Which category a version name falls in: names that differ only in case, accents, spaces or
 * punctuation ("CityAlight", "City Alight", "cityalight") are one category. A version with no
 * name is the Original. */
export function categoryKey(versionName: string): string {
  return fold(versionName).replace(/[^\p{L}\p{N}]/gu, '') || 'original';
}

/** One category of version names, with how many songs have a version in it. */
export interface VersionCategory {
  key: string;
  /** The spelling most of its versions use. */
  label: string;
  count: number;
}

/**
 * The categories the given songs' versions fall in, most-used first (Original, for versions
 * with no name, last). `songs` is each song's version names; a song counts once in a category
 * however many of its versions are in it.
 */
export function versionCategories(songs: string[][]): VersionCategory[] {
  const byKey = new Map<string, { songs: number; spellings: Map<string, number> }>();
  songs.forEach((names) => {
    const seen = new Set<string>();
    names.forEach((raw) => {
      const name = raw.trim() || 'Original';
      const key = categoryKey(name);
      const entry = byKey.get(key) ?? { songs: 0, spellings: new Map() };
      byKey.set(key, entry);
      entry.spellings.set(name, (entry.spellings.get(name) ?? 0) + 1);
      if (!seen.has(key)) {
        seen.add(key);
        entry.songs++;
      }
    });
  });
  return [...byKey.entries()]
    .map(([key, { songs: count, spellings }]) => ({
      key,
      label: [...spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
      count,
    }))
    .sort(
      (a, b) =>
        Number(a.key === 'original') - Number(b.key === 'original') ||
        b.count - a.count ||
        a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }),
    );
}
