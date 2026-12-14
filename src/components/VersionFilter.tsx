import { useState } from 'react';
import type { VersionCategory } from '../lib/versionCategories';

// With more categories than this, those with a single song wait behind "N more".
const COLLAPSE_OVER = 8;

interface Props {
  categories: VersionCategory[];
  /** The chosen category's key, or null for every song. */
  value: string | null;
  onChange: (key: string | null) => void;
}

/** Version-name categories (CityAlight, Sovereign Grace, Original...) as buttons to filter a song
 * list by, each with how many songs have a version in it. */
export function VersionFilter({ categories, value, onChange }: Props) {
  const [expanded, setExpanded] = useState(false);
  // Nothing to choose between until there's more than one.
  if (categories.length < 2) return null;
  // The chosen one always shows, and so does Original.
  const collapsible = categories.length > COLLAPSE_OVER;
  const hidden = collapsible ? categories.filter((c) => c.count === 1 && c.key !== 'original' && c.key !== value) : [];
  const shown = expanded ? categories : categories.filter((c) => !hidden.includes(c));
  return (
    <div className="version-filter" role="group" aria-label="Filter by version">
      <button className={`secondary ${value === null ? 'chart-toggle-active' : ''}`} aria-pressed={value === null} onClick={() => onChange(null)}>
        All
      </button>
      {shown.map((c) => (
        <button
          key={c.key}
          className={`secondary ${value === c.key ? 'chart-toggle-active' : ''}`}
          aria-pressed={value === c.key}
          // A second click on the chosen one goes back to every song.
          onClick={() => onChange(value === c.key ? null : c.key)}
        >
          {c.label} <span className="version-filter-count">{c.count}</span>
        </button>
      ))}
      {hidden.length > 0 && (
        <button className="link-button version-filter-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Fewer' : `${hidden.length} more`}
        </button>
      )}
    </div>
  );
}
